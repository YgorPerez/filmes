// Only the public addon sees the catalog id. Only Real-Debrid receives the bearer.
import { languageBase } from '@filmes/finder/source-details'
import { withLiveSeeds } from './live-seeds'
import { timed } from './playback-stages'
import { isDeleted, moment, takeEntry, type Entry } from './check-entries'
import { rankedRecovery } from './ranked-recovery'
import {
  definiteFile,
  preferLastFile,
  playbackFile,
  remainingFiles,
  untried,
} from './playback-file'
import { addons as listed } from './addons/index'
import {
  AddonFailure,
  MOST_STREAMS,
  type Addon,
  type Media,
  type Stream,
} from './addons/stremio'
import {
  discoverUntil,
  goodEnough,
  playsAsItIs,
  rank,
  type Ranking,
} from './sources'
import { sourceNumbers } from './source-numbers'
// Older clients cannot consume a continuation and expect a bounded batch.
const LEGACY_BATCH = 2
const api = 'https://api.real-debrid.com/rest/1.0/'
const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
type FileRow = { id: number; path: string; selected: number }
type Link = Stream
class Failure extends Error {}
export class ProviderFailure extends Failure {
  constructor(
    message: string,
    readonly diagnostic: string,
    readonly upstreamStatus?: number,
    readonly upstreamCode?: number,
  ) {
    super(message)
  }
}

function fail(reason: string): never {
  throw new Failure(reason)
}
function providerCategory(error: unknown, signal: AbortSignal) {
  if (
    signal.aborted ||
    (error instanceof Error && error.name === 'TimeoutError')
  )
    return 'timeout'
  if (error instanceof SyntaxError) return 'malformed'
  if (error instanceof TypeError) return 'transport'
  return 'local'
}
// Real-Debrid documents -1 and 1 through 37. Never propagate its message.
async function rejectionCode(reply: Response) {
  const data: unknown = await reply.json().catch(() => null)
  const code = record(data) ? data.error_code : undefined
  return typeof code === 'number' &&
    Number.isInteger(code) &&
    (code === -1 || (code >= 1 && code <= 37))
    ? code
    : undefined
}

function rejectionReason(
  status: number,
  code: number | undefined,
  candidate: boolean,
) {
  if (status === 401) return 'invalid_key'
  if (status === 403) return 'provider_denied'
  if (candidate && status === 451) return 'no_source'
  if (
    candidate &&
    status !== 429 &&
    code !== undefined &&
    [24, 28, 29, 30, 35].includes(code)
  )
    return 'no_source'
  return 'provider_unavailable'
}

async function providerReply(reply: Response) {
  if (reply.status === 204 || reply.status === 202) return {}
  const data: unknown = await reply.json()
  if (Array.isArray(data)) return { rows: data as unknown[] }
  if (!record(data)) throw new SyntaxError()
  return data
}
export async function call(
  key: string,
  signal: AbortSignal,
  operation: 'account' | 'add' | 'select' | 'info' | 'link' | 'remove',
  path: string,
  fields?: Record<string, string>,
) {
  let status: number | undefined
  try {
    const reply = await fetch(api + path, {
      signal,
      redirect: 'error',
      headers: { Authorization: 'Bearer ' + key },
      method: fields ? 'POST' : operation === 'remove' ? 'DELETE' : 'GET',
      body: fields ? new URLSearchParams(fields) : undefined,
    })
    status = reply.status
    if (!reply.ok) {
      const code = await rejectionCode(reply)
      throw new ProviderFailure(
        rejectionReason(status, code, operation !== 'account'),
        operation + '/rejected',
        status,
        code,
      )
    }
    return { data: await providerReply(reply), status }
  } catch (error) {
    if (error instanceof ProviderFailure) throw error
    const category = providerCategory(error, signal)
    throw new ProviderFailure(reason(error), operation + '/' + category, status)
  }
}
const text = (value: unknown) =>
  typeof value === 'string' && value.length <= 40 ? value : undefined

/** The audio tracks Real-Debrid read in a file, by the name its converter
 * takes for each (`ger1`), in the file's order. */
export function convertedTracks(audio: unknown) {
  if (!record(audio)) return []
  return Object.entries(audio).flatMap(([track, about]) =>
    record(about) && /^[a-z]{3}\d{1,2}$/.test(track)
      ? [
          {
            track,
            language: text(about.lang_iso) ?? 'und',
            codec: text(about.codec),
            channels:
              typeof about.channels === 'number' ? about.channels : undefined,
          },
        ]
      : [],
  )
}

/** Real-Debrid's converted version of a download (#2879): H.264 and AAC in
 * pieces of MP4, with the audio track the page names, and with CORS, which
 * its plain links lack. Undefined when it converts nothing of the file. */
export async function convertedFile(
  key: string,
  download: string,
  signal: AbortSignal,
) {
  const { data } = await call(
    key,
    signal,
    'link',
    'streaming/mediaInfos/' + download,
  )
  const { modelUrl, duration, details } = data
  if (
    typeof modelUrl !== 'string' ||
    !/^https:\/\/[\w.-]+\.real-debrid\.com\/[^?#]*\{audio\}[^?#]*\{format\}$/.test(
      modelUrl,
    ) ||
    modelUrl.includes(key) ||
    typeof duration !== 'number' ||
    !(duration > 0) ||
    !record(details)
  )
    return undefined
  const audio = convertedTracks(details.audio)
  const video = record(details.video)
    ? Object.values(details.video).find(record)
    : undefined
  if (!audio.length) return undefined
  return { url: modelUrl, duration, video: text(video?.codec), audio }
}

export async function validateAccount(key: string) {
  try {
    const { data: account } = await call(
      key,
      AbortSignal.timeout(5000),
      'account',
      'user',
    )
    return account.type === 'premium' ? 'valid' : 'not_premium'
  } catch (error) {
    return reason(error)
  }
}
export function reason(error: unknown) {
  return error instanceof Failure || error instanceof AddonFailure
    ? error.message
    : 'provider_unavailable'
}
function chooseFile(
  files: FileRow[],
  source: Pick<Link, 'filename' | 'index'>,
) {
  const videos = files.filter((f) =>
    /\.(?:mkv|mp4|webm|m4v|avi|mov)$/i.test(f.path),
  )
  const byName = videos.filter(
    (f) => f.path.split('/').at(-1) === source.filename,
  )
  if (byName.length === 1) return byName[0]
  const file = source.index === undefined ? undefined : files[source.index]
  if (file && videos.includes(file)) return file
  if (source.index === undefined && videos.length === 1) return videos[0]
  return fail('no_source')
}
const jobs = new Map<string, { expires: number; id: Promise<string> }>()
/** How long an add waits after each 429: Real-Debrid asks for fewer requests,
 * it does not refuse the account (#2697). */
const RATE_WAITS_MS = [1000, 2000, 4000]
const REFUSAL_MS = 6 * 3600000
/** The torrents Real-Debrid refused to add as restricted, by account and hash:
 * asking again gets the same answer and spends the rate limit (#2697). */
const refusals = new Map<string, { expires: number; error: ProviderFailure }>()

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

/** `send`, again after each wait while Real-Debrid asks for fewer requests. */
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
        error instanceof ProviderFailure && error.upstreamStatus === 429
      if (!limited || wait === undefined || !(await waited(wait, signal)))
        throw error
    }
  }
}

function rememberRefusal(ref: string, error: unknown) {
  if (
    !(error instanceof ProviderFailure) ||
    error.message !== 'no_source' ||
    !restrictedFile(error)
  )
    return
  const now = Date.now()
  for (const [id, r] of refusals) if (r.expires <= now) refusals.delete(id)
  if (refusals.size < 4096)
    refusals.set(ref, { expires: now + REFUSAL_MS, error })
}

/** Adds a torrent and answers its id. A request in flight ends by `sending`,
 * the waits between them by `signal`. */
async function addMagnet(
  key: string,
  signal: AbortSignal,
  hash: string,
  sending = () => signal,
) {
  const { data: result, status } = await patiently(signal, () =>
    call(key, sending(), 'add', 'torrents/addMagnet', {
      magnet: 'magnet:?xt=urn:btih:' + hash,
    }),
  )
  if (typeof result.id !== 'string' || !/^\w+$/.test(result.id))
    throw new ProviderFailure('provider_unavailable', 'add/malformed', status)
  return result.id
}

/** What `make` got from Real-Debrid, for a play. When it is an entry a check
 * was deleting (#3316), it is made again once that one is gone. */
async function forPlay<A>(
  kind: Entry['kind'],
  make: () => Promise<A>,
  idOf: (made: A) => string | undefined,
) {
  const taken = async () => {
    const sent = moment()
    const made = await make()
    const id = idOf(made)
    return id === undefined || (await takeEntry({ kind, id }, sent))
      ? { made }
      : undefined
  }
  const { made } =
    (await taken()) ?? (await taken()) ?? fail('provider_unavailable')
  return made
}

/** Adds a torrent for a play. */
export const add = (key: string, signal: AbortSignal, hash: string) =>
  forPlay(
    'torrents',
    () => addMagnet(key, signal, hash),
    (id) => id,
  )

async function accountTorrent(key: string, hash: string) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(key),
  )
  return Buffer.from(digest).toString('hex') + ':' + hash
}
function throwRefused(torrent: string) {
  const refusal = refusals.get(torrent)
  if (refusal && refusal.expires > Date.now()) throw refusal.error
}

/** Adds a torrent only to look at a file of it (#3316). Once sent, the request
 * is not cancelled: Real-Debrid could add an entry nobody has the id of. */
export async function addToCheck(
  key: string,
  hash: string,
  signal: AbortSignal,
) {
  const torrent = await accountTorrent(key, hash)
  throwRefused(torrent)
  signal.throwIfAborted()
  try {
    return await addMagnet(key, signal, hash, () => AbortSignal.timeout(10_000))
  } catch (error) {
    rememberRefusal(torrent, error)
    throw error
  }
}
async function job(key: string, source: Link, signal: AbortSignal) {
  const torrent = await accountTorrent(key, source.hash)
  const ref = torrent + ':' + String(source.index)
  const now = Date.now()
  throwRefused(torrent)
  for (const [id, j] of jobs) if (j.expires <= now) jobs.delete(id)
  const active = jobs.get(ref)
  if (active) return active.id
  if (jobs.size >= 1024) fail('provider_unavailable')
  const id = add(key, signal, source.hash)
  jobs.set(ref, { id, expires: now + 3600000 })
  try {
    return await id
  } catch (error) {
    jobs.delete(ref)
    rememberRefusal(torrent, error)
    throw error
  }
}
function fileRow(v: unknown): v is FileRow {
  return (
    record(v) &&
    typeof v.id === 'number' &&
    Number.isSafeInteger(v.id) &&
    typeof v.path === 'string' &&
    typeof v.selected === 'number'
  )
}
/** Real-Debrid's name for a download: letters and digits. */
export const downloadId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Z0-9]{8,32}$/i.test(value)

/** A file of a torrent Real-Debrid has ready. */
export type ReadyFile = { files: FileRow[]; links: unknown[]; file: FileRow }

function restrictedLink({ files, links, file }: ReadyFile) {
  const index = files.filter((f) => f.selected === 1).indexOf(file)
  const link: unknown = links[index]
  if (
    typeof link !== 'string' ||
    !/^https:\/\/real-debrid\.com\/d\/[a-z0-9_-]+$/i.test(link)
  )
    fail('no_source')
  return link
}

/** The link to the bytes of a file, which Real-Debrid also lists among the
 * account's downloads. */
export async function unrestrict(
  key: string,
  signal: AbortSignal,
  ready: ReadyFile,
  link = restrictedLink(ready),
) {
  const { data: result } = await call(key, signal, 'link', 'unrestrict/link', {
    link,
    remote: '0',
  })
  const { id: download } = result
  return {
    url: result.download,
    /** Its place in the torrent. */
    position: ready.files.indexOf(ready.file),
    /** The download as `convertedFile` asks for it (#2879). */
    download: downloadId(download) ? download : undefined,
  }
}

async function unrestricted(
  key: string,
  signal: AbortSignal,
  ready: ReadyFile,
  attempted: Set<string>,
) {
  const link = restrictedLink(ready)
  const linkId = playbackFile({ url: link })
  if (attempted.has(linkId)) fail('no_source')
  attempted.add(linkId)
  const opened = await forPlay(
    'downloads',
    () => unrestrict(key, signal, ready, link),
    ({ download }) => download,
  )
  return { ...opened, linkId }
}
function availableFiles(data: Record<string, unknown>) {
  if (!Array.isArray(data.files) || !data.files.length) return
  if (!data.files.every(fileRow)) fail('no_source')
  return data.files
}
async function readLink(
  source: Link,
  key: string,
  signal: AbortSignal,
  attempted: Set<string>,
) {
  return torrentLink(
    await job(key, source, signal),
    source,
    key,
    signal,
    attempted,
  )
}
/** The link of a file in a torrent the account has, by the torrent's id. */
export async function torrentLink(
  id: string,
  source: Pick<Link, 'filename' | 'index'>,
  key: string,
  signal: AbortSignal,
  attempted = new Set<string>(),
) {
  return unrestricted(
    key,
    signal,
    await readyFile(id, source, key, signal),
    attempted,
  )
}

/** The file of `source` in a torrent of the account, selected if nothing in
 * the torrent is, and only while `maySelect` says so. */
export async function readyFile(
  id: string,
  source: Pick<Link, 'filename' | 'index'>,
  key: string,
  signal: AbortSignal,
  maySelect = () => true,
): Promise<ReadyFile> {
  for (let step = 0; step < 5; step++) {
    if (step > 0) await new Promise((resolve) => setTimeout(resolve, 500))
    const { data } = await call(key, signal, 'info', 'torrents/info/' + id)
    if (
      ['error', 'virus', 'dead', 'magnet_error'].includes(String(data.status))
    )
      fail('no_source')
    const files = availableFiles(data)
    if (!files) continue
    const file = chooseFile(files, source)
    if (data.status === 'waiting_files_selection') {
      if (!maySelect()) fail('no_source')
      await call(key, signal, 'select', 'torrents/selectFiles/' + id, {
        files: String(file.id),
      })
      continue
    }
    if (data.status !== 'downloaded' || !Array.isArray(data.links)) continue
    return { files, links: data.links as unknown[], file }
  }
  return fail('preparing')
}
/** The hashes of the torrents the account already downloaded: Real-Debrid
 * answers them at once, and a play opens its file from them (#3390), so all
 * of them count: 5000 is the most it lists. Nothing is known when the list
 * does not come. */
async function held(key: string, signal: AbortSignal) {
  try {
    const reply = await fetch(api + 'torrents?limit=5000', {
      signal,
      redirect: 'error',
      headers: { Authorization: 'Bearer ' + key },
    })
    if ([401, 403, 429, 451].includes(reply.status) || reply.status >= 500)
      throw new ProviderFailure(
        rejectionReason(reply.status, undefined, false),
        'account/rejected',
        reply.status,
      )
    const rows: unknown = reply.ok ? await reply.json() : []
    return downloadedTorrents(rows)
  } catch (error) {
    if (error instanceof ProviderFailure) throw error
    return new Map<string, string>()
  }
}
function downloadedTorrents(rows: unknown) {
  const downloaded = new Map<string, string>()
  if (Array.isArray(rows))
    for (const row of rows) {
      if (
        record(row) &&
        row.status === 'downloaded' &&
        typeof row.hash === 'string'
      )
        downloaded.set(
          row.hash.toLowerCase(),
          typeof row.id === 'string' && /^\w+$/.test(row.id) ? row.id : '',
        )
    }
  return downloaded
}

export type SourceOptions = Omit<Ranking, 'debrid' | 'cached'> & {
  signal?: AbortSignal
  failures?: Map<string, string>
  refresh?: boolean
  preparingOnly?: boolean
  step?: boolean
  links?: string[]
  blocked?: ReadonlySet<string>
  manual?: boolean
  requestedAudio?: string
  expectedFile?: string
  preferredFile?: string
  failedFiles?: ReadonlySet<string>
  resolution?: unknown
  /** The play this request is part of, from a client that asks for the late
   * files afterwards: it may be answered before every addon (#3239), and its
   * files keep their numbers. Any other client waits for all, as it always
   * did. */
  play?: string
}
export function compatibleTorrent(
  source: Stream & { next: number },
  media: Media,
  {
    resolution,
    failedFiles,
    manual,
    requestedAudio,
    expectedFile,
  }: SourceOptions,
) {
  // A file named by its id is that file wherever this request ranks it: what
  // the device saw since the list it chose from moves the positions (#2696).
  const chosen = expectedFile
    ? playbackFile(source) === expectedFile &&
      !failedFiles?.has(playbackFile(source))
    : (!manual || source.next === media.from + 1) &&
      untried(source.next, media.from, failedFiles, playbackFile(source))
  return (
    chosen &&
    (!requestedAudio ||
      source.audio.some(
        (tag) => languageBase(tag) === languageBase(requestedAudio),
      )) &&
    (!resolution || source.resolution === resolution) &&
    (!media.quality || media.quality === source.resolution)
  )
}

/** Whether the request begins a play, whose files have no numbers yet. */
const begins = (media: Media, options: SourceOptions) =>
  media.from === 0 &&
  !options.manual &&
  !options.refresh &&
  !options.failedFiles?.size

/** Whether the first good file may end the wait: not for a list, `whole`, nor
 * for a client that would never ask for the rest (#3239). */
const mayStartEarly = ({ play, refresh }: SourceOptions, whole: boolean) =>
  play !== undefined && !refresh && !whole

/** The numbered list, `more` of it to come while addons still answer. With
 * `whole`, or for a client that does not go on file by file, every addon is
 * waited for. */
async function numberedList(
  media: Media,
  options: Omit<Ranking, 'cached'> & SourceOptions,
  from: readonly Addon[],
  signal: AbortSignal,
  whole: boolean,
) {
  const numbers = sourceNumbers(options.play, !whole && begins(media, options))
  const { blocked, preferredFile, expectedFile, manual } = options
  const limit = Number(options.resolution ?? media.quality ?? Infinity)
  function enough(streams: Stream[]) {
    const files = numbers
      .number(rank(numbers.files(streams), options))
      .filter((c) => !blocked?.has(playbackFile(c)))
    // Her last file is worth the wait: the play goes back to it (#2705).
    if (
      !manual &&
      preferredFile &&
      !files.some((c) => playbackFile(c) === preferredFile)
    )
      return false
    return files.some(
      (c) =>
        compatibleTorrent(c, media, options) &&
        (expectedFile !== undefined ||
          (manual ? numbers.sent(c.hash) : goodEnough(c, options, limit))),
    )
  }
  const found = await discoverUntil(
    media,
    signal,
    from,
    options.refresh,
    mayStartEarly(options, whole) ? enough : undefined,
  )
  return {
    streams: numbers.files(found.streams),
    waiting: found.waiting,
    choices: (ranked: ReturnType<typeof rank>) => numbers.number(ranked),
    /** Keeps the numbers of the files sent, while something may still move
     * them. */
    keep: numbers.keep,
  }
}

/** The files an unfinished list may still bring: the client goes on asking
 * for as long as some remain. */
const toCome = (waiting: number) => waiting * MOST_STREAMS

/** The torrents of a Casa without Real-Debrid, best first, for a device that
 * plays torrents or to hand off to one. `whole` waits for every addon. */
export async function torrentSources(
  media: Media,
  options: SourceOptions,
  from: readonly Addon[] = listed,
  whole = false,
) {
  try {
    const ranking = { ...options, debrid: false }
    const signal = AbortSignal.timeout(15000)
    const list = await numberedList(media, ranking, from, signal, whole)
    const streams = await withLiveSeeds(list.streams)
    const choices = list.choices(rank(streams, ranking))
    list.keep(choices, list.waiting > 0)
    return {
      choices,
      more: list.waiting > 0 || undefined,
      toCome: toCome(list.waiting) || undefined,
    }
  } catch (error) {
    return { error: reason(error) }
  }
}
/** No candidate opened: how many were tried. */
class Tried extends Failure {
  constructor(
    readonly tried: number,
    restricted: boolean,
  ) {
    super(restricted ? 'file_restricted' : 'no_source')
  }
}
function restrictedFile(error: ProviderFailure) {
  return (
    error.upstreamStatus === 451 ||
    error.upstreamCode === 35 ||
    error.upstreamCode === 28
  )
}

function rejectedFile(error: unknown): error is ProviderFailure {
  if (
    !(error instanceof ProviderFailure) ||
    (error.upstreamCode === undefined && error.upstreamStatus !== 451)
  )
    return false
  console.warn(
    'Finder resolver no_source',
    error.diagnostic,
    error.upstreamStatus,
    error.upstreamCode,
  )
  return true
}

function candidateFailure(
  error: unknown,
  selected: Stream,
  rejected: Set<string>,
  previous: string,
) {
  const why = reason(error)
  if (why === 'preparing') return why
  if (why !== 'no_source') throw error
  if (rejectedFile(error)) {
    rejected.add(playbackFile(selected))
    if (previous !== 'preparing' && restrictedFile(error))
      return 'file_restricted'
  }
  return previous
}

type Candidate = ReturnType<typeof rank>[number] & { next: number }

/** The account listing is just a hint. Inspect existing downloads without
 * touching their selection. Only the chosen file can request a new link. */
export async function inspectHeld(
  source: Stream,
  id: string | undefined,
  key: string,
  signal: AbortSignal,
): Promise<Partial<ReadyFile>> {
  // The listing may still show what a check has deleted since (#3316).
  if (!id || isDeleted({ kind: 'torrents', id })) return {}
  const { data } = await call(key, signal, 'info', 'torrents/info/' + id).catch(
    (error: unknown) => {
      if (isDeleted({ kind: 'torrents', id })) return { data: {} as const }
      throw error
    },
  )
  return heldFile(source, data)
}

function heldFile(
  source: Stream,
  data: Record<string, unknown>,
): Partial<ReadyFile> {
  if (['error', 'virus', 'dead', 'magnet_error'].includes(String(data.status)))
    fail('no_source')
  if (typeof data.hash === 'string' && data.hash.toLowerCase() !== source.hash)
    fail('no_source')
  const files = availableFiles(data)
  if (!files || data.status !== 'downloaded' || !Array.isArray(data.links))
    return {}
  const file = chooseFile(files, source)
  if (file.selected !== 1) return {}
  return { files, file, links: data.links as unknown[] }
}

function advanceFile(
  selected: Candidate,
  reason: string,
  attempted: Set<string>,
  remaining: number,
) {
  return {
    advance: {
      fileId: playbackFile(selected),
      next: selected.next,
      reason,
      links: [...attempted],
      remaining,
    },
  }
}

/** The file of an entry the account has, for a play to open, unless a check
 * deleted the entry meanwhile (#3316). */
async function heldForPlay(
  { files, links, file }: Partial<ReadyFile>,
  id = '',
) {
  if (!files || !links || !file) return undefined
  return (await takeEntry({ kind: 'torrents', id }))
    ? { files, links, file }
    : undefined
}

/** Opens a file from the entry the account has, and adds its torrent only
 * without one that opens (#3390): the entry may lack the file, be gone since
 * the list was read, or have links that no longer work. */
async function openFile(
  selected: Candidate,
  id: string | undefined,
  key: string,
  signal: AbortSignal,
  attempted: Set<string>,
) {
  const held = await inspectHeld(selected, id, key, signal)
    .then((ready) => heldForPlay(ready, id))
    .catch(() => signal.throwIfAborted())
  if (held)
    try {
      return await unrestricted(key, signal, held, attempted)
    } catch (error) {
      const refused = error instanceof ProviderFailure && restrictedFile(error)
      if (reason(error) !== 'no_source' || refused) throw error
    }
  return readLink(selected, key, signal, attempted)
}

async function recoveryOpening(
  candidates: Candidate[],
  key: string,
  signal: AbortSignal,
  options: SourceOptions,
  cached: Map<string, string>,
  all: Candidate[],
) {
  const rejected = new Set<string>()
  const attempted = new Set(options.links)
  const failures = options.failures ?? new Map<string, string>()
  const { candidate, result } = await rankedRecovery(
    candidates,
    signal,
    async (source, work) => {
      try {
        return await inspectHeld(source, cached.get(source.hash), key, work)
      } catch (error) {
        work.throwIfAborted()
        const reason = candidateFailure(error, source, rejected, 'no_source')
        failures.set(playbackFile(source), reason)
        rejected.add(playbackFile(source))
        return null
      }
    },
    'metadata',
  )
  const selected = candidate ?? candidates[0]!
  if (result) {
    try {
      signal.throwIfAborted()
      const held = await heldForPlay(result, cached.get(selected.hash))
      const opened = held
        ? await unrestricted(key, signal, held, attempted)
        : await readLink(selected, key, signal, attempted)
      return { ...opened, selected, skipped: rejected.size, rejected }
    } catch (error) {
      const reason = candidateFailure(error, selected, rejected, 'no_source')
      failures.set(playbackFile(selected), reason)
      rejected.add(playbackFile(selected))
    }
  }
  return advanceRecovery(candidates, selected, failures, attempted, all)
}

function advanceRecovery(
  candidates: Candidate[],
  selected: Candidate,
  failures: Map<string, string>,
  attempted: Set<string>,
  all: Candidate[],
) {
  // Hosts take their terminal diagnosis from advance. Keep the reason
  // attached to the file that received it, regardless of response order.
  const primary =
    candidates.find((c) => failures.get(playbackFile(c)) === 'preparing') ??
    candidates.find(
      (c) => failures.get(playbackFile(c)) === 'file_restricted',
    ) ??
    selected
  const fileId = playbackFile(primary)
  const failure = failures.get(fileId) ?? 'no_source'
  failures.delete(fileId)
  return advanceFile(
    primary,
    failure,
    attempted,
    remainingFiles(all) - failures.size,
  )
}

/** What follows a file Real-Debrid did not open: the device's own peers
 * while Real-Debrid still fetches it (#2578; a file it refused stays out),
 * the next file in a stepped play, or the next candidate. */
function afterFailure(
  error: unknown,
  failure: string,
  selected: Candidate,
  options: SourceOptions,
) {
  if (reason(error) === 'preparing' && options.independent?.(selected))
    return 'independent'
  if (options.manual && failure === 'file_restricted')
    options.failures?.set(playbackFile(selected), failure)
  return options.step ? 'advance' : undefined
}

/** The first of `candidates` whose file Real-Debrid opens (#2092): a dead
 * torrent or one without the file gives way to the next, a file still being
 * prepared too; an outage or a refused key ends the attempt at once. Out of
 * candidates, the failure is the first preparing, else `no_source` with how
 * many were tried. */
async function firstOpening(
  candidates: Candidate[],
  key: string,
  signal: AbortSignal,
  options: SourceOptions,
  cached: Map<string, string>,
) {
  const attempted = new Set<string>(options.links)
  const rejected = new Set<string>()
  let failure = 'no_source'
  for (const [skipped, selected] of candidates.entries()) {
    // The device's own peers rank ahead of the debrid for it (#2578).
    if (selected.route === 'torrent')
      return { independent: selected, skipped, rejected }
    try {
      const id = cached.get(selected.hash)
      const opened = await openFile(selected, id, key, signal, attempted)
      return { ...opened, selected, skipped, rejected }
    } catch (error) {
      failure = candidateFailure(error, selected, rejected, failure)
      const after = afterFailure(error, failure, selected, options)
      if (after === 'independent')
        return { independent: selected, skipped, rejected }
      if (after === 'advance')
        return advanceFile(
          selected,
          failure,
          attempted,
          remainingFiles(candidates),
        )
    }
  }
  if (failure === 'preparing') fail('preparing')
  throw new Tried(candidates.length, failure === 'file_restricted')
}
async function rankedCandidates(
  media: Media,
  key: string,
  options: SourceOptions,
  from: readonly Addon[],
  whole = false,
) {
  const deadline = AbortSignal.timeout(15000)
  const signal = options.signal
    ? AbortSignal.any([deadline, options.signal])
    : deadline
  const [list, cached] = await Promise.all([
    // The public listing can have other waiters. Only cancel this play’s private work.
    numberedList(media, { ...options, debrid: true }, from, deadline, whole),
    timed('debrid-list', () => held(key, signal)),
  ])
  const ranking = { ...options, debrid: true, cached: new Set(cached.keys()) }
  function arrange(streams: Stream[]) {
    const files = list.choices(rank(streams, ranking))
    const allowed = files.filter((c) => !options.blocked?.has(playbackFile(c)))
    const compatible = allowed.filter((s) =>
      compatibleTorrent(s, media, options),
    )
    preferLastFile(compatible, options)
    const { waiting } = list
    return { files, allowed, compatible, signal, cached, waiting }
  }
  // Seeds only matter for what the device plays as a torrent, and never for
  // what Real-Debrid already holds (#2814).
  const counting = withLiveSeeds(
    list.streams,
    (s) => !cached.has(s.hash) && options.independent?.(s) === true,
  )
  if (mayStartEarly(options, whole)) {
    const now = arrange(list.streams)
    if (leadsAnyway(now.compatible, cached, options)) {
      list.keep(now.files, true)
      return now
    }
  }
  const counted = arrange(await counting)
  list.keep(counted.files, list.waiting > 0)
  return counted
}

/** Whether the first file is the one to open whatever the counts say (#3239):
 * the only one, her last, or one Real-Debrid holds, which ranks ahead of a
 * torrent with as many seeds as it may have. */
function leadsAnyway(
  [first, second]: Candidate[],
  cached: Map<string, string>,
  { preferredFile }: SourceOptions,
) {
  if (!first) return false
  return (
    !second ||
    playbackFile(first) === preferredFile ||
    (first.route !== 'torrent' && cached.has(first.hash))
  )
}

/** The files a play that opens one at a time would try, in its order, from
 * every addon: it is no play itself, and takes no part in one's numbers. */
export const playCandidates = async (
  media: Media,
  key: string,
  options: SourceOptions,
  from: readonly Addon[] = listed,
) => {
  const whole = { ...options, play: undefined }
  return (await rankedCandidates(media, key, whole, from)).compatible
}

export async function refreshAddon(
  media: Media,
  key: string,
  options: SourceOptions,
  from: readonly Addon[] = listed,
) {
  try {
    const { allowed } = await rankedCandidates(media, key, options, from, true)
    return { choices: allowed }
  } catch (error) {
    return { error: reason(error) }
  }
}

/** Real-Debrid opens what ranks ahead of the first file the device's own
 * peers play better (#2578); that file goes to the device. */
function openRanked(
  media: Media,
  key: string,
  options: SourceOptions,
  signal: AbortSignal,
  {
    compatible,
    cached,
  }: { compatible: Candidate[]; cached: Map<string, string> },
) {
  const lead = compatible.findIndex((c) => c.route === 'torrent')
  const viaDebrid = lead < 0 ? compatible : compatible.slice(0, lead)
  if (!viaDebrid.length)
    return {
      independent: compatible[0]!,
      skipped: 0,
      rejected: new Set<string>(),
    }
  const recovery = heldRecovery(options, viaDebrid, cached)
  return timed<
    Awaited<ReturnType<typeof recoveryOpening | typeof firstOpening>>
  >(
    'debrid-open',
    () =>
      recovery
        ? recoveryOpening(viaDebrid, key, signal, options, cached, compatible)
        : firstOpening(
            firstBatch(media, options, compatible),
            key,
            signal,
            options,
            cached,
          ),
    (opened) => 'url' in opened,
  )
}

/** A stepped play after a failure, with a file Real-Debrid holds among the
 * candidates: their downloads are inspected side by side. */
const heldRecovery = (
  options: SourceOptions,
  candidates: Candidate[],
  cached: Map<string, string>,
) =>
  Boolean(
    options.step &&
    !options.preparingOnly &&
    options.failedFiles?.size &&
    candidates.some((c) => cached.get(c.hash)),
  )

/** A stepped play tries every candidate; an older client, a few. */
const firstBatch = (
  media: Media,
  options: SourceOptions,
  compatible: Candidate[],
) =>
  options.step
    ? compatible
    : compatible.slice(0, media.from > 0 ? 1 : LEGACY_BATCH)

const advancing = <A extends { remaining: number }>(
  advance: A,
  waiting: number,
) => ({ ...advance, remaining: advance.remaining + toCome(waiting) })

/** What the answer says of the files besides the one it opens. */
function whatIsLeft(
  rejected: Set<string>,
  options: SourceOptions,
  compatible: Candidate[],
  allowed: Candidate[],
  waiting: number,
) {
  return {
    remaining:
      options.step || waiting > 0
        ? remainingFiles(options.step ? compatible : allowed, toCome(waiting)) -
          rejected.size
        : undefined,
    choices: rejected.size
      ? allowed.filter((c) => !rejected.has(playbackFile(c)))
      : allowed,
    rejectedFiles: rejected.size ? [...rejected] : undefined,
  }
}

export async function resolveAddon(
  media: Media,
  key: string,
  options: SourceOptions,
  authorize: () => Promise<Response | null>,
  from: readonly Addon[] = listed,
) {
  try {
    const { allowed, compatible, signal, cached, waiting } =
      await rankedCandidates(media, key, options, from)
    if (!compatible.length) return fail('no_source')
    const denied = await authorize()
    if (denied) return denied
    signal.throwIfAborted()
    const opened = await openRanked(media, key, options, signal, {
      compatible,
      cached,
    })
    if ('advance' in opened)
      return { advance: advancing(opened.advance, waiting), choices: allowed }
    const { remaining, choices, rejectedFiles } = whatIsLeft(
      opened.rejected,
      options,
      compatible,
      allowed,
      waiting,
    )
    const more = waiting > 0 || undefined
    if ('independent' in opened && opened.independent) {
      const { independent, skipped } = opened
      const next = independent.next
      return {
        independent,
        next,
        skipped,
        remaining,
        choices,
        rejectedFiles,
        more,
      }
    }
    const { selected, url, skipped } = opened
    const tracksId = definiteFile(selected, opened.position)
    // What is known is of that file, and not of another one opened for it.
    const alone = tracksId !== undefined && selected.selfSufficient === true
    return {
      url,
      /** It plays by itself for whoever asks: no converter, no Motor (#3315). */
      selfSufficient: alone || undefined,
      /** The torrent file behind the link, which names it for the
       * Impressão do áudio (#1947): the link itself changes. */
      file: { infoHash: selected.hash, fileIdx: selected.index ?? 0 },
      /** The id its Faixas do arquivo are kept by (#3314), when it has one. */
      tracksId,
      linkId: options.step ? opened.linkId : undefined,
      download: opened.download,
      fileId: options.failedFiles && playbackFile(selected),
      next: selected.next,
      /** Sources before it that did not open (#2092). */
      skipped,
      resolution: selected.resolution,
      audio: selected.audio,
      /** A browser opens it as it is; otherwise it goes through the remux. */
      native: alone || playsAsItIs(selected, options.capabilities),
      remaining,
      choices,
      rejectedFiles,
      /** Addons still answer: the list grows (#3239). */
      more,
    }
  } catch (error) {
    return { error: reason(error), ...resolutionDiagnostic(error) }
  }
}
function resolutionDiagnostic(error: unknown) {
  const provider = error instanceof ProviderFailure ? error : undefined
  return {
    diagnostic: provider?.diagnostic,
    upstreamCode: provider?.upstreamCode,
    upstreamStatus: provider?.upstreamStatus,
    tried: error instanceof Tried ? error.tried : undefined,
  }
}
