// Real-Debrid as a `DebridClient`. Only Real-Debrid receives the bearer, and
// this file is all that talks to it while something plays.
import { createHash } from 'node:crypto'
import {
  chooseFile,
  episodeIdentity,
  entryGone,
  cutShort,
  DebridFailure,
  downloadId,
  noSource,
  retryAfter,
  unanswered,
  videosIn,
  type AccountContents,
  type ConvertedFile,
  type DebridClient,
  type DebridFailureKind,
  type DebridSource,
  type EntryState,
  type ReadyFile,
} from './debrid-client'
import type { Entry } from './check-entries'
import { directLink } from './direct-link'
import { keyAnswered } from './key-rests'
import { entryLeft, entryReady, keptList } from './kept-list'
import type { FileTracks } from './file-tracks'
import { measured, type Reading } from './preparation'
import { outsideFailed, successful } from './outside-failure'
import { failedDownload } from './converter-files'
import {
  checkConverted,
  checkConverter,
  type DownloadRow,
} from './real-debrid-converter'
import { statedLanguage } from './matroska-tracks'

const api = 'https://api.real-debrid.com/rest/1.0/'
/** The most it lists at once: a longer list is not all there. */
const FULL_LIST = 5000
const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
type FileRow = { id: number; path: string; selected: number }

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

/** What each documented code says. Any other one is `account_down` too, but
 * says nothing sure of the account (`isInconclusive`). */
const FAILURES = new Map<number | undefined, DebridFailureKind>([
  // Slow down; too many requests.
  ...([5, 34] as const).map((c) => [c, 'account_limited'] as const),
  // Bad token, permission, two-factor, login, locked or inactive account, IP.
  ...([8, 9, 10, 11, 12, 13, 14, 15, 22] as const).map(
    (c) => [c, 'account_refused'] as const,
  ),
  // Not for free users.
  [20, 'account_no_premium'],
  // An unknown resource: nobody has the entry any more.
  [7, 'entry_gone'],
  // Unavailable; torrent too big; invalid torrent.
  ...([24, 29, 30] as const).map((c) => [c, 'file_not_found'] as const),
  // Not allowed; infringing.
  ...([28, 35] as const).map((c) => [c, 'file_refused'] as const),
  // Internal error; service unavailable.
  ...([-1, 25] as const).map((c) => [c, 'account_down'] as const),
])

/** What a refusal's code says, or its status when the code says nothing. */
const codedKind = (status: number, code: number | undefined) =>
  FAILURES.get(code) ?? (status === 404 ? 'entry_gone' : 'account_down')

/** The failure behind a refusal. A 401, a 403 and a 429 are of the account
 * whatever the code; `aboutFile` is false when no file was asked about. */
function failureKind(
  status: number,
  code: number | undefined,
  aboutFile: boolean,
): DebridFailureKind {
  const coded = codedKind(status, code)
  if (status === 429) return 'account_limited'
  if (status === 401 || status === 403)
    return coded === 'account_no_premium' ? coded : 'account_refused'
  const kind = status === 451 ? 'file_refused' : coded
  return kind.startsWith('file_') && !aboutFile ? 'account_down' : kind
}

/** Whether the code says that the request failed for something else than the
 * account: a hoster (16 to 19), too many downloads (21), a wrong parameter
 * (2)... The key may work, so the play ends and the key does not rest. The code
 * goes before a 5xx, which Real-Debrid also answers for a hoster. */
function isInconclusive(
  status: number,
  code: number | undefined,
  kind: DebridFailureKind,
) {
  if (code === undefined) return false
  const said = FAILURES.get(code)
  // It denies the request, and by the code not for the account.
  if (status === 403) return !said?.startsWith('account_')
  return kind === 'account_down' && said === undefined
}

/** The Finder's clients tell a wrong key from a denied account by the status,
 * and read any other refusal of the account as an outage. */
function accountReason(status: number) {
  if (status === 401) return 'invalid_key'
  return status === 403 ? 'provider_denied' : 'provider_unavailable'
}

function rejection(
  reply: Response,
  code: number | undefined,
  operation: Operation,
) {
  const { status } = reply
  const kind = failureKind(status, code, operation !== 'account')
  return new DebridFailure(kind, {
    reason: kind.startsWith('file_') ? undefined : accountReason(status),
    diagnostic: operation + '/rejected',
    upstreamStatus: status,
    upstreamCode: code,
    retryAfterMs: retryAfter(reply),
    inconclusive: isInconclusive(status, code, kind),
  })
}

async function replyData(reply: Response) {
  if (reply.status === 204 || reply.status === 202) return {}
  const data: unknown = await reply.json()
  if (Array.isArray(data)) return { rows: data as unknown[] }
  if (!record(data)) throw new SyntaxError()
  return data
}
type Operation = 'account' | 'add' | 'select' | 'info' | 'link' | 'remove'
export async function call(
  key: string,
  signal: AbortSignal,
  operation: Operation,
  path: string,
  fields?: Record<string, string>,
) {
  let status: number | undefined
  const began = Date.now()
  try {
    const reply = await fetch(api + path, {
      signal,
      redirect: 'error',
      headers: { Authorization: 'Bearer ' + key },
      method: fields ? 'POST' : operation === 'remove' ? 'DELETE' : 'GET',
      body: fields ? new URLSearchParams(fields) : undefined,
    })
    status = reply.status
    answered(key)
    if (!reply.ok) throw rejection(reply, await rejectionCode(reply), operation)
    return { data: await replyData(reply), status }
  } catch (error) {
    if (error instanceof DebridFailure) throw error
    throw unanswered(operation, error, { signal, began, status })
  }
}
const text = (value: unknown) =>
  typeof value === 'string' && value.length <= 40 ? value : undefined

/** The audio tracks Real-Debrid read in a file, by the name its converter
 * takes for each (`ger1`), in the file's order. */
function audioTracks(audio: unknown) {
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

/** What Real-Debrid read in a download, for its converter. */
const mediaInfo = async (key: string, download: string, signal: AbortSignal) =>
  (await call(key, signal, 'link', 'streaming/mediaInfos/' + download)).data

const firstVideo = ({ video }: Record<string, unknown>) =>
  record(video) ? Object.values(video).find(record) : undefined

/** Real-Debrid's converted version of a download (#2879): H.264 and AAC in
 * pieces of MP4, with the audio track the page names, and with CORS, which
 * its plain links lack. Undefined when it converts nothing of the file. */
async function convertedFile(
  key: string,
  download: string,
  signal: AbortSignal,
): Promise<ConvertedFile | undefined> {
  const { modelUrl, duration, details } = await mediaInfo(key, download, signal)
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
  const audio = audioTracks(details.audio)
  if (!audio.length) return undefined
  const video = text(firstVideo(details)?.codec)
  return { url: modelUrl, duration, video, audio }
}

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
async function listedTracks(
  key: string,
  download: string,
  signal: AbortSignal,
): Promise<FileTracks | undefined> {
  const { details } = await mediaInfo(key, download, signal)
  if (!record(details) || !record(details.audio)) return undefined
  const audio = audioTracks(details.audio)
  // One track left out could be the first.
  if (!audio.length || audio.length !== Object.keys(details.audio).length)
    return undefined
  const video = firstVideo(details)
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

async function addMagnet(
  key: string,
  { hash }: DebridSource,
  signal: AbortSignal,
) {
  const { data: result, status } = await call(
    key,
    signal,
    'add',
    'torrents/addMagnet',
    { magnet: 'magnet:?xt=urn:btih:' + hash },
  )
  if (typeof result.id !== 'string' || !/^\w+$/.test(result.id))
    throw new DebridFailure('account_down', {
      diagnostic: 'add/malformed',
      upstreamStatus: status,
    })
  return { id: result.id }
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
function availableFiles(data: Record<string, unknown>) {
  if (!Array.isArray(data.files) || !data.files.length) return
  if (!data.files.every(fileRow)) throw noSource()
  return data.files
}

/** A torrent of the account has one link for each file selected. */
function readyFile(
  files: FileRow[],
  links: unknown[],
  file: FileRow,
): ReadyFile {
  const link = links[files.filter((f) => f.selected === 1).indexOf(file)]
  return {
    position: files.indexOf(file),
    episodeIdentity: episodeIdentity(file.path),
    onlyVideo: videosIn(files).length === 1,
    link:
      typeof link === 'string' &&
      /^https:\/\/real-debrid\.com\/d\/[a-z0-9_-]+$/i.test(link)
        ? link
        : undefined,
  }
}

/** The link to the bytes of a file, which Real-Debrid also lists among the
 * account's downloads. */
async function unrestrict(
  key: string,
  { link, position, onlyVideo, episodeIdentity }: ReadyFile,
  signal: AbortSignal,
) {
  if (link === undefined) throw noSource()
  const { data: result } = await call(key, signal, 'link', 'unrestrict/link', {
    link,
    remote: '0',
  })
  const { id: download, filesize } = result
  return {
    url: directLink(result.download, key),
    position,
    onlyVideo,
    episodeIdentity,
    size:
      Number.isSafeInteger(filesize) && Number(filesize) > 0
        ? Number(filesize)
        : undefined,
    download: downloadId(download) ? download : undefined,
  }
}

async function torrentInfo(key: string, id: string, signal: AbortSignal) {
  try {
    return (await call(key, signal, 'info', 'torrents/info/' + id)).data
  } catch (error) {
    if (entryGone(error)) entryLeft(accountOf(key), id)
    throw error
  }
}

function throwDead({ status }: Record<string, unknown>) {
  if (['error', 'virus', 'dead', 'magnet_error'].includes(String(status)))
    throw noSource()
}

/** The links of a torrent the account has downloaded. */
const readyLinks = ({ status, links }: Record<string, unknown>) =>
  status === 'downloaded' && Array.isArray(links)
    ? (links as unknown[])
    : undefined

/** What Real-Debrid says of a download it has not finished: `progress` is a whole
 * percent, and `speed` comes only with some of the states. */
function readingOf(data: Record<string, unknown>): Reading | undefined {
  const progress = measured(data.progress, 100)
  const about = {
    progress: progress === undefined ? undefined : progress / 100,
    speed: measured(data.speed),
  }
  switch (data.status) {
    case 'queued':
      return { state: 'queued' }
    case 'downloading':
    case 'compressing':
    case 'uploading':
      return { state: 'going', ...about }
    default:
      return undefined
  }
}

/** The file of `source` in a torrent as it is, with nothing selected for it. */
function heldFile(source: DebridSource, data: Record<string, unknown>) {
  throwDead(data)
  if (typeof data.hash === 'string' && data.hash.toLowerCase() !== source.hash)
    throw noSource()
  const files = availableFiles(data)
  const links = readyLinks(data)
  if (!files || !links) return undefined
  const file = chooseFile(files, source)
  return file.selected === 1 ? readyFile(files, links, file) : undefined
}

/** Selects `file`, if it may, and gives it if the service has it cached: it is
 * ready by then, so this look comes with no pause. It settles nothing else,
 * since the service may say "queued" for a moment (#5921). */
async function choose(
  key: string,
  id: string,
  source: DebridSource,
  file: FileRow,
  {
    signal,
    mayPrepare,
  }: { signal: AbortSignal; mayPrepare: () => boolean | Promise<boolean> },
) {
  if (!(await mayPrepare())) throw noSource()
  await call(key, signal, 'select', 'torrents/selectFiles/' + id, {
    files: String(file.id),
  })
  return heldFile(source, await torrentInfo(key, id, signal))
}

/** The file of `source`, selected if nothing in the torrent is. */
async function whenReady(
  key: string,
  id: string,
  source: DebridSource,
  signal: AbortSignal,
  {
    mayPrepare = () => true,
    atOnce = false,
  }: Parameters<DebridClient['ready']>[3] = {},
) {
  let reading: Reading | undefined
  for (let step = 0; step < 5; step++) {
    if (step > 0) await new Promise((resolve) => setTimeout(resolve, 500))
    const data = await torrentInfo(key, id, signal)
    throwDead(data)
    reading = readingOf(data)
    const files = availableFiles(data)
    if (!files) continue
    const file = chooseFile(files, source)
    if (data.status === 'waiting_files_selection') {
      const cached = await choose(key, id, source, file, { signal, mayPrepare })
      if (cached) return cached
      continue
    }
    if (atOnce && reading) break
    const links = readyLinks(data)
    if (links) return readyFile(files, links, file)
  }
  throw new DebridFailure('file_not_ready', { reading })
}

const NEW = ['magnet_conversion', 'magnet_error', 'waiting_files_selection']

async function torrentState(
  key: string,
  id: string,
  signal: AbortSignal,
): Promise<EntryState> {
  const data = await torrentInfo(key, id, signal)
  return {
    // A new torrent has no file selected yet.
    isNew: NEW.includes(String(data.status)),
    file: (source) => heldFile(source, data),
  }
}

/** The list did not come because nobody reached the service. */
const UNREACHED = 'account/transport'

/** The torrents the account already downloaded: Real-Debrid answers them at
 * once, and a play opens its file from them (#3390), so all of them count.
 * Undefined when the list does not come: the play goes on without it. */
async function downloadedTorrents(key: string, signal: AbortSignal) {
  const began = Date.now()
  try {
    const reply = await fetch(`${api}torrents?limit=${FULL_LIST}`, {
      signal,
      redirect: 'error',
      headers: { Authorization: 'Bearer ' + key },
    })
    answered(key)
    if ([401, 403, 429, 451].includes(reply.status) || reply.status >= 500)
      throw rejection(reply, await rejectionCode(reply), 'account')
    const rows: unknown = await successful(reply).json()
    keepGoing(accountOf(key), rows)
    return downloadedIds(rows)
  } catch (error) {
    if (error instanceof DebridFailure) throw error
    if (signal.aborted) listCutShort(began, signal)
    else listUnread(error)
    return undefined
  }
}
/** A play that was left or had no time for the list says nothing of the
 * service. */
function listCutShort(began: number, signal: AbortSignal) {
  // It took all the time there was: nothing else is asked of it.
  if (!cutShort(began, signal))
    throw new DebridFailure('account_down', { diagnostic: 'account/timeout' })
}
function listUnread(error: unknown) {
  if (error instanceof TypeError)
    throw new DebridFailure('account_down', { diagnostic: UNREACHED })
  outsideFailed('real-debrid', 'torrent list', error)
}
const GOING = ['queued', 'downloading', 'compressing', 'uploading']
/** What each account was downloading when its list was last read (`kept-list.ts`):
 * a hint, like that one. */
const downloading = new Map<string, Map<string, string>>()

/** The entry that downloads the file now: the one chosen in it, for another file
 * of the same torrent is another download. */
async function goingEntry(
  key: string,
  source: DebridSource,
  signal: AbortSignal,
) {
  const id = downloading.get(accountOf(key))?.get(source.hash.toLowerCase())
  if (id === undefined) return undefined
  const data = await torrentInfo(key, id, signal)
  if (!GOING.includes(String(data.status))) return undefined
  const files = availableFiles(data)
  return files && chooseFile(files, source).selected === 1 ? id : undefined
}

function keepGoing(account: string, rows: unknown) {
  const going = new Map<string, string>()
  for (const row of Array.isArray(rows) ? rows : [])
    if (record(row) && GOING.includes(String(row.status)))
      going.set(String(row.hash).toLowerCase(), String(row.id))
  downloading.set(account, going)
}

function downloadedIds(rows: unknown) {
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

/** The rows of a list of the account; undefined when Real-Debrid answered
 * none. */
async function listed(
  key: string,
  kind: Entry['kind'],
  signal: AbortSignal,
  page = 1,
) {
  const path = `${kind}?limit=${FULL_LIST}` + (page > 1 ? `&page=${page}` : '')
  const { data, status } = await call(key, signal, 'info', path)
  const rows: unknown = status === 204 ? [] : data.rows
  return Array.isArray(rows)
    ? (rows as { id?: unknown; hash?: unknown; status?: unknown }[])
    : undefined
}

type Rows = NonNullable<Awaited<ReturnType<typeof listed>>>
/** No account has as many pages: one that never ends is no list. */
const MOST_PAGES = 40

/** Every page of a list, one after the other; undefined when one does not come,
 * or says again what another one said. */
async function everyPage(
  key: string,
  kind: Entry['kind'],
  signal: AbortSignal,
) {
  const rows: Rows = []
  const ids = new Set<unknown>([undefined])
  for (let page = 1; page <= MOST_PAGES; page++) {
    const some = await listed(key, kind, signal, page)
    if (!some) return undefined
    for (const row of some) {
      if (ids.has(row.id)) return undefined
      ids.add(row.id)
      rows.push(row)
    }
    if (some.length < FULL_LIST) return { rows, pages: page }
  }
  return undefined
}

/** The whole list of the account (#4669); undefined when nobody can tell that it
 * is. Of several pages it may have changed between two of them, and hide an
 * entry: then they are read again, and have to say the same. */
async function wholeList(
  key: string,
  kind: Entry['kind'],
  signal: AbortSignal,
) {
  let last = await everyPage(key, kind, signal)
  if (!last) return undefined
  if (last.pages === 1) return { rows: last.rows, requests: 1 }
  let requests = last.pages
  // One change in the middle is read over once more.
  for (let again = 0; again < 2; again++) {
    const next = await everyPage(key, kind, signal)
    if (!next) return undefined
    requests += next.pages
    if (sameRows(last.rows, next.rows)) return { rows: next.rows, requests }
    last = next
  }
  return undefined
}
const sameRows = (before: Rows, after: Rows) =>
  before.length === after.length &&
  before.every(({ id }, at) => id === after[at]!.id)

/** The entry of each torrent of the account, ready or not, by hash. */
async function everyTorrent(key: string, signal: AbortSignal) {
  const list = await wholeList(key, 'torrents', signal)
  if (!list) return undefined
  const { rows, requests } = list
  return {
    ids: new Set(rows.map(({ id }) => id)),
    entries: new Map(
      rows.map(({ hash, id }) => [String(hash).toLowerCase(), String(id)]),
    ),
    requests,
  }
}

/** The newest of the account's downloads, a few. */
async function newestDownloads(key: string, signal: AbortSignal) {
  const { data } = await call(key, signal, 'info', 'downloads?limit=30')
  const { rows } = data as { rows?: unknown }
  return Array.isArray(rows)
    ? rows.filter((row): row is DownloadRow => record(row))
    : []
}

async function accountContents(
  key: string,
  signal: AbortSignal,
): Promise<AccountContents | undefined> {
  const [torrents, downloads] = await Promise.all([
    wholeList(key, 'torrents', signal),
    wholeList(key, 'downloads', signal),
  ])
  if (!torrents || !downloads) return undefined
  const byHash = new Map<string, string>()
  for (const { id, hash, status } of torrents.rows) {
    const name = String(hash).toLowerCase()
    if (status === 'downloaded' || !byHash.has(name))
      byHash.set(name, String(id))
  }
  return {
    ids: new Set([...torrents.rows, ...downloads.rows].map(({ id }) => id)),
    entries: byHash,
    requests: torrents.requests + downloads.requests,
  }
}

async function remove(
  key: string,
  { kind, id }: Entry,
  signal: AbortSignal,
): Promise<void> {
  try {
    await call(key, signal, 'remove', `${kind}/delete/${id}`)
  } catch (error) {
    // Gone already.
    if (!(error instanceof DebridFailure) || error.upstreamStatus !== 404)
      throw error
  }
}

const accountOf = (key: string) =>
  createHash('sha256').update(key).digest('hex')
const answered = (key: string) =>
  keyAnswered({ service: 'real-debrid', account: accountOf(key) })

/** What the account holds, from the list kept of it (#4616). */
async function heldTorrents(key: string, signal: AbortSignal, alone?: boolean) {
  try {
    return await keptList(accountOf(key), signal, (until) =>
      downloadedTorrents(key, until),
    )
  } catch (error) {
    // The add that comes next meets a service out of reach too.
    const unreached =
      error instanceof DebridFailure && error.diagnostic === UNREACHED
    if (alone && unreached) return new Map<string, string>()
    throw error
  }
}

export const realDebrid = (key: string): DebridClient => ({
  service: 'real-debrid',
  account: accountOf(key),
  kinds: ['torrent'],
  // The check it documents is not usable any more (ADR 0020).
  checksCache: false,
  held: (signal, _, alone) => heldTorrents(key, signal, alone),
  contents: (signal) => accountContents(key, signal),
  torrents: (signal) => everyTorrent(key, signal),
  going: (source, signal) => goingEntry(key, source, signal),
  add: (source, signal) => addMagnet(key, source, signal),
  state: (id, signal) => torrentState(key, id, signal),
  ready: async (id, source, signal, options) => {
    const file = await whenReady(key, id, source, signal, options)
    entryReady(accountOf(key), source.hash, id)
    return file
  },
  open: (file, signal) => unrestrict(key, file, signal),
  remove: async (entry, signal) => {
    await remove(key, entry, signal)
    if (entry.kind === 'torrents') entryLeft(accountOf(key), entry.id)
  },
  converted: (download, signal) => convertedFile(key, download, signal),
  checkConverter: () =>
    checkConverter({
      downloads: (signal) => newestDownloads(key, signal),
      about: (download, signal) => convertedFile(key, download, signal),
      failed: failedDownload,
    }),
  checkConverted: (download) =>
    checkConverted(download, (id, signal) => convertedFile(key, id, signal)),
  tracks: (download, signal) => listedTracks(key, download, signal),
})
