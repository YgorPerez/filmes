// How the server learns the Faixas do arquivo (#3314): from the first bytes of
// a file the debrid opened, else from the service's own list. Of a
// failure only its kind is logged: its message may carry the link.
import { knownTracks, recordTracks, type FileTracks } from './file-tracks'
import { matroskaTracks } from './matroska-tracks'
import { AnswerError, outsideFailed } from './outside-failure'
import { clientOf, type DebridAccess } from './debrid-clients'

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

/** Learns the tracks of the file a play opened, beside its answer. */
export function learnBeside(
  { tracksId, download }: { tracksId?: string; download?: string },
  url: string,
  access: DebridAccess,
) {
  if (tracksId) void learnTracks({ fileId: tracksId, url, download }, access)
}

/** Learns and keeps the tracks of a file the debrid opened: from its start,
 * else from the service's list, when it has one. `fileId` is a
 * `definiteFile`, and `url` and `download` are the `OpenedFile`'s.
 * Answers what is known in the end; a header read before is not read again.
 * It never throws. */
export async function learnTracks(
  { fileId, url, download }: { fileId: string; url: string; download?: string },
  access: DebridAccess,
  signal?: AbortSignal,
): Promise<FileTracks | undefined> {
  const client = clientOf(access)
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
  if (learned !== known) recordTracks(fileId, learned)
  // Someone else may have read the header meanwhile.
  return knownTracks([fileId]).get(fileId) ?? learned
}
