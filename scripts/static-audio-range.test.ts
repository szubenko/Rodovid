import { describe, expect, it } from 'vitest'
import { parseByteRange } from '../cloudflare/byte-range.mjs'
// Pages Functions are JavaScript entry points bundled by Cloudflare.
// @ts-expect-error JavaScript Pages entry has no TypeScript declaration.
import { onRequest } from '../functions/assets/audio/[[path]].js'

describe('часткове завантаження статичного аудіо', () => {
  const bytes = new TextEncoder().encode('0123456789')
  const env = { ASSETS: { fetch: async () => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(bytes.subarray(0, 3))
      controller.enqueue(bytes.subarray(3, 7))
      controller.enqueue(bytes.subarray(7))
      controller.close()
    },
  }), { headers: { 'Content-Type': 'audio/mpeg', 'Content-Length': '10', ETag: '"v1"' } }) } }
  const request = (headers: Record<string, string> = {}, method = 'GET') => new Request('https://example.test/assets/audio/test.mp3', { method, headers })
  it('розпізнає звичайні, відкриті й суфіксні діапазони', () => {
    expect(parseByteRange('bytes=2-5', 10)).toEqual({ start: 2, end: 5 })
    expect(parseByteRange('bytes=7-', 10)).toEqual({ start: 7, end: 9 })
    expect(parseByteRange('bytes=-3', 10)).toEqual({ start: 7, end: 9 })
    expect(parseByteRange('bytes=10-', 10)).toBe(false)
    expect(parseByteRange('bytes=1-2,4-5', 10)).toBe(false)
  })
  it('Pages Function повертає відповідні байти й заголовки', async () => {
    const part = await onRequest({ request: request({ Range: 'bytes=2-5' }), env })
    expect(part.status).toBe(206)
    expect(part.headers.get('Content-Range')).toBe('bytes 2-5/10')
    expect(part.headers.get('Content-Length')).toBe('4')
    expect(part.headers.get('Cache-Control')).toBe('private, no-store')
    expect(await part.text()).toBe('2345')
    const bad = await onRequest({ request: request({ Range: 'bytes=10-' }), env })
    expect(bad.status).toBe(416)
    expect(bad.headers.get('Content-Range')).toBe('bytes */10')
    const full = await onRequest({ request: request({ Range: 'bytes=2-5', 'If-Range': '"old"' }), env })
    expect(full.status).toBe(200)
    expect(await full.text()).toBe('0123456789')
    const head = await onRequest({ request: request({}, 'HEAD'), env })
    expect(head.status).toBe(200)
    expect(head.headers.get('Content-Length')).toBe('10')
    expect(await head.text()).toBe('')
  })
})
