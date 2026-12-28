// Audio and variant codecs declared by an HLS master playlist (#3662, #4774)
// for a Direct HTTP link the app plays. Only the text of the
// playlist is read, and never a piece of the video.
import { audioRole } from '@filmes/finder/embedded-audio'
import { languageBase } from '@filmes/finder/source-details'
import type { FileTracks } from './file-tracks'
import { statedLanguage } from './matroska-tracks'
import { headerBytes } from './public-fetch'

/** How much of a playlist is read, whatever its host sends. */
const READ_BYTES = 64 * 1024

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
function playlistVideo(lines: string[]): FileTracks['video'] {
  const tag = '#EXT-X-STREAM-INF:'
  const codecs = lines
    .filter((line) => line.startsWith(tag))
    .map((line) => variantVideo(attributesOf(line.slice(tag.length))))
  const [codec] = codecs
  return codec && codecs.every((other) => other === codec)
    ? { codec, width: null, height: null }
    : null
}

/** The tracks the playlist in `reply` declares, none for one that
 * declares none; undefined for what is no playlist, or a master playlist too
 * long to be read whole. */
export async function playlistTracks(reply: Response) {
  const start = await headerBytes(reply, READ_BYTES)
  if (!start) return undefined
  const text = new TextDecoder().decode(start)
  if (!text.startsWith('#EXTM3U')) return undefined
  // A list of pieces declares no audio, however long it is.
  if (/^#EXTINF:/m.test(text)) return { audio: [], video: null }
  if (reply.status === 206 || start.length === READ_BYTES) return undefined
  const tag = '#EXT-X-MEDIA:'
  const lines = text.split(/\r?\n/)
  const audio = lines
    .filter((line) => line.startsWith(tag))
    .map((line) => attributesOf(line.slice(tag.length)))
    .filter(({ TYPE }) => TYPE === 'AUDIO')
    .map(audioTrack)
  return { audio, video: playlistVideo(lines) }
}
