// The image of a report by "Relatar problema" (#2928): a JPEG, the one form both clients make of any picture. Only the
// parts that draw it are kept, so nothing says where, when or with what it was made, whoever sent it.

const MAX_BYTES = 1_048_576
/** The longest side: a small file may still ask for gigabytes to open. */
const MAX_SIDE = 4096

const START = 0xffd8
const END = 0xffd9
/** Baseline, extended and progressive: what browsers and Android write. */
const FRAMES = [0xffc0, 0xffc1, 0xffc2]
const SCAN = 0xffda
/** The frame, the scans and the tables they need. */
const DRAWN = [...FRAMES, SCAN, 0xffc4, 0xffdb, 0xffdd]

/** Where the data of a scan ends: at the next marker that is neither a
 * stuffed byte nor a restart. It has no length of its own. */
const scanEnd = (image: Buffer, from: number) => {
  let at = from
  while (at < image.length) {
    const next = image[at + 1] ?? 0
    if (image[at] === 0xff && next !== 0 && (next < 0xd0 || next > 0xd7)) break
    at++
  }
  return at
}

/** `image` without its metadata, its comments and what comes after its end;
 * undefined when it is no whole JPEG, or too large. */
export const bareJpeg = (bytes: Uint8Array): Uint8Array | undefined => {
  if (bytes.length > MAX_BYTES) return undefined
  // Room past the end, so that a cut file reads as zeros, which end it.
  const image = Buffer.concat([bytes, Buffer.alloc(16)])
  if (image.readUInt16BE(0) !== START) return undefined
  const kept = [image.subarray(0, 2)]
  let framed = false
  let at = 2
  while (at < bytes.length) {
    const marker = image.readUInt16BE(at)
    if (marker === END)
      return framed
        ? Buffer.concat([...kept, image.subarray(at, at + 2)])
        : undefined
    if (marker < 0xff01) return undefined
    if (FRAMES.includes(marker)) {
      const sides = [image.readUInt16BE(at + 5), image.readUInt16BE(at + 7)]
      if (sides.some((side) => side === 0 || side > MAX_SIDE)) return undefined
      framed = true
    }
    const end = at + 2 + image.readUInt16BE(at + 2)
    const next = marker === SCAN ? scanEnd(image, end) : end
    if (DRAWN.includes(marker)) kept.push(image.subarray(at, next))
    at = next
  }
  return undefined
}
