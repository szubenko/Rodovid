import { crc32, deflateSync, inflateSync } from 'node:zlib'

const signature = Buffer.from('89504e470d0a1a0a', 'hex')

// Recompress only the image stream; preserve every other PNG chunk verbatim.
export function optimizeLargePng(bytes: Buffer): Buffer {
  if (!bytes.subarray(0, 8).equals(signature)) throw new Error('Invalid PNG signature')
  const chunks: Buffer[] = [signature]
  const imageData: Buffer[] = []
  let inserted = false
  let offset = 8
  while (offset < bytes.length) {
    if (offset + 12 > bytes.length) throw new Error('Truncated PNG chunk')
    const length = bytes.readUInt32BE(offset)
    const end = offset + length + 12
    if (end > bytes.length) throw new Error('Truncated PNG chunk')
    const type = bytes.toString('ascii', offset + 4, offset + 8)
    if (type === 'acTL') throw new Error('Animated PNG cannot be optimized')
    if (type === 'IDAT') {
      if (inserted) throw new Error('Non-consecutive PNG image chunks')
      imageData.push(bytes.subarray(offset + 8, end - 4))
    } else {
      if (imageData.length && !inserted) {
        const compressed = deflateSync(inflateSync(Buffer.concat(imageData)), { level: 9 })
        const chunk = Buffer.allocUnsafe(compressed.length + 12)
        chunk.writeUInt32BE(compressed.length, 0)
        chunk.write('IDAT', 4, 'ascii')
        compressed.copy(chunk, 8)
        chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4)
        chunks.push(chunk)
        inserted = true
      }
      chunks.push(bytes.subarray(offset, end))
    }
    offset = end
  }
  if (!inserted) throw new Error('Missing PNG image data')
  const optimized = Buffer.concat(chunks)
  return optimized.length < bytes.length ? optimized : bytes
}
