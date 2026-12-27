// EBML elements shared by the server header probe and the web player.
type Element = {
  id: number
  body: Uint8Array
  whole: boolean
  size: number
  offset: number
}

/** A variable-length number at `at`: its first byte says how many follow. */
export function variable(bytes: Uint8Array, at: number, longest: number) {
  const first = bytes[at]
  if (!first) return undefined
  const length = Math.clz32(first) - 23
  if (length > longest || at + length > bytes.length) return undefined
  return { length, bytes: bytes.subarray(at, at + length) }
}
const number = (bytes: Uint8Array) =>
  bytes.reduce((value, byte) => value * 256 + byte, 0)

/** How many bytes an element's content takes; all that is left when the
 * element does not say, which only a Segment or a Cluster may do. */
export function contentSize(size: { length: number; bytes: Uint8Array }) {
  const [first = 0, ...rest] = size.bytes
  const mask = 0xff >> size.length
  const unknown = (first & mask) === mask && rest.every((byte) => byte === 0xff)
  return unknown ? Infinity : number(new Uint8Array([first & mask, ...rest]))
}

/** The elements in `bytes`, in order; the last may be cut short. */
export function* elements(bytes: Uint8Array): Generator<Element> {
  let at = 0
  while (at < bytes.length) {
    const id = variable(bytes, at, 4)
    const size = id && variable(bytes, at + id.length, 8)
    if (!size) return
    const start = at + id.length + size.length
    const end = start + contentSize(size)
    yield {
      id: number(id.bytes),
      body: bytes.subarray(start, end),
      whole: end <= bytes.length,
      size: end - start,
      offset: at,
    }
    at = end
  }
}

export function child(bytes: Uint8Array, id: number) {
  for (const element of elements(bytes))
    if (element.id === id) return element.body
  return undefined
}
export function text(bytes: Uint8Array, id: number) {
  const body = child(bytes, id)
  // A string may be padded with zeros.
  return body && new TextDecoder().decode(body).replace(/\0.*$/s, '')
}
export function uint(bytes: Uint8Array, id: number) {
  const body = child(bytes, id)
  return body && number(body)
}
