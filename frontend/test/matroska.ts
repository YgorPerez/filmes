// The start of a Matroska file, built by hand: its header, with the tracks a
// test names and no picture or sound after it.

const size = (bytes: number) => [
  0x10 | (bytes >>> 24),
  (bytes >>> 16) & 255,
  (bytes >>> 8) & 255,
  bytes & 255,
]
const id = (hex: string) => [...Buffer.from(hex, 'hex')]

function element(hex: string, ...content: (number[] | string)[]) {
  const body = content.flatMap((part) =>
    typeof part === 'string' ? [...Buffer.from(part)] : part,
  )
  return [...id(hex), ...size(body.length), ...body]
}
const uint = (hex: string, value: number) =>
  element(hex, [(value >>> 8) & 255, value & 255])

type AudioTrack = {
  codec: string
  /** The old field, `Language`. */
  language?: string
  /** `LanguageBCP47`. */
  bcp47?: string
  channels?: number
  name?: string
  commentary?: boolean
  description?: boolean
  notDefault?: boolean
}

export const audioTrack = (track: AudioTrack) =>
  element(
    'ae',
    uint('83', 2),
    track.language === undefined ? [] : element('22b59c', track.language),
    track.bcp47 === undefined ? [] : element('22b59d', track.bcp47),
    element('86', track.codec),
    track.name ? element('536e', track.name) : [],
    track.commentary ? uint('55af', 1) : [],
    track.description ? uint('55ab', 1) : [],
    track.notDefault ? uint('88', 0) : [],
    element('e1', track.channels ? uint('9f', track.channels) : []),
  )

/** `setup`: the decoder's configuration (`CodecPrivate`), none without it. */
export const videoTrack = (
  codec: string,
  width: number,
  height: number,
  setup?: number[],
) =>
  element(
    'ae',
    uint('83', 1),
    element('86', codec),
    setup ? element('63a2', setup) : [],
    element('e0', uint('b0', width), uint('ba', height)),
  )

/** The configuration of HEVC as a real file has it: Main in 8 bits, Main 10 in
 * 10 (`hvcC`, ISO/IEC 14496-15). */
export function hevcSetup(bits: 8 | 10) {
  const setup = Buffer.from(
    '010160000000900000000078f000fcfdf8f800000f00',
    'hex',
  )
  setup[1] = bits === 10 ? 2 : 1
  // The depth of the luma and of the chroma, less 8.
  setup[17] = setup[18] = 0xf8 + bits - 8
  return [...setup]
}

const VOID = 'ec'

/** A file whose Segment does not say its size, as a live muxer writes it;
 * `before` bytes of padding come ahead of the tracks. */
export const matroska = (tracks: number[][], before = 8) =>
  new Uint8Array([
    ...element('1a45dfa3', element('4282', 'matroska')),
    ...id('18538067'),
    ...id('01ffffffffffffff'),
    ...element(
      VOID,
      Array.from({ length: before }, () => 0),
    ),
    ...element('1654ae6b', ...tracks),
    ...element('1f43b675', [1, 2, 3]),
  ])
