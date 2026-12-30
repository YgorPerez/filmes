// The check of Real-Debrid's converter (#4917): does it give film now? It has
// no address that says so, and one file proves nothing, because it refuses
// some and fails others. So the check asks for the first second of the newest
// films of the account, and only two different ones that brought nothing make
// an outage. Nothing of the files is kept or logged.
import { pieceAddress } from '@filmes/finder/converted-file'
import type { ConverterVerdict } from './converter-verdict'
import { DebridFailure, downloadId, type ConvertedFile } from './debrid-client'
import { directLink } from './direct-link'
import { AnswerError, outsideFailed, successful } from './outside-failure'

/** The films asked for at most, and how many in vain tell an outage. */
const FILES = 3
const OUTAGE = 2
/** A cold start takes up to 15 s, which is what a page waits too. */
const PIECE_MS = 15_000
const ASK_MS = 5000
/** The first film comes right after the header. */
const MOST_BYTES = 1024 * 1024

export type DownloadRow = Record<string, unknown>
type Asks = {
  /** The newest downloads of the account. */
  downloads: (signal: AbortSignal) => Promise<readonly DownloadRow[]>
  about: (
    download: string,
    signal: AbortSignal,
  ) => Promise<ConvertedFile | undefined>
  /** The converter is known to fail this one (`converter-files.ts`). */
  failed: (download: string) => boolean
}

const isFilm = ({ id, mimeType }: DownloadRow) =>
  downloadId(id) &&
  typeof mimeType === 'string' &&
  mimeType.startsWith('video/')

/** The converter refuses more of these, and works longer on them. */
const isHeavy = ({ filename }: DownloadRow) =>
  /\b(?:hevc|[xh]\.?265|av1|2160p|4k|dv)\b/i.test(String(filename))

/** The films to ask for, each once, the ones that convert best first. One that
 * is known to fail would only make a working service look like it is down. */
function films(rows: readonly DownloadRow[], failed: Asks['failed']) {
  const all = rows.filter(isFilm)
  const failing = new Set(
    all.filter(({ id }) => failed(String(id))).map(({ filename }) => filename),
  )
  const byName = new Map<unknown, DownloadRow>()
  for (const row of all)
    if (!failing.has(row.filename) && !byName.has(row.filename))
      byName.set(row.filename, row)
  return [...byName.values()]
    .sort((a, b) => Number(isHeavy(a)) - Number(isHeavy(b)))
    .slice(0, FILES)
}

/** Reads a piece until its first film. Throws what it brought instead. */
async function firstFilm(file: ConvertedFile, download: string) {
  const over = new AbortController()
  const signal = AbortSignal.any([over.signal, AbortSignal.timeout(PIECE_MS)])
  try {
    const address = pieceAddress({ ...file, download }, file.audio[0]!.track, 0)
    const { body } = successful(await fetch(address, { signal }))
    let bytes = 0
    let end = ''
    for await (const chunk of body ?? []) {
      bytes += chunk.length
      const text = end + Buffer.from(chunk).toString('latin1')
      if (text.includes('moof')) return
      if (bytes > MOST_BYTES) break
      end = text.slice(-3)
    }
    throw new AnswerError('empty')
  } finally {
    over.abort()
  }
}

/** Whether the answer is of the file or of the account, not of the service. */
const isRefusal = (error: unknown) =>
  error instanceof AnswerError &&
  typeof error.said === 'number' &&
  error.said < 500

/** Whether Real-Debrid gives this server the start of the file itself. When it
 * does not, it refuses the server or the network is gone, and what the
 * converter did says nothing. */
async function reaches({ download }: DownloadRow) {
  const link = directLink(download)
  if (!link) throw new AnswerError('empty')
  const reply = await fetch(link, {
    headers: { Range: 'bytes=0-0' },
    signal: AbortSignal.timeout(ASK_MS),
  })
  await reply.body?.cancel()
  successful(reply)
}

const told = (error: unknown) =>
  outsideFailed('real-debrid', 'converter check', error)

/** What came of one film: `nothing` from the service, `refused` when the file
 * is one it does not convert, and `unreached` when no answer came whole. */
type Outcome = 'film' | 'nothing' | 'refused' | 'unreached'

async function askFor(
  download: string,
  about: Asks['about'],
): Promise<Outcome> {
  const file = await about(download, AbortSignal.timeout(ASK_MS)).catch(
    (error: unknown) => {
      // It answered of this file. Unanswered, no other would tell more.
      if (error instanceof DebridFailure && error.kind.startsWith('file_'))
        return undefined
      if (error instanceof DebridFailure && error.kind === 'entry_gone')
        return undefined
      throw error
    },
  )
  if (!file) return 'refused'
  try {
    await firstFilm(file, download)
    return 'film'
  } catch (error) {
    told(error)
    if (isRefusal(error)) return 'refused'
    // `fetch` throws it when the network fails; a silence is a timeout.
    return error instanceof TypeError ? 'unreached' : 'nothing'
  }
}

async function verdictOf(asks: Asks): Promise<ConverterVerdict> {
  const downloads = await asks.downloads(AbortSignal.timeout(ASK_MS))
  const rows = films(downloads, asks.failed)
  let failed = 0
  for (const row of rows) {
    const outcome = await askFor(String(row.id), asks.about)
    if (outcome === 'film') return 'up'
    if (outcome === 'nothing' && ++failed === OUTAGE) {
      await reaches(row)
      return 'down'
    }
  }
  // No film to ask for, or not enough of them to tell.
  told(new AnswerError('empty'))
  return 'unknown'
}

/** Never throws: the log has why it could not tell. */
export const checkConverter = (asks: Asks) =>
  verdictOf(asks).catch((error: unknown): ConverterVerdict => {
    told(error)
    return 'unknown'
  })

const VERDICTS: Record<Outcome, ConverterVerdict> = {
  film: 'up',
  nothing: 'down',
  refused: 'unknown',
  unreached: 'unknown',
}

/** The same of one file that a page got nothing of (#4918), asked right after
 * the service gave film of another. Never throws. */
export const checkConverted = (download: string, about: Asks['about']) =>
  askFor(download, about).then(
    (outcome) => VERDICTS[outcome],
    (error: unknown): ConverterVerdict => {
      told(error)
      return 'unknown'
    },
  )
