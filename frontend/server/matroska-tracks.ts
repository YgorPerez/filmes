// The tracks in the header of a Matroska file (MKV, WebM), from the first
// bytes of it. Mediabunny reads them too, but calls a track without a language
// English, as the format says; here it is a track whose language the file does
// not state (#3110).
import { elements, child, text, uint } from '@filmes/finder/matroska'
import { audioRole } from '@filmes/finder/embedded-audio'
import { headerBytes } from './public-fetch'
import type { FileTracks } from './file-tracks'

const EBML = 0x1a45dfa3
const SEGMENT = 0x18538067
const CLUSTER = 0x1f43b675
const TRACKS = 0x1654ae6b
const TRACK_ENTRY = 0xae
const TRACK_TYPE = 0x83
const LANGUAGE = 0x22b59c
const LANGUAGE_BCP47 = 0x22b59d
const CODEC_ID = 0x86
const CODEC_PRIVATE = 0x63a2
const NAME = 0x536e
const FLAG_DEFAULT = 0x88
const FLAG_COMMENTARY = 0x55af
const FLAG_VISUAL_IMPAIRED = 0x55ab
const AUDIO = 0xe1
const CHANNELS = 0x9f
const VIDEO = 0xe0
const PIXEL_WIDTH = 0xb0
const PIXEL_HEIGHT = 0xba

/** Codecs by the names ffmpeg gives them, which Real-Debrid uses too. */
const CODECS: [prefix: string, codec: string][] = [
  ['A_AAC', 'aac'],
  ['A_OPUS', 'opus'],
  ['A_EAC3', 'eac3'],
  ['A_AC3', 'ac3'],
  ['A_DTS', 'dts'],
  ['A_TRUEHD', 'truehd'],
  ['A_VORBIS', 'vorbis'],
  ['A_FLAC', 'flac'],
  ['A_MPEG/L3', 'mp3'],
  ['A_MPEG/L2', 'mp2'],
  ['A_PCM', 'pcm'],
  ['V_MPEG4/ISO/AVC', 'h264'],
  ['V_MPEGH/ISO/HEVC', 'hevc'],
  ['V_MPEG4/ISO', 'mpeg4'],
  ['V_AV1', 'av1'],
  ['V_VP9', 'vp9'],
  ['V_VP8', 'vp8'],
]

const codecOf = (entry: Uint8Array) => {
  const id = text(entry, CODEC_ID) ?? ''
  return CODECS.find(([prefix]) => id.startsWith(prefix))?.[1] ?? null
}

/** The language as BCP 47, or null when the file does not state a single one:
 * absent, `und`, several (`mul`), none (`zxx`), or one without a code. */
export function statedLanguage(tag: string | undefined) {
  if (!tag || /^(?:und|mul|zxx|mis)\b/i.test(tag)) return null
  try {
    return Intl.getCanonicalLocales(tag)[0] ?? null
  } catch {
    // No language tag at all: the file states none.
    return null
  }
}

function audioTrack(entry: Uint8Array): FileTracks['audio'][number] {
  // The format has a reader ignore the old field when the new one is there.
  const language = statedLanguage(
    text(entry, LANGUAGE_BCP47) || text(entry, LANGUAGE),
  )
  const role = audioRole({
    name: text(entry, NAME),
    disposition: {
      commentary: uint(entry, FLAG_COMMENTARY) === 1,
      visuallyImpaired: uint(entry, FLAG_VISUAL_IMPAIRED) === 1,
    },
  })
  return {
    language,
    codec: codecOf(entry),
    channels: uint(child(entry, AUDIO) ?? new Uint8Array(), CHANNELS) ?? 1,
    role: role === 'unknown' ? 'main' : role,
    default: uint(entry, FLAG_DEFAULT) !== 0,
  }
}

/** The H.264 profiles that not every decoder reads: High 10, 4:2:2 and 4:4:4. */
const DEEP_H264 = [110, 122, 244]
/** The HEVC profiles of 8 bits: Main and Main Still Picture. */
const PLAIN_HEVC = [1, 3]

/** Whether the picture needs more than a decoder of 8 bits, by the profile in
 * the decoder's configuration that each format begins with (`avcC`, `hvcC`,
 * `av1C`); undefined when it is not one, or is cut short. The app goes by the profile too
 * (`PictureCheck.kt`). */
const DEEP: Record<string, (setup: Uint8Array) => boolean | undefined> = {
  h264: ([version, profile]) =>
    version === 1 && profile !== undefined
      ? DEEP_H264.includes(profile)
      : undefined,
  hevc: ([version, profile = 0]) =>
    version === 1 && profile & 31
      ? !PLAIN_HEVC.includes(profile & 31)
      : undefined,
  // The profile is in the first three bits, and `high_bitdepth` has its own.
  av1: ([version, profile, depth]) =>
    version === 0x81 && profile !== undefined && depth !== undefined
      ? profile >> 5 !== 0 || (depth & 0x40) !== 0
      : undefined,
}

function videoTrack(entry: Uint8Array): FileTracks['video'] {
  const picture = child(entry, VIDEO) ?? new Uint8Array()
  const codec = codecOf(entry)
  const setup = child(entry, CODEC_PRIVATE)
  const deep = setup && DEEP[codec ?? '']?.(setup)
  return {
    codec,
    width: uint(picture, PIXEL_WIDTH) ?? null,
    height: uint(picture, PIXEL_HEIGHT) ?? null,
    ...(deep !== undefined && { deep }),
  }
}

/** Read each element header once, except for a split ID or size (at most
 * twelve bytes). Jump over payloads and never look beyond a finite Segment. */
export async function matroskaTracks(reply: Response) {
  let at = 0
  let expected: number | undefined = EBML
  let limit = Infinity
  let listStart: number | undefined

  /** Goes past the element, or into the Segment. Gives whether it is one that
   * may be there. */
  function passes(id: number, start: number, end: number) {
    const isExpected = expected === undefined || id === expected
    if (!isExpected || id === CLUSTER || end > limit) return false
    if (expected === SEGMENT) {
      expected = undefined
      limit = end
      at = start
      return true
    }
    if (id === TRACKS) listStart = start
    if (expected === EBML) expected = SEGMENT
    at = end
    return true
  }

  function complete(prefix: Uint8Array) {
    while (listStart === undefined && at < Math.min(prefix.length, limit)) {
      const [element] = elements(prefix.subarray(at, limit))
      if (!element) {
        // A full ID and size can never need more than 4 + 8 bytes.
        if (prefix.length - at >= 12) at = Infinity
        return false
      }
      const start = element.body.byteOffset - prefix.byteOffset
      if (!passes(element.id, start, start + element.size)) {
        // Invalid layout or no Tracks before the first Cluster. Keep the
        // ordinary bounded read and its error handling.
        at = Infinity
        return false
      }
    }
    return listStart !== undefined && at <= prefix.length
  }

  const bytes = await headerBytes(reply, undefined, complete)
  if (!bytes) return undefined
  const tracks =
    listStart !== undefined && at <= bytes.length
      ? parseTracks(bytes.subarray(listStart, at))
      : undefined
  return { length: bytes.length, tracks }
}

function parseTracks(list: Uint8Array): Omit<FileTracks, 'source'> | undefined {
  const entries = [...elements(list)]
    .filter(({ id }) => id === TRACK_ENTRY)
    .map(({ body }) => body)
  const ofType = (type: number) =>
    entries.filter((entry) => uint(entry, TRACK_TYPE) === type)
  const [picture] = ofType(1)
  const audio = ofType(2).map(audioTrack)
  return audio.length
    ? { video: picture ? videoTrack(picture) : null, audio }
    : undefined
}
