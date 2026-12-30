// What every Serviço de debrid is to the rest of the server (ADR 0020): one
// `DebridClient` per service, and one vocabulary for how it fails. Only a
// client talks to its service. Which file to open, and whether a play or a
// Conferência do arquivo opens it, is decided outside: `debrid-playback.ts`,
// `debrid-files.ts` and `track-check.ts`.
import type { DebridService } from '@filmes/finder/administration'
import { AddonFailure, type Stream } from './addons/stremio'
import {
  alternateEpisode,
  episodeCode as parseEpisode,
  episodeEntry,
  mappedPath,
} from './episode-mapping'
import type { Entry } from './check-entries'
import type { ConverterChecks } from './converter-verdict'
import type { FileTracks } from './file-tracks'
import type { Reading } from './preparation'
import type { SourceKind } from './source-kind'

/** A file to open, as the addons list it. */
export type DebridSource = Pick<
  Stream,
  | 'kind'
  | 'hash'
  | 'nzb'
  | 'index'
  | 'filename'
  | 'release'
  | 'exactFilename'
  | 'catalogEpisode'
  | 'episodeCode'
  | 'uncertainFile'
>

/** A file of an entry the service has ready to open. */
export type ReadyFile = {
  /** Its place in the entry. */
  position: number
  /** What `open` asks the service for; none when it has nothing to open. */
  link?: string
  /** The entry has no other video. */
  onlyVideo?: boolean
  episodeIdentity?: EpisodeIdentity
}

export type OpenedFile = {
  /** The link to its bytes; none when it is not one to hand out, such as one
   * that carries the account's key. */
  url: string | null
  position: number
  onlyVideo?: boolean
  episodeIdentity?: EpisodeIdentity
  /** How many bytes it has, as the service says with the link. */
  size?: number
  /** The service's name for the download, as `converted` and `tracks` take
   * it. */
  download?: string
}

/** What the service says of an entry of the account. */
export type EntryState = {
  /** Nothing was done with it yet: whoever just added it made it. */
  isNew: boolean
  /** The file of `source`, when it opens as the entry is now. Throws when the
   * entry will never have it. */
  file: (source: DebridSource) => ReadyFile | undefined
}

/** What the service answered an add with. */
export type AddedEntry = {
  id: string
  /** It said that the account had the entry already. */
  existed?: true
}

/** All the account has, of the kinds asked about. */
export type AccountContents = {
  ids: ReadonlySet<unknown>
  /** The entry of each hash, one that is ready if any is. */
  entries: ReadonlyMap<string, string>
  /** How many requests it took. */
  requests?: number
}

/** A file as the service converts it for a browser. */
export type ConvertedFile = {
  url: string
  duration: number
  video?: string
  audio: {
    track: string
    language: string
    codec?: string
    channels?: number
  }[]
}

/** One account of a service. What a service may lack is optional here: a
 * client declares that it can by having it, and ranking and the website ask
 * for that, never for the service's name. */
export interface DebridClient extends ConverterChecks {
  readonly service: DebridService
  /** An opaque name for the account, which does not give its key away. */
  readonly account: string
  /** The kinds of source it opens. The plan of a key may leave one out
   * (`leavesOut`). */
  readonly kinds: readonly SourceKind[]
  /** It tells which files the service has cached for anyone, many at once. */
  readonly checksCache: boolean
  /** A Chave do Finder: the Casas that share the account open only what the
   * service has ready, and it is never left fetching a file (ADR 0020). */
  readonly cachedOnly?: true
  /** The entry behind each hash that opens at once. A client that asks its
   * service about given files waits for `files`; one that lists the account
   * does not, and may name others too. One that is `alone`, with no other key
   * to play through, may go on without a list it could not get. */
  held(
    signal: AbortSignal,
    files: () => Promise<readonly DebridSource[]>,
    alone: boolean,
  ): Promise<ReadonlyMap<string, string> & { unknown?: ReadonlySet<string> }>
  /** Undefined when it cannot be told in full. */
  contents(
    signal: AbortSignal,
    kinds: ReadonlySet<SourceKind>,
  ): Promise<AccountContents | undefined>
  /** Every torrent of the account, ready or not, for a service whose add does not
   * say that the account had it already (#4669). Undefined when it cannot be told
   * in full. */
  torrents?(signal: AbortSignal): Promise<AccountContents | undefined>
  /** The entry in which the service is downloading the file of `source` now, if
   * the account has one. */
  going?(source: DebridSource, signal: AbortSignal): Promise<string | undefined>
  /** Adds a source and answers its entry. A client that has `fetch` adds only
   * what the service has cached. */
  add(source: DebridSource, signal: AbortSignal): Promise<AddedEntry>
  /** Has the service fetch a source it does not have cached, unless the
   * account has it already, and answers its entry. A Chave do Finder has none
   * of this. */
  fetch?(source: DebridSource, signal: AbortSignal): Promise<string>
  state(id: string, signal: AbortSignal): Promise<EntryState>
  /** The file of `source` in an entry, once it is ready, which the client may
   * have to ask for: only while `mayPrepare` says so. With `atOnce`, the wait
   * ends as soon as the service starts to fetch it. */
  ready(
    id: string,
    source: DebridSource,
    signal: AbortSignal,
    options?: {
      mayPrepare?: () => boolean | Promise<boolean>
      atOnce?: boolean
    },
  ): Promise<ReadyFile>
  open(file: ReadyFile, signal: AbortSignal): Promise<OpenedFile>
  /** Removes an entry; one that is gone already is no error. */
  remove(entry: Entry, signal: AbortSignal): Promise<void>
  /** The file converted for a browser; undefined when the service converts
   * nothing of it. */
  converted?(
    download: string,
    signal: AbortSignal,
  ): Promise<ConvertedFile | undefined>
  /** The Faixas do arquivo as the service lists them. */
  tracks?(
    download: string,
    signal: AbortSignal,
  ): Promise<FileTracks | undefined>
}

/** A reason a client of the Finder reads (`no_source`, `preparing`...). */
export class Failure extends Error {}

export function fail(reason: string): never {
  throw new Failure(reason)
}

export function reason(error: unknown) {
  return error instanceof Failure || error instanceof AddonFailure
    ? error.message
    : 'provider_unavailable'
}

/** How a service fails, about one file or about the account, and the reason
 * the Finder's clients read for it. */
const REASONS = {
  file_refused: 'no_source',
  file_not_found: 'no_source',
  file_not_ready: 'preparing',
  // It took its share of the play's time (`stalled-file.ts`).
  file_stalled: 'no_source',
  // Its download does not move (`preparation.ts`).
  file_stopped: 'no_source',
  account_refused: 'invalid_key',
  account_no_premium: 'provider_denied',
  account_limited: 'provider_unavailable',
  // No free slot, or no more downloads for now: the key works, and still opens
  // what the service has cached.
  account_full: 'provider_unavailable',
  account_down: 'provider_unavailable',
  // An entry the account no longer has: neither the file's failure, which may
  // still open, nor the account's.
  entry_gone: 'provider_unavailable',
} as const
export type DebridFailureKind = keyof typeof REASONS

/** A service that failed. Never made with a message of the service's: only
 * its status and code, which are numbers. */
export class DebridFailure extends Failure {
  /** What was asked and how it ended, in fixed words (`add/rejected`). */
  readonly diagnostic?: string
  readonly upstreamStatus?: number
  readonly upstreamCode?: number
  /** How long the service asks to wait. */
  readonly retryAfterMs?: number
  /** It ends the play and says nothing sure of the account (#3451). */
  readonly inconclusive?: boolean
  /** What the service said of a file it has not ready; none when it said
   * nothing that can be told. */
  readonly reading?: Reading

  constructor(
    readonly kind: DebridFailureKind,
    {
      reason = REASONS[kind],
      diagnostic,
      upstreamStatus,
      upstreamCode,
      retryAfterMs,
      inconclusive,
      reading,
    }: {
      reason?: string
      diagnostic?: string
      upstreamStatus?: number
      upstreamCode?: number
      retryAfterMs?: number
      inconclusive?: boolean
      reading?: Reading
    } = {},
  ) {
    super(reason)
    this.diagnostic = diagnostic
    this.upstreamStatus = upstreamStatus
    this.upstreamCode = upstreamCode
    this.retryAfterMs = retryAfterMs
    this.inconclusive = inconclusive
    this.reading = reading
  }
}

/** How it failed, in fixed words, for the log: the service's own code says more
 * than its status. */
export function debridKind(error: DebridFailure) {
  const how = error.diagnostic?.split('/').at(-1)
  if (how === 'timeout' || how === 'malformed' || how === 'unsafe') return how
  if (how === 'transport') return 'unreachable'
  if (error.upstreamStatus === undefined) return 'failed'
  const code = error.upstreamCode
  return (
    `status ${error.upstreamStatus}` +
    (code === undefined ? '' : ` code ${code}`)
  )
}

/** What a `Retry-After` header asks for: seconds, or a date. */
export function retryAfter({ headers }: Response) {
  const asked = headers.get('retry-after')?.trim()
  if (!asked) return undefined
  const ms = /^\d+$/.test(asked)
    ? Number(asked) * 1000
    : Date.parse(asked) - Date.now()
  return Number.isNaN(ms) ? undefined : Math.max(ms, 0)
}

/** How a request without an answer to read ended. */
function transportCategory(error: unknown, signal: AbortSignal) {
  if (
    signal.aborted ||
    (error instanceof Error && error.name === 'TimeoutError')
  )
    return 'timeout'
  if (error instanceof SyntaxError) return 'malformed'
  if (error instanceof TypeError) return 'transport'
  return 'local'
}

/** How long a request waits before its silence says that the service is down,
 * and not that the rest of the play took all the time. */
export const SILENCE_MS = 5000
/** Whether a request sent at `began` was given up before that. */
export const cutShort = (began: number, signal: AbortSignal) =>
  signal.aborted && Date.now() - began < SILENCE_MS

/** The failure of a request of `operation` that got no answer to read. */
export const unanswered = (
  operation: string,
  error: unknown,
  sent: { signal: AbortSignal; began: number; status?: number },
) =>
  new DebridFailure('account_down', {
    diagnostic: operation + '/' + transportCategory(error, sent.signal),
    upstreamStatus: sent.status,
    inconclusive: cutShort(sent.began, sent.signal),
  })

export const noSource = () => new DebridFailure('file_not_found')

/** The videos among the files of an entry. */
export const videosIn = <File extends { path: string }>(
  files: readonly File[],
) => files.filter((f) => /\.(?:mkv|mp4|webm|m4v|avi|mov)$/i.test(f.path))

type EpisodeIdentity =
  | { kind: 'absent' }
  | { kind: 'conflicting' }
  | { kind: 'identified'; code: string }

export function episodeIdentity(path = ''): EpisodeIdentity {
  const code = parseEpisode(path)
  if (code === null) return { kind: 'conflicting' }
  return code ? { kind: 'identified', code } : { kind: 'absent' }
}

function namedFile(path: string, source: DebridSource) {
  if (source.exactFilename && source.filename)
    return mappedPath(path, source.filename, source.catalogEpisode)
  return (
    path === source.filename || path.split(/[\\/]/).at(-1) === source.filename
  )
}

// A single renamed, unnumbered video can still use the legacy index.
function needsEpisodeMatch(source: DebridSource, videos: { path: string }[]) {
  return (
    source.episodeCode !== undefined ||
    videos.length > 1 ||
    parseEpisode(videos[0]?.path) !== undefined
  )
}

function chooseEpisode<File extends { path: string }>(
  videos: File[],
  source: DebridSource,
  expected: string,
) {
  const named: File[] = []
  const matching: File[] = []
  const alternate = alternateEpisode(expected, source)
  for (const video of videos) {
    if (alternate && !alternate(video.path)) continue
    const entry = episodeEntry(video.path, expected)
    if (entry === 'other') continue
    if (entry === 'match') matching.push(video)
    else if (source.uncertainFile && !source.exactFilename) continue
    if (namedFile(video.path, source)) named.push(video)
  }
  return resolveEpisode(named, matching, source)
}

function resolveEpisode<File>(
  named: File[],
  matching: File[],
  source: DebridSource,
) {
  if (named.length === 1) return named[0]
  if (source.exactFilename || matching.length !== 1) throw noSource()
  return matching[0]
}

/** The file of `source` in an entry: the video with its name, else the one in
 * its place, each file being at its own place in `files`. */
export function chooseFile<File extends { path: string }>(
  files: readonly File[],
  source: DebridSource,
) {
  const videos = videosIn(files)
  const listed = parseEpisode(source.filename)
  if (listed === null) throw noSource()
  const expected = source.episodeCode ?? listed
  if (expected && needsEpisodeMatch(source, videos))
    return chooseEpisode(videos, source, expected)
  const byName = videos.filter((f) => namedFile(f.path, source))
  if (byName.length === 1) return byName[0]
  if (source.exactFilename) throw noSource()
  const file = source.index === undefined ? undefined : files[source.index]
  if (file && videos.includes(file)) return file
  if (source.index === undefined && videos.length === 1) return videos[0]
  throw noSource()
}

/** Whether the service refused the file itself, as restricted. */
export const refusedFile = (error: unknown): error is DebridFailure =>
  error instanceof DebridFailure && error.kind === 'file_refused'

/** A magnet or source the service itself refused to add (`add/rejected`), as
 * unavailable, oversized or invalid (#4049). */
export const rejectedAdd = (error: unknown): error is DebridFailure =>
  error instanceof DebridFailure &&
  error.kind === 'file_not_found' &&
  error.diagnostic === 'add/rejected'

/** Whether the service does not have the file ready. */
export const notReady = (error: unknown) =>
  error instanceof DebridFailure && error.kind === 'file_not_ready'

/** Whether the account no longer has the entry asked about. */
export const entryGone = (error: unknown) =>
  error instanceof DebridFailure && error.kind === 'entry_gone'

/** The name of a download in a request: letters and digits. */
export const downloadId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Z0-9]{8,32}$/i.test(value)

/** How long a request waits after each time the service asks for fewer: it
 * does not refuse the account (#2697). */
const RATE_WAITS_MS = [1000, 2000, 4000]

/** Whether the wait ended before the request was cancelled or ran out. */
function waited(ms: number, signal: AbortSignal) {
  if (signal.aborted) return Promise.resolve(false)
  const { promise, resolve } = Promise.withResolvers<boolean>()
  const cancel = () => resolve(false)
  const timer = setTimeout(() => resolve(true), ms)
  signal.addEventListener('abort', cancel, { once: true })
  return promise.finally(() => {
    clearTimeout(timer)
    signal.removeEventListener('abort', cancel)
  })
}

/** `send`, again after each wait while the service asks for fewer requests. */
export async function patiently<A>(
  signal: AbortSignal,
  send: () => Promise<A>,
) {
  for (let i = 0; ; i++) {
    try {
      return await send()
    } catch (error) {
      const wait = RATE_WAITS_MS[i]
      const limited =
        error instanceof DebridFailure && error.kind === 'account_limited'
      if (!limited || wait === undefined || !(await waited(wait, signal)))
        throw error
    }
  }
}
