// Only the public addon sees the catalog id. Only Real-Debrid receives the bearer.
import { addons as listed } from './addons/index'
import {
  AddonFailure,
  type Addon,
  type Media,
  type Stream,
} from './addons/stremio'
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
async function discover(
  media: Media,
  signal: AbortSignal,
  from: readonly Addon[],
) {
  // Every addon is asked at once; their streams keep the order of the list.
  const answers = await Promise.allSettled(
    from.map((addon) => addon.streams(media, signal)),
  )
  const found: Stream[] = []
  for (const answer of answers) {
    if (answer.status === 'fulfilled') found.push(...answer.value)
    else if (!(answer.reason instanceof AddonFailure)) throw answer.reason
  }
  if (!answers.some((a) => a.status === 'fulfilled')) fail('addon_unavailable')
  return found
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
export async function resolveAddon(
  media: Media,
  key: string,
  resolution: unknown,
  authorize: () => Promise<Response | null>,
  from: readonly Addon[] = listed,
) {
  try {
    const signal = AbortSignal.timeout(15000)
    const streams = await discover(media, signal, from)
    const choices = streams.map((s, i) => ({ ...s, next: i + 1 }))
    const selected = choices.find(
      (s) =>
        s.next > media.from &&
        (!resolution || s.resolution === resolution) &&
        (!media.quality || media.quality === s.resolution),
    )
    if (!selected) return fail('no_source')
    const denied = await authorize()
    if (denied) return denied
    const url = await readLink(selected, key, signal)
    return {
      url,
      next: selected.next,
      resolution: selected.resolution,
      choices,
    }
  } catch (error) {
    return { error: reason(error) }
  }
}
