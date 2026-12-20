// Only the public addon sees the catalog id. Only Real-Debrid receives the bearer.
import { playbackFile, untried } from './playback-file'
import { addons as listed } from './addons/index'
import {
  AddonFailure,
  type Addon,
  type Media,
  type Stream,
} from './addons/stremio'
import { AUTOMATIC_SOURCES } from '@filmes/finder/playback-recovery'
import { browserPlays, discover, rank, type Ranking } from './sources'
const api = 'https://api.real-debrid.com/rest/1.0/'
const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
type FileRow = { id: number; path: string; selected: number }
type Link = Stream
class Failure extends Error {}
class ProviderFailure extends Failure {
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
  if (!record(data)) throw new SyntaxError()
  return data
}
async function call(
  key: string,
  signal: AbortSignal,
  operation: 'account' | 'add' | 'select' | 'info' | 'link',
  path: string,
  fields?: Record<string, string>,
) {
  let status: number | undefined
  try {
    const reply = await fetch(api + path, {
      signal,
      redirect: 'error',
      headers: { Authorization: 'Bearer ' + key },
      method: fields ? 'POST' : 'GET',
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
function reason(error: unknown) {
  return error instanceof Failure || error instanceof AddonFailure
    ? error.message
    : 'provider_unavailable'
}
function chooseFile(files: FileRow[], source: Link) {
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
async function add(key: string, signal: AbortSignal, hash: string) {
  const { data: result, status } = await call(
    key,
    signal,
    'add',
    'torrents/addMagnet',
    {
      magnet: 'magnet:?xt=urn:btih:' + hash,
    },
  )
  if (typeof result.id !== 'string' || !/^\w+$/.test(result.id))
    throw new ProviderFailure('provider_unavailable', 'add/malformed', status)
  return result.id
}
async function job(key: string, source: Link, signal: AbortSignal) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(key),
  )
  const ref =
    Buffer.from(digest).toString('hex') +
    ':' +
    source.hash +
    ':' +
    String(source.index)
  const now = Date.now()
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
async function unrestricted(
  key: string,
  signal: AbortSignal,
  files: FileRow[],
  links: unknown[],
  file: FileRow,
  attempted: Set<string>,
) {
  const index = files.filter((f) => f.selected === 1).indexOf(file)
  const link: unknown = links[index]
  if (
    typeof link !== 'string' ||
    !/^https:\/\/real-debrid\.com\/d\/[a-z0-9_-]+$/i.test(link)
  )
    fail('no_source')
  if (attempted.has(link)) fail('no_source')
  attempted.add(link)
  const { data: result } = await call(key, signal, 'link', 'unrestrict/link', {
    link,
    remote: '0',
  })
  return result.download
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
  const id = await job(key, source, signal)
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
      await call(key, signal, 'select', 'torrents/selectFiles/' + id, {
        files: String(file.id),
      })
      continue
    }
    if (data.status !== 'downloaded' || !Array.isArray(data.links)) continue
    return unrestricted(key, signal, files, data.links, file, attempted)
  }
  return fail('preparing')
}
/** The hashes of the torrents the account already downloaded: Real-Debrid
 * answers them at once. Nothing is known when the list does not come. */
async function held(key: string, signal: AbortSignal) {
  try {
    const reply = await fetch(api + 'torrents?limit=100', {
      signal,
      redirect: 'error',
      headers: { Authorization: 'Bearer ' + key },
    })
    const rows: unknown = reply.ok ? await reply.json() : []
    if (!Array.isArray(rows)) return new Set<string>()
    return new Set(
      rows.flatMap((row) =>
        record(row) &&
        row.status === 'downloaded' &&
        typeof row.hash === 'string'
          ? [row.hash.toLowerCase()]
          : [],
      ),
    )
  } catch {
    return new Set<string>()
  }
}
export type SourceOptions = Omit<Ranking, 'debrid' | 'cached'> & {
  manual?: boolean
  failedFiles?: ReadonlySet<string>
  resolution?: unknown
}
export function compatibleTorrent(
  source: Stream & { next: number },
  media: Media,
  { resolution, failedFiles, manual }: SourceOptions,
) {
  return (
    (!manual || source.next === media.from + 1) &&
    (!resolution || source.resolution === resolution) &&
    (!media.quality || media.quality === source.resolution) &&
    untried(source.next, media.from, failedFiles, playbackFile(source))
  )
}

const numbered = (streams: Stream[]) =>
  streams.map((s, i) => ({ ...s, next: i + 1 }))
/** The torrents of a Casa without Real-Debrid, best first, for a device that
 * plays torrents or to hand off to one. */
export async function torrentSources(
  media: Media,
  options: SourceOptions,
  from: readonly Addon[] = listed,
) {
  try {
    const streams = await discover(media, AbortSignal.timeout(15000), from)
    return { choices: numbered(rank(streams, { ...options, debrid: false })) }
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
  if (!(error instanceof ProviderFailure) || error.upstreamCode === undefined)
    return false
  console.warn(
    'Finder resolver no_source',
    error.diagnostic,
    error.upstreamStatus,
    error.upstreamCode,
  )
  return true
}

/** The first of `candidates` whose file Real-Debrid opens (#2092): a dead
 * torrent or one without the file gives way to the next, a file still being
 * prepared too; an outage or a refused key ends the attempt at once. Out of
 * candidates, the failure is the first preparing, else `no_source` with how
 * many were tried. */
async function firstOpening(
  candidates: (Stream & { next: number })[],
  key: string,
  signal: AbortSignal,
) {
  const attempted = new Set<string>()
  const rejected = new Set<string>()
  let restricted = false
  let preparing = false
  for (const [skipped, selected] of candidates.entries()) {
    try {
      const url = await readLink(selected, key, signal, attempted)
      return { selected, url, skipped, rejected }
    } catch (error) {
      const why = reason(error)
      if (why !== 'no_source' && why !== 'preparing') throw error
      if (rejectedFile(error)) {
        rejected.add(playbackFile(selected))
        restricted ||= restrictedFile(error)
      }
      preparing ||= why === 'preparing'
    }
  }
  if (preparing) fail('preparing')
  throw new Tried(candidates.length, restricted)
}
export async function resolveAddon(
  media: Media,
  key: string,
  options: SourceOptions,
  authorize: () => Promise<Response | null>,
  from: readonly Addon[] = listed,
) {
  try {
    const signal = AbortSignal.timeout(15000)
    const [streams, cached] = await Promise.all([
      discover(media, signal, from),
      held(key, signal),
    ])
    const choices = numbered(
      rank(streams, { ...options, debrid: true, cached }),
    )
    const compatible = choices.filter((s) =>
      compatibleTorrent(s, media, options),
    )
    if (!compatible.length) return fail('no_source')
    const denied = await authorize()
    if (denied) return denied
    const { selected, url, skipped, rejected } = await firstOpening(
      compatible.slice(0, media.from > 0 ? 1 : AUTOMATIC_SOURCES),
      key,
      signal,
    )
    return {
      url,
      /** The torrent file behind the link, which names it for the
       * Impressão do áudio (#1947): the link itself changes. */
      file: { infoHash: selected.hash, fileIdx: selected.index ?? 0 },
      fileId: options.failedFiles && playbackFile(selected),
      next: selected.next,
      /** Sources before it that did not open (#2092). */
      skipped,
      resolution: selected.resolution,
      audio: selected.audio,
      /** A browser opens it as it is; otherwise it goes through the remux. */
      native: browserPlays(selected),
      choices: rejected.size
        ? choices.filter((c) => !rejected.has(playbackFile(c)))
        : choices,
      rejectedFiles: rejected.size ? [...rejected] : undefined,
    }
  } catch (error) {
    return {
      error: reason(error),
      diagnostic:
        error instanceof ProviderFailure ? error.diagnostic : undefined,
      upstreamCode:
        error instanceof ProviderFailure ? error.upstreamCode : undefined,
      upstreamStatus:
        error instanceof ProviderFailure ? error.upstreamStatus : undefined,
      tried: error instanceof Tried ? error.tried : undefined,
    }
  }
}
