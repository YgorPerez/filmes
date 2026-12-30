// How the server learns the Faixas do arquivo (#3314): from the first bytes of
// a file the debrid opened, else from the service's own list. Of a
// failure only its kind is logged: its message may carry the link.
import { inspected, observed } from './playback-stages'
import { knownTracks, recordTracks, type FileTracks } from './file-tracks'
import { matroskaTracks } from './matroska-tracks'
import { AnswerError, outsideFailed } from './outside-failure'
import { fetchPublic, HEADER_REQUEST, headerBytes } from './public-fetch'
import { clientOf, type DebridAccess } from './debrid-clients'

/** For each of the two readings. */
const READ_MS = 10_000

async function headerTracks(
  url: string,
  signal: AbortSignal,
): Promise<FileTracks | undefined> {
  // A debrid link sometimes leads to another host (#5044).
  const { reply } = await fetchPublic(url, {
    method: 'GET',
    signal,
    headers: HEADER_REQUEST,
    ours: true,
  })
  const start = await headerBytes(reply)
  if (!start) throw new AnswerError(reply.status)
  const tracks = matroskaTracks(start)
  if (!tracks) console.warn('Finder resolver debrid tracks unreadable')
  return tracks && { source: 'header', ...tracks }
}

/** Learns the tracks of the file a play opened, beside its answer,
 * and tells `learned` of them. */
export function learnBeside(
  {
    tracksIds,
    download,
    checkedTracks,
  }: {
    tracksIds?: readonly string[]
    download?: string
    checkedTracks?: boolean
  },
  url: string,
  access: DebridAccess,
  learned?: (tracks: FileTracks) => void,
) {
  if (tracksIds && !checkedTracks)
    void learnTracks({ fileIds: tracksIds, url, download }, access).then(
      (tracks) => tracks && learned?.(tracks),
    )
}

/** What is known of a file under any of its ids, a header first. */
function knownOf(fileIds: readonly string[]) {
  const known = [...knownTracks(fileIds).values()]
  return known.find(({ source }) => source === 'header') ?? known[0]
}

/** Keeps `tracks` under each of the ids that does not have them yet. */
function keep(fileIds: readonly string[], tracks: FileTracks) {
  const known = knownTracks(fileIds)
  for (const id of fileIds)
    if (known.get(id)?.source !== tracks.source) recordTracks(id, tracks)
}

/** Learns and keeps the tracks of a file the debrid opened: from its start,
 * else from the service's list, when it has one. `fileIds` is its
 * `definiteFile`, and `url` and `download` are the `OpenedFile`'s.
 * Answers what is known in the end; a header read before is not read again.
 * It never throws. */
export async function learnTracks(
  {
    fileIds = [],
    url,
    download,
  }: { fileIds?: readonly string[]; url: string; download?: string },
  access: DebridAccess,
  signal?: AbortSignal,
): Promise<FileTracks | undefined> {
  observed('inspections')
  const client = clientOf(access)
  const known = knownOf(fileIds)
  if (known?.source === 'header') {
    keep(fileIds, known)
    return inspected(known)
  }
  const reading = async (
    operation: string,
    read: (signal: AbortSignal) => Promise<FileTracks | undefined>,
  ) => {
    const limit = AbortSignal.timeout(READ_MS)
    try {
      return await read(signal ? AbortSignal.any([limit, signal]) : limit)
    } catch (error) {
      // Whoever asked gave up: nothing failed.
      if (!signal?.aborted) outsideFailed(client.service, operation, error)
      return undefined
    }
  }
  const learned =
    (await reading('file start', (limit) => headerTracks(url, limit))) ??
    known ??
    (download
      ? await reading(
          'file tracks',
          async (limit) => await client.tracks?.(download, limit),
        )
      : undefined)
  if (!learned) return undefined
  keep(fileIds, learned)
  // Someone else may have read the header meanwhile.
  return inspected(knownOf(fileIds) ?? learned)
}
