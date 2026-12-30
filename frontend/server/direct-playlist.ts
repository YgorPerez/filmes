// Audio and variant codecs declared by an HLS master playlist (#3662, #4774)
// for a Direct HTTP link the app plays. Only the text of the
// playlist is read, and never a piece of the video.
import { audioRole } from '@filmes/finder/embedded-audio'
import { languageBase } from '@filmes/finder/source-details'
import type { FileTracks } from './file-tracks'
import { statedLanguage } from './matroska-tracks'
import { headerBytes, LinkFailure } from './public-fetch'

/** How much of a playlist is read, whatever its host sends. */
const READ_BYTES = 64 * 1024

/** A whole playlist shorter than this, in seconds, is no title: an addon lists
 * a one-minute video that says why it has no file (#5130). */
const SHORTEST_TITLE = 90

/** Whether the list of pieces ends, and sooner than any title does. */
function isNoticeList(text: string) {
  if (!/^#EXT-X-ENDLIST/m.test(text)) return false
  let seconds = 0
  for (const [, piece] of text.matchAll(/^#EXTINF:([\d.]+)/gm))
    seconds += Number(piece)
  return seconds > 0 && seconds < SHORTEST_TITLE
}

type Attributes = Partial<Record<string, string>>

/** The attributes of a tag. A quoted value may have commas. */
const attributesOf = (list: string): Attributes =>
  Object.fromEntries(
    [...list.matchAll(/(?:^|,)([A-Z0-9-]+)=(?:"([^"]*)"|([^",]*))/g)].map(
      ([, name, quoted, plain]) => [name, quoted ?? plain],
    ),
  )

function audioTrack(declared: Attributes): FileTracks['audio'][number] {
  const { LANGUAGE, NAME, CHARACTERISTICS = '', CHANNELS } = declared
  const language = languageBase(statedLanguage(LANGUAGE) ?? '')
  const role = audioRole({
    name: NAME,
    disposition: {
      visuallyImpaired: CHARACTERISTICS.includes('describes-video'),
    },
  })
  return {
    language: language || null,
    codec: null,
    channels: Number.parseInt(CHANNELS ?? '', 10) || null,
    role: role === 'unknown' ? 'main' : role,
    default: declared.DEFAULT === 'YES',
  }
}

function variantVideo({ CODECS }: Attributes) {
  const video = CODECS?.split(',')
    .map((value) => value.trim().toLowerCase().split('.')[0]!)
    .filter((name) => !['mp4a', 'ac-3', 'ec-3', 'opus', 'flac'].includes(name))
  if (video?.length !== 1) return undefined
  switch (video[0]) {
    case 'hvc1':
    case 'hev1':
      return 'hevc'
    case 'avc1':
    case 'avc3':
      return 'h264'
    case 'av01':
      return 'av1'
    default:
      return undefined
  }
}

/** One unknown or different variant leaves the master inconclusive. */
function playlistVideo(variants: Attributes[]): FileTracks['video'] {
  const codecs = variants.map(variantVideo)
  const [codec] = codecs
  return codec && codecs.every((other) => other === codec)
    ? { codec, width: null, height: null }
    : null
}

/** The tracks the playlist in `reply` declares, none for one that
 * declares none; undefined for what is no playlist, or a master playlist too
 * long to be read whole. An addon's notice is a failure of the link. */
export async function playlistTracks(reply: Response) {
  const start = await headerBytes(reply, READ_BYTES)
  if (!start) return undefined
  const text = new TextDecoder().decode(start)
  if (!text.startsWith('#EXTM3U')) return undefined
  // A list of pieces declares no audio, however long it is.
  if (/^#EXTINF:/m.test(text)) {
    if (isNoticeList(text)) throw new LinkFailure('notice')
    return { audio: [], video: null }
  }
  if (reply.status === 206 || start.length === READ_BYTES) return undefined
  const tag = '#EXT-X-MEDIA:'
  const lines = text.split(/\r?\n/)
  const stream = '#EXT-X-STREAM-INF:'
  const variants = lines
    .filter((line) => line.startsWith(stream))
    .map((line) => attributesOf(line.slice(stream.length)))
  const groups = new Set(variants.flatMap(({ AUDIO }) => AUDIO || []))
  const audio = lines
    .filter((line) => line.startsWith(tag))
    .map((line) => attributesOf(line.slice(tag.length)))
    .filter(
      (media) => media.TYPE === 'AUDIO' && groups.has(media['GROUP-ID'] ?? ''),
    )
    .map(audioTrack)
  return { audio, video: playlistVideo(variants) }
}
