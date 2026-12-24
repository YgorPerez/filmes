// The metadata of a frame in Dolby Vision profile 5 (#3161), the RPU: how its
// samples become the light of a picture. H.265 leaves the unit's type to
// others, and ETSI GS CCM 001 says what the numbers mean. How they are written
// is a port of the `dolby_vision` crate of dovi_tool, whose licence is on the
// libraries page (scripts/notices/dovi_tool-LICENSE.txt):
// https://github.com/quietvoid/dovi_tool, rpu_data_header.rs,
// rpu_data_mapping.rs, vdr_dm_data.rs and dovi_rpu.rs.
//
// It comes from a file nobody vouches for, and a wrong number is a wrong
// color: whatever is not the form profile 5 is written in throws.

/** One stretch of a curve: a polynomial of the sample itself, or a sum over
 * the three samples and their products (MMR). */
export type Piece =
  | { polynomial: number[] }
  | { constant: number; orders: number[][] }

/** How the samples of a component are reshaped: a piece from each of `pivots`
 * to the next, in levels of 10 bits. */
export type Curve = { pivots: number[]; pieces: Piece[] }

export type DolbyMetadata = {
  /** Of the luma and of the two chroma planes. */
  curves: Curve[]
  /** From the reshaped samples, less `offset`, to the signal of the three
   * cones, by rows. */
  toCones: number[]
  offset: number[]
  /** From the light of the cones, as mixed in the file, to that of each, by
   * rows. */
  unmix: number[]
}

/** The unit's header, then the prefix of the metadata. */
const HEADER = 2
const PREFIX = 0x19
const LAST = 0x80
const CRC_BYTES = 4
const MOST_PIECES = 8
/** Products in each order of an MMR: Y, U, V, YU, YV, UV and YUV. */
const PRODUCTS = 7

function refuse(what: string): never {
  throw new Error(`Dolby Vision metadata not read: ${what}`)
}

function expected(ok: boolean, what: string) {
  if (!ok) refuse(what)
}

class Bits {
  private at = 0

  constructor(private readonly bytes: Uint8Array) {}

  /** `count` bits, up to 32. */
  read(count: number) {
    let value = 0
    for (let left = count; left > 0; left--, this.at++) {
      const byte = this.bytes[this.at >> 3] ?? refuse('it ends early')
      value = value * 2 + ((byte >> (7 - (this.at & 7))) & 1)
    }
    return value
  }

  flag() {
    return this.read(1) === 1
  }

  signed(count: number) {
    const value = this.read(count)
    return value < 2 ** (count - 1) ? value : value - 2 ** count
  }

  /** ue(v) of H.265. */
  exponential() {
    let zeros = 0
    while (!this.flag()) expected(++zeros < 32, 'a number too long')
    return 2 ** zeros - 1 + this.read(zeros)
  }

  /** se(v) of H.265. */
  signedExponential() {
    const value = this.exponential()
    return value % 2 ? (value + 1) / 2 : -value / 2
  }
}

const times = <T>(count: number, one: () => T) =>
  Array.from({ length: count }, one)

/** The unit's bytes without the ones that keep a start code out of it. */
function payload(unit: Uint8Array) {
  const out = new Uint8Array(unit.length)
  let size = 0
  let zeros = 0
  for (const byte of unit.subarray(HEADER)) {
    if (zeros >= 2 && byte === 3) {
      zeros = 0
      continue
    }
    zeros = byte ? 0 : zeros + 1
    out[size++] = byte
  }
  while (size && !out[size - 1]) size--
  return out.subarray(0, size)
}

const CRC_TABLE = Int32Array.from({ length: 256 }, (_, byte) => {
  let crc = byte << 24
  for (let bit = 0; bit < 8; bit++)
    crc = crc < 0 ? (crc << 1) ^ 0x04c11db7 : crc << 1
  return crc
})

/** CRC-32/MPEG-2; 0 over bytes that end in their own. */
const checksum = (bytes: Uint8Array) =>
  bytes.reduce(
    (crc, byte) => (crc << 8) ^ CRC_TABLE[(crc >>> 24) ^ byte]!,
    0xffffffff | 0,
  )

/** What is between the prefix and the last byte, once its checksum is right. */
function body(unit: Uint8Array) {
  const bytes = payload(unit)
  expected(
    bytes.length > CRC_BYTES + 2 &&
      bytes[0] === PREFIX &&
      bytes.at(-1) === LAST,
    'its frame',
  )
  const checked = bytes.subarray(1, -1)
  expected(checksum(checked) === 0, 'its checksum')
  return new Bits(checked.subarray(0, -CRC_BYTES))
}

/** The bits of a coefficient's fraction, from a header that says profile 5
 * and nothing this reader leaves out. */
function header(bits: Bits) {
  expected(bits.read(6) === 2, 'its type')
  const format = bits.read(11)
  expected((format & 0x700) === 0, 'its format')
  expected(bits.read(4) === 0 && bits.read(4) === 0, 'its profile')
  expected(bits.flag(), 'no sequence information')
  bits.flag() // How chroma is resampled for another layer.
  expected(bits.read(2) === 0, 'coefficients in floating point')
  const fraction = bits.exponential()
  expected(fraction <= 23, 'coefficients too fine')
  bits.read(2)
  expected(bits.flag(), 'a television range')
  // The film's bits, the enhancement layer's and the result's, less 8.
  expected(bits.exponential() === 2, 'not 10 bits')
  bits.exponential()
  expected(bits.exponential() <= 6, 'its result')
  bits.flag()
  expected(bits.read(3) === 0, 'compressed')
  bits.flag()
  expected(bits.flag(), 'an enhancement layer')
  expected(bits.flag(), 'no colors')
  expected(!bits.flag(), 'the mapping of an earlier frame')
  return fraction
}

/** Where the pieces of a curve start, and where the last one ends. */
function pivots(bits: Bits) {
  const pieces = bits.exponential() + 1
  expected(pieces <= MOST_PIECES, 'its pieces')
  let level = 0
  const found = times(pieces + 1, () => (level += bits.read(10)))
  expected(level < 1024, 'its pivots')
  return found
}

function piece(bits: Bits, coefficient: () => number, luma: boolean): Piece {
  const method = bits.exponential()
  expected(method === 0 || (method === 1 && !luma), 'its mapping')
  if (method === 1) {
    const orders = bits.read(2) + 1
    expected(orders <= 3, 'its order')
    return {
      constant: coefficient(),
      orders: times(orders, () => times(PRODUCTS, coefficient)),
    }
  }
  const order = bits.exponential() + 1
  expected(order <= 2, 'its order')
  expected(order === 2 || !bits.flag(), 'an interpolation')
  return { polynomial: times(order + 1, coefficient) }
}

function mapping(bits: Bits, fraction: number): Curve[] {
  const coefficient = () =>
    bits.signedExponential() + bits.read(fraction) / 2 ** fraction
  bits.exponential() // Its number.
  expected(
    bits.exponential() === 0 && bits.exponential() === 0,
    'its color space',
  )
  const all = times(3, () => pivots(bits))
  expected(
    bits.exponential() === 0 && bits.exponential() === 0,
    'a picture in parts',
  )
  return all.map((own, component) => ({
    pivots: own,
    pieces: times(own.length - 1, () =>
      piece(bits, coefficient, component === 0),
    ),
  }))
}

/** The metadata of a frame in profile 5, from its unit; throws when it cannot
 * be read whole. */
export function dolbyMetadata(unit: Uint8Array): DolbyMetadata {
  const bits = body(unit)
  const curves = mapping(bits, header(bits))
  for (let id = 0; id < 3; id++) bits.exponential()
  return {
    curves,
    toCones: times(9, () => bits.signed(16) / 2 ** 13),
    offset: times(3, () => bits.read(32) / 2 ** 28),
    unmix: times(9, () => bits.signed(16) / 2 ** 14),
  }
}
