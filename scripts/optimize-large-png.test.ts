import { crc32, deflateSync, inflateSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { optimizeLargePng } from './optimize-large-png.ts'

function chunk(type: string, data: Buffer) {
  const result = Buffer.alloc(data.length + 12)
  result.writeUInt32BE(data.length)
  result.write(type, 4, 'ascii')
  data.copy(result, 8)
  result.writeUInt32BE(crc32(result.subarray(4, -4)), result.length - 4)
  return result
}

it('preserves image data and metadata while recompressing PNG chunks', () => {
  const raw = Buffer.alloc(100_000, 42)
  const image = deflateSync(raw, { level: 0 })
  const metadata = chunk('tEXt', Buffer.from('title\0original'))
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), metadata,
    chunk('IDAT', image.subarray(0, 100)), chunk('IDAT', image.subarray(100)), chunk('IEND', Buffer.alloc(0))])
  const optimized = optimizeLargePng(png)
  expect(optimized.length).toBeLessThan(png.length)
  expect(optimized.subarray(8, 8 + metadata.length)).toEqual(metadata)
  const offset = 8 + metadata.length
  const length = optimized.readUInt32BE(offset)
  expect(inflateSync(optimized.subarray(offset + 8, offset + 8 + length))).toEqual(raw)
  expect(optimized.readUInt32BE(offset + 8 + length)).toBe(crc32(optimized.subarray(offset + 4, offset + 8 + length)))
  expect(() => optimizeLargePng(Buffer.from('invalid'))).toThrow('Invalid PNG')
})
