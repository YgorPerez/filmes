// How the server learns the Faixas do arquivo (#3314): from the first bytes of
// a file Real-Debrid opened, else from Real-Debrid's own list. Of a
// failure only its kind is logged: its message may carry the link.
import { knownTracks, recordTracks, type FileTracks } from './file-tracks'
import { matroskaTracks, statedLanguage } from './matroska-tracks'
import { AnswerError, outsideFailed } from './outside-failure'
import { call, convertedTracks } from './real-debrid'

/** How much of the start of a file is read, whatever its host sends. */
const READ_BYTES = 256 * 1024
/** For each of the two readings. */
const READ_MS = 10_000

/** The first bytes of a reply, at most `READ_BYTES`; the rest is refused. */
async function firstBytes(reply: Response) {
  const chunks: Uint8Array[] = []
  let length = 0
  // Leaving the loop cancels the body.
  for await (const chunk of reply.body ?? []) {
    chunks.push(chunk)
    length += chunk.length
    if (length >= READ_BYTES) break
  }
  return new Uint8Array(Buffer.concat(chunks).subarray(0, READ_BYTES))
}

async function headerTracks(
  url: string,
  signal: AbortSignal,
): Promise<FileTracks | undefined> {
  const reply = await fetch(url, {
    signal,
    redirect: 'error',
    headers: {
      Range: `bytes=0-${READ_BYTES - 1}`,
      'Accept-Encoding': 'identity',
    },
  })
  const fromStart =
    reply.status === 200 ||
    (reply.status === 206 &&
      reply.headers.get('Content-Range')?.startsWith('bytes 0-'))
  if (!fromStart) {
    await reply.body?.cancel()
    throw new AnswerError(reply.status)
  }
  const tracks = matroskaTracks(await firstBytes(reply))
  return tracks && { source: 'header', ...tracks }
}

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null
/** A codec by its name, and nothing else a provider may write there. */
const codecName = (value: unknown) =>
  typeof value === 'string' && /^[a-z0-9_]{1,20}$/.test(value) ? value : null
const pixels = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value > 0
    ? value
    : null
/** Real-Debrid writes 5.1 where a file says 6. */
const channelCount = (channels: number | undefined) =>
  channels === undefined
    ? null
    : Math.floor(channels) + Math.round((channels % 1) * 10)

/** The tracks as Real-Debrid lists them, even for a file it does not convert
 * (`convertedFile` wants one it does). */
async function providerTracks(
  key: string,
  download: string,
  signal: AbortSignal,
): Promise<FileTracks | undefined> {
  const { data } = await call(
    key,
    signal,
    'link',
    'streaming/mediaInfos/' + download,
  )
  const { details } = data
  if (!record(details) || !record(details.audio)) return undefined
  const audio = convertedTracks(details.audio)
  // One track left out could be the first.
  if (!audio.length || audio.length !== Object.keys(details.audio).length)
    return undefined
  const video = record(details.video)
    ? Object.values(details.video).find(record)
    : undefined
  return {
    source: 'provider',
    video: video
      ? {
          codec: codecName(video.codec),
          width: pixels(video.width),
          height: pixels(video.height),
        }
      : null,
    audio: audio.map(({ language, codec, channels }) => ({
      language: statedLanguage(language),
      codec: codecName(codec),
      channels: channelCount(channels),
      role: null,
      default: null,
    })),
  }
}

/** Learns the tracks of the file a play opened, beside its answer. */
export function learnBeside(
  { tracksId, download }: { tracksId?: string; download?: string },
  url: string,
  key: string,
) {
  if (tracksId) void learnTracks({ fileId: tracksId, url, download }, key)
}

/** Learns and keeps the tracks of a file Real-Debrid opened: from its start,
 * else from Real-Debrid's list. `fileId` is a `definiteFile`, `url` the
 * unrestricted link, already checked, and `download` Real-Debrid's id for it.
 * Answers what is known in the end; a header read before is not read again.
 * It never throws. */
export async function learnTracks(
  { fileId, url, download }: { fileId: string; url: string; download?: string },
  key: string,
  signal?: AbortSignal,
): Promise<FileTracks | undefined> {
  const known = knownTracks([fileId]).get(fileId)
  if (known?.source === 'header') return known
  const reading = async (
    operation: string,
    read: (signal: AbortSignal) => Promise<FileTracks | undefined>,
  ) => {
    const limit = AbortSignal.timeout(READ_MS)
    try {
      return await read(signal ? AbortSignal.any([limit, signal]) : limit)
    } catch (error) {
      // Whoever asked gave up: nothing failed.
      if (!signal?.aborted) outsideFailed('real-debrid', operation, error)
      return undefined
    }
  }
  const learned =
    (await reading('file start', (limit) => headerTracks(url, limit))) ??
    known ??
    (download
      ? await reading('file tracks', (limit) =>
          providerTracks(key, download, limit),
        )
      : undefined)
  if (!learned) return undefined
  if (learned !== known) recordTracks(fileId, learned)
  // Someone else may have read the header meanwhile.
  return knownTracks([fileId]).get(fileId) ?? learned
}
