import { afterEach, describe, expect, it, vi } from 'vitest'
import { audioResponse, verifyAccess } from '../cloudflare/audio.mjs'

const encoder = new TextEncoder()
const encode = (value: Uint8Array) => Buffer.from(value).toString('base64url')
const json = (value: unknown) => encode(encoder.encode(JSON.stringify(value)))
const env = { ACCESS_TEAM_DOMAIN: 'family.cloudflareaccess.com', ACCESS_AUDIENCE: 'expected' }
afterEach(() => vi.unstubAllGlobals())

describe('Cloudflare Access', () => {
  it('перевіряє підпис, issuer, audience та термін дії', async () => {
    const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
    const jwk = { ...await crypto.subtle.exportKey('jwk', pair.publicKey), kid: 'key1' }
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ keys: [jwk] })))
    const token = async (aud: string, exp: number) => {
      const payload = `${json({ alg: 'RS256', kid: 'key1' })}.${json({ iss: 'https://family.cloudflareaccess.com', aud: [aud], exp })}`
      const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, encoder.encode(payload))
      return `${payload}.${encode(new Uint8Array(signature))}`
    }
    const request = (jwt: string) => new Request('https://example.test/api/audio/family-theme', { headers: { 'Cf-Access-Jwt-Assertion': jwt } })
    const expiry = Math.floor(Date.now() / 1000) + 60
    const valid = await token('expected', expiry)
    expect(await verifyAccess(request(valid), env)).toBe(true)
    expect(await verifyAccess(request(valid.slice(0, -4) + 'AAAA'), env)).toBe(false)
    expect(await verifyAccess(request(await token('other', expiry)), env)).toBe(false)
    expect(await verifyAccess(request(await token('expected', expiry - 120)), env)).toBe(false)
    expect(await verifyAccess(request(valid), { ...env, ACCESS_TEAM_DOMAIN: 'evil.example' })).toBe(false)
  })
})

describe('аудіо з R2', () => {
  const bucket = {
    head: vi.fn(async (key: string) => key === 'audio/background/family-theme.mp3' ? { size: 10, httpEtag: '"etag"' } : null),
    get: vi.fn(async (_key: string, options?: { range?: { offset: number; length: number } }) => ({ body: new Uint8Array(options?.range?.length ?? 10) })),
  }
  const request = (path: string, options?: RequestInit) => new Request('https://example.test' + path, options)
  const allowed = async () => true
  it('відхиляє неавторизовані запити до звернення в R2', async () => {
    bucket.head.mockClear()
    const response = await audioResponse(request('/api/audio/family-theme'), { AUDIO_BUCKET: bucket }, async () => false)
    expect(response.status).toBe(401)
    expect(bucket.head).not.toHaveBeenCalled()
  })
  it('повертає повний файл, діапазон, HEAD і 304', async () => {
    const fetch = (options?: RequestInit) => audioResponse(request('/api/audio/family-theme', options), { AUDIO_BUCKET: bucket }, allowed)
    expect((await fetch()).status).toBe(200)
    const partial = await fetch({ headers: { Range: 'bytes=2-5' } })
    expect(partial.status).toBe(206)
    expect(partial.headers.get('Content-Range')).toBe('bytes 2-5/10')
    expect((await partial.arrayBuffer()).byteLength).toBe(4)
    expect((await fetch({ headers: { Range: 'bytes=20-' } })).status).toBe(416)
    expect((await fetch({ headers: { Range: 'bytes=1-2,4-5' } })).status).toBe(416)
    expect((await fetch({ method: 'HEAD' })).headers.get('Content-Length')).toBe('10')
    expect((await fetch({ headers: { 'If-None-Match': '"etag"' } })).status).toBe(304)
    expect((await audioResponse(request('/api/audio/other'), { AUDIO_BUCKET: bucket }, allowed)).status).toBe(404)
  })
})
