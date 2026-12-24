// The NAL units of an HEVC packet, and what Dolby Vision puts among them
// (#3160): the metadata of the frame (RPU) and an enhancement layer, in two
// types that H.265 leaves to others.

import type { DolbyVision } from '@filmes/finder/picture-conversion'
import { dolbyMetadata, type DolbyMetadata } from './dolby-metadata'

const METADATA = 62
const ENHANCEMENT = 63

const typeOf = (unit: Uint8Array) => (unit[0]! >> 1) & 63

/** Where the start code at or after `from` is; the end when there is none. */
function startCode(data: Uint8Array, from: number) {
  let at = from
  while (at + 3 <= data.length)
    if (!data[at] && !data[at + 1] && data[at + 2] === 1) return at
    else at++
  return data.length
}

/** The packet's NAL units: each after its length, in `lengthSize` bytes, or
 * after a start code when that is 0. */
export function hevcUnits(data: Uint8Array, lengthSize: number) {
  const units: Uint8Array[] = []
  if (!lengthSize) {
    for (let at = startCode(data, 0); at < data.length;) {
      const next = startCode(data, at + 3)
      units.push(data.subarray(at + 3, next))
      at = next
    }
    return units
  }
  for (let at = 0; at + lengthSize <= data.length;) {
    let size = 0
    for (let i = 0; i < lengthSize; i++) size = size * 256 + data[at + i]!
    at += lengthSize
    if (at + size > data.length) throw new Error('A NAL unit past its packet')
    units.push(data.subarray(at, at + size))
    at += size
  }
  return units
}

/** The units an HEVC decoder has a use for. */
export const pictureUnits = (units: Uint8Array[]) =>
  units.filter((unit) => typeOf(unit) < METADATA || typeOf(unit) > ENHANCEMENT)

/** What the packet says of Dolby Vision; undefined when it has none. The
 * metadata starts with a prefix, its type and format, and the profile it is
 * written in: 1 over a base layer (profiles 7 and 8). Any other is read whole:
 * the colours of a picture without one depend on it (profile 5). */
export function dolbyVisionOf(units: Uint8Array[]): DolbyVision | undefined {
  const metadata = units.find((unit) => typeOf(unit) === METADATA)
  if (!metadata) return undefined
  const [, , prefix, type, , profile] = metadata
  const known = prefix === 0x19 && type! >> 2 === 2
  if (known && ((profile! >> 3) & 15) === 1) return 'base'
  try {
    dolbyMetadata(metadata)
    return 'metadata'
  } catch {
    return 'unreadable'
  }
}

/** Whether a unit starts a picture: a slice of one, and its first. */
const startsPicture = (unit: Uint8Array) =>
  typeOf(unit) < 32 && (unit[2]! & 128) !== 0

/** The metadata of the packet's one picture; throws when that is not sure. */
export function metadataOf(units: Uint8Array[]): DolbyMetadata {
  const [metadata, ...more] = units.filter((unit) => typeOf(unit) === METADATA)
  if (!metadata || more.length || units.filter(startsPicture).length !== 1)
    throw new Error('Not one picture with its Dolby Vision metadata')
  return dolbyMetadata(metadata)
}
