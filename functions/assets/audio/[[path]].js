/* global Headers, ReadableStream, Request, Response */
import { parseByteRange } from '../../../cloudflare/byte-range.mjs'

// Pages static assets do not always support range requests. The audio files
// remain in the static build; this function serves a slice without buffering them.
export async function onRequest({ request, env }) {
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } })
  const asset = await env.ASSETS.fetch(new Request(request.url, { method: 'GET', headers: { 'Accept-Encoding': 'identity' } }))
  if (!asset.ok) return asset
  const headers = new Headers(asset.headers)
  headers.set('Cache-Control', 'private, no-store')
  headers.set('Accept-Ranges', 'bytes')
  let size = Number(headers.get('Content-Length'))
  let source = asset.body
  if ((!Number.isSafeInteger(size) || size <= 0) && source) {
    const bytes = await asset.arrayBuffer()
    size = bytes.byteLength
    source = new Response(bytes).body
    headers.set('Content-Length', String(size))
  }
  if (!Number.isSafeInteger(size) || size <= 0 || !source) return new Response(null, { status: 503, headers: { 'Cache-Control': 'private, no-store' } })
  if (request.method === 'HEAD') { await source.cancel(); return new Response(null, { status: 200, headers }) }
  const ifRange = request.headers.get('If-Range')
  const range = parseByteRange(ifRange && ifRange !== headers.get('ETag') ? null : request.headers.get('Range'), size)
  if (range === false) {
    await source.cancel()
    headers.set('Content-Range', `bytes */${size}`)
    headers.set('Content-Length', '0')
    return new Response(null, { status: 416, headers })
  }
  if (!range) return new Response(source, { status: 200, headers })
  headers.set('Content-Range', `bytes ${range.start}-${range.end}/${size}`)
  headers.set('Content-Length', String(range.end - range.start + 1))
  const reader = source.getReader()
  let offset = 0
  const body = new ReadableStream({
    async pull(controller) {
      try {
        while (true) {
          const part = await reader.read()
          if (part.done) { controller.close(); return }
          const start = offset
          offset += part.value.length
          if (offset > range.start && start <= range.end) {
            controller.enqueue(part.value.subarray(Math.max(0, range.start - start), Math.min(part.value.length, range.end + 1 - start)))
          }
          if (offset > range.end) { controller.close(); await reader.cancel(); return }
          if (offset > range.start) return
        }
      } catch (error) { controller.error(error) }
    },
    cancel() { return reader.cancel() },
  })
  return new Response(body, { status: 206, headers })
}
