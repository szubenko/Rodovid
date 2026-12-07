// One byte range; null means no range, false means invalid or unsatisfiable.
export function parseByteRange(header, size) {
  if (!header) return null
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim())
  if (!match || (!match[1] && !match[2]) || size <= 0) return false
  const start = match[1] ? Number(match[1]) : null
  const end = match[2] ? Number(match[2]) : null
  if ((start !== null && !Number.isSafeInteger(start)) || (end !== null && !Number.isSafeInteger(end))) return false
  if (start === null) {
    if (!end) return false
    return { start: Math.max(0, size - end), end: size - 1 }
  }
  if (start >= size || (end !== null && end < start)) return false
  return { start, end: Math.min(end ?? size - 1, size - 1) }
}
