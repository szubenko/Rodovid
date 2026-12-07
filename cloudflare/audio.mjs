import catalog from '../src/audio/catalog.json' with { type: 'json' }

const noCache = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }
const reply = (status, body, extra = {}) => new Response(body, { status, headers: { ...noCache, ...extra } })
const decode = value => Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), character => character.charCodeAt(0))

// Trust only the configured issuer and audience, never the issuer in the token.
export async function verifyAccess(request, env) {
  const team = env.ACCESS_TEAM_DOMAIN
  const audience = env.ACCESS_AUDIENCE
  if (!team || !/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(team) || !audience) return false
  const token = request.headers.get('Cf-Access-Jwt-Assertion')
  if (!token || token.length > 16384) return false
  try {
    const parts = token.split('.')
    if (parts.length !== 3) return false
    const decoder = new TextDecoder()
    const header = JSON.parse(decoder.decode(decode(parts[0])))
    const claims = JSON.parse(decoder.decode(decode(parts[1])))
    const now = Math.floor(Date.now() / 1000)
    if (header.alg !== 'RS256' || typeof header.kid !== 'string' || claims.iss !== `https://${team}` ||
      !Array.isArray(claims.aud) || !claims.aud.includes(audience) ||
      typeof claims.exp !== 'number' || claims.exp <= now ||
      (claims.nbf !== undefined && (typeof claims.nbf !== 'number' || claims.nbf > now))) return false
    const response = await fetch(`https://${team}/cdn-cgi/access/certs`)
    if (!response.ok) return false
    const keys = await response.json()
    const jwk = Array.isArray(keys.keys) && keys.keys.find(key => key.kid === header.kid && key.kty === 'RSA')
    if (!jwk) return false
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, decode(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`))
  } catch { return false }
}

function requestedRange(header, size) {
  if (!header) return null
  const match = /^bytes=(\d*)-(\d*)$/.exec(header)
  if (!match || (!match[1] && !match[2]) || size <= 0) return false
  const first = match[1] ? Number(match[1]) : null
  const last = match[2] ? Number(match[2]) : null
  if ((first !== null && !Number.isSafeInteger(first)) || (last !== null && !Number.isSafeInteger(last))) return false
  if (first === null) {
    if (!last) return false
    return { offset: Math.max(0, size - last), length: Math.min(last, size) }
  }
  if (first >= size || (last !== null && last < first)) return false
  return { offset: first, length: Math.min(last ?? size - 1, size - 1) - first + 1 }
}

export async function audioResponse(request, env, verify = verifyAccess) {
  if (!await verify(request, env)) return reply(401, 'Доступ заборонено')
  if (request.method !== 'GET' && request.method !== 'HEAD') return reply(405, null, { Allow: 'GET, HEAD' })
  const match = /^\/api\/audio\/([a-z0-9-]+)$/.exec(new URL(request.url).pathname)
  const track = match && catalog.find(item => item.id === match[1])
  if (!track || typeof track.objectKey !== 'string') return reply(404, 'Запис не знайдено')
  if (!env.AUDIO_BUCKET) return reply(503, 'Сховище недоступне')
  try {
    const head = await env.AUDIO_BUCKET.head(track.objectKey)
    if (!head) return reply(404, 'Запис не знайдено')
    const headers = { ...noCache, 'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes', ETag: head.httpEtag }
    const noneMatch = request.headers.get('If-None-Match')
    if (noneMatch && noneMatch.split(',').some(tag => tag.trim().replace(/^W\//, '') === head.httpEtag || tag.trim() === '*')) return new Response(null, { status: 304, headers })
    // HEAD describes the complete representation; If-Range mismatch ignores Range.
    const rangeHeader = request.method === 'GET' && (!request.headers.has('If-Range') || request.headers.get('If-Range') === head.httpEtag) ? request.headers.get('Range') : null
    const range = requestedRange(rangeHeader, head.size)
    if (range === false) return reply(416, null, { 'Content-Range': `bytes */${head.size}`, 'Accept-Ranges': 'bytes' })
    if (range) {
      headers['Content-Range'] = `bytes ${range.offset}-${range.offset + range.length - 1}/${head.size}`
      headers['Content-Length'] = String(range.length)
    } else headers['Content-Length'] = String(head.size)
    if (request.method === 'HEAD') return new Response(null, { status: 200, headers })
    const object = await env.AUDIO_BUCKET.get(track.objectKey, range ? { range } : undefined)
    if (!object) return reply(404, 'Запис не знайдено')
    return new Response(object.body, { status: range ? 206 : 200, headers })
  } catch { return reply(503, 'Сховище недоступне') }
}
