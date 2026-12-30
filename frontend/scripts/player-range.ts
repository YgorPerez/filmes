// Both loopback servers support a single explicit start and an optional end.
export function byteRange(size: number, header: string | undefined) {
  const match = /^bytes=(\d+)-(\d*)$/.exec(header ?? '')
  if (!match) return { status: 200, start: 0, end: size - 1 }
  const start = Number(match[1])
  const end = Math.min(Number(match[2] || size - 1), size - 1)
  return start > end ? null : { status: 206, start, end }
}
