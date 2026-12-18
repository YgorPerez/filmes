// Only the public addon sees the catalog id. Only Real-Debrid receives the bearer.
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
function fail(reason: string): never {
  throw new Failure(reason)
}
async function call(
  key: string,
  signal: AbortSignal,
  path: string,
  fields?: Record<string, string>,
) {
  const reply = await fetch(api + path, {
    signal,
    redirect: 'error',
    headers: { Authorization: 'Bearer ' + key },
    method: fields ? 'POST' : 'GET',
    body: fields ? new URLSearchParams(fields) : undefined,
  })
  if (!reply.ok) {
    if (reply.status === 401) fail('invalid_key')
    if (reply.status === 403) fail('provider_denied')
    throw new Failure('provider_unavailable')
  }
  if (reply.status === 204 || reply.status === 202) return {}
  const data: unknown = await reply.json()
  if (!record(data)) fail('provider_unavailable')
  return data
}
export async function validateAccount(key: string) {
  try {
    const account = await call(key, AbortSignal.timeout(5000), 'user')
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
  const result = await call(key, signal, 'torrents/addMagnet', {
    magnet: 'magnet:?xt=urn:btih:' + hash,
  })
  if (typeof result.id !== 'string' || !/^\w+$/.test(result.id))
    fail('provider_unavailable')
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
) {
  const index = files.filter((f) => f.selected === 1).indexOf(file)
  const link: unknown = links[index]
  if (
    typeof link !== 'string' ||
    !/^https:\/\/real-debrid\.com\/d\/[a-z0-9_-]+$/i.test(link)
  )
    fail('no_source')
  const result = await call(key, signal, 'unrestrict/link', {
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
async function readLink(source: Link, key: string, signal: AbortSignal) {
  const id = await job(key, source, signal)
  for (let step = 0; step < 5; step++) {
    if (step > 0) await new Promise((resolve) => setTimeout(resolve, 500))
    const data = await call(key, signal, 'torrents/info/' + id)
    if (
      ['error', 'virus', 'dead', 'magnet_error'].includes(String(data.status))
    )
      fail('no_source')
    const files = availableFiles(data)
    if (!files) continue
    const file = chooseFile(files, source)
    if (data.status === 'waiting_files_selection') {
      await call(key, signal, 'torrents/selectFiles/' + id, {
        files: String(file.id),
      })
      continue
    }
    if (data.status !== 'downloaded' || !Array.isArray(data.links)) continue
    return unrestricted(key, signal, files, data.links, file)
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
  resolution?: unknown
  /** What is left of the play's AUTOMATIC_SOURCES after the device's own failures (#2180): the server tries no more.
   * Anything but 1 to AUTOMATIC_SOURCES is the whole budget. */
  tries?: unknown
}

/** How many candidates one request may try: what the device says is left, else AUTOMATIC_SOURCES. */
const budgetOf = (tries: unknown) =>
  typeof tries === 'number' &&
  Number.isInteger(tries) &&
  tries >= 1 &&
  tries <= AUTOMATIC_SOURCES
    ? tries
    : AUTOMATIC_SOURCES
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
  constructor(readonly tried: number) {
    super('no_source')
  }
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
  let preparing = false
  for (const [skipped, selected] of candidates.entries()) {
    try {
      const url = await readLink(selected, key, signal)
      return { selected, url, skipped }
    } catch (error) {
      const why = reason(error)
      if (why !== 'no_source' && why !== 'preparing') throw error
      preparing ||= why === 'preparing'
    }
  }
  if (preparing) fail('preparing')
  throw new Tried(candidates.length)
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
    const { resolution } = options
    const compatible = choices.filter(
      (s) =>
        s.next > media.from &&
        (!resolution || s.resolution === resolution) &&
        (!media.quality || media.quality === s.resolution),
    )
    if (!compatible.length) return fail('no_source')
    const denied = await authorize()
    if (denied) return denied
    const { selected, url, skipped } = await firstOpening(
      compatible.slice(0, budgetOf(options.tries)),
      key,
      signal,
    )
    return {
      url,
      /** The torrent file behind the link, which names it for the
       * Impressão do áudio (#1947): the link itself changes. */
      file: { infoHash: selected.hash, fileIdx: selected.index ?? 0 },
      next: selected.next,
      /** Sources before it that did not open (#2092). */
      skipped,
      resolution: selected.resolution,
      audio: selected.audio,
      /** A browser opens it as it is; otherwise it goes through the remux. */
      native: browserPlays(selected),
      choices,
    }
  } catch (error) {
    return {
      error: reason(error),
      tried: error instanceof Tried ? error.tried : undefined,
    }
  }
}
