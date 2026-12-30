// TorBox as a `DebridClient` (#3453), by https://api-docs.torbox.app. Only
// TorBox receives the key, and this file is all that talks to it while
// something plays. It adds what TorBox has cached for anyone; only `fetch`, for
// a Casa's own key, has TorBox download the rest (#3454), NZBs too (#3604). It
// hands out no link that carries the key.
import { createHash } from 'node:crypto'
import {
  chooseFile,
  episodeIdentity,
  DebridFailure,
  noSource,
  retryAfter,
  unanswered,
  videosIn,
  type AccountContents,
  type AddedEntry,
  type DebridClient,
  type DebridFailureKind,
  type DebridSource,
  type EntryState,
  type ReadyFile,
} from './debrid-client'
import type { Entry } from './check-entries'
import { directLink } from './direct-link'
import { keyAnswered, leavesOut, planLeavesOut } from './key-rests'
import { measured, type Reading } from './preparation'
import { isUsenet, type SourceKind } from './source-kind'
import { outsideFailed } from './outside-failure'

const API = 'https://api.torbox.app/v1/api/'
/** The hashes one cache check takes: TorBox documents "around 100". */
const CACHE_BATCH = 100
/** The most torrents it lists at once: a longer list is not all there. */
const FULL_LIST = 1000

/** TorBox keeps torrents and Usenet apart: each has its own calls, by the same
 * rules, and numbers its entries by itself. */
type EndpointSet = {
  calls: Record<'cache' | 'add' | 'list' | 'item' | 'link' | 'remove', string>
  /** What the number of an entry is called, and in the answer to an add. */
  id: string
  added: string
  /** What goes before the number in the id of an entry, which would stand for
   * two without it. */
  prefix: string
  /** What an add sends; undefined for a source without it. */
  form: (source: DebridSource) => Record<string, string> | undefined
  /** How it names an entry it is downloading, and one it gave up on. */
  going: RegExp
  givenUp: RegExp
}
const TORRENTS: EndpointSet = {
  calls: {
    cache: 'torrents/checkcached',
    add: 'torrents/createtorrent',
    list: 'torrents/mylist',
    item: 'torrents/myitem',
    link: 'torrents/requestdl',
    remove: 'torrents/controltorrent',
  },
  id: 'torrent_id',
  added: 'torrent_id',
  prefix: '',
  form: ({ hash }) => ({
    magnet: 'magnet:?xt=urn:btih:' + hash,
    allow_zip: 'false',
  }),
  going: /^(?:downloading|metadl|stalled|queued|paused)/i,
  givenUp: /^(?:failed|error|missingfiles)/i,
}
const USENET: EndpointSet = {
  calls: {
    cache: 'usenet/checkcached',
    add: 'usenet/createusenetdownload',
    list: 'usenet/mylist',
    item: 'usenet/myitem',
    link: 'usenet/requestdl',
    remove: 'usenet/controlusenetdownload',
  },
  id: 'usenet_id',
  added: 'usenetdownload_id',
  prefix: 'usenet-',
  form: ({ nzb }) => (nzb === undefined ? undefined : { link: nzb }),
  going:
    /^(?:downloading|queued|paused|fetching|extracting|verifying|repairing|processing)/i,
  givenUp: /^(?:failed|error|missing|expired|reported missing)/i,
}
const endpointsOf = (source: DebridSource) =>
  isUsenet(source) ? USENET : TORRENTS
/** Where the entry is, and its number there. */
function placeOf(id: string) {
  const endpoints = id.startsWith(USENET.prefix) ? USENET : TORRENTS
  return { endpoints, number: id.slice(endpoints.prefix.length) }
}

const accountOf = (key: string) => ({
  service: 'torbox' as const,
  account: createHash('sha256').update(key).digest('hex'),
})

type Body = Record<string, unknown>
const record = (v: unknown): v is Body =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** What the documented codes say; for any other, the status does. */
const FAILURES = new Map<unknown, DebridFailureKind>([
  ['NO_AUTH', 'account_refused'],
  ['BAD_TOKEN', 'account_refused'],
  ['AUTH_ERROR', 'account_refused'],
  ['PLAN_RESTRICTED_FEATURE', 'account_no_premium'],
  ['UPGRADE_REQUIRED', 'account_no_premium'],
  // Limits on what it downloads, not on what is asked of it.
  ['ACTIVE_LIMIT', 'account_full'],
  ['MONTHLY_LIMIT', 'account_full'],
  ['COOLDOWN_LIMIT', 'account_full'],
  ['DOWNLOAD_LIMIT_REACHED', 'account_full'],
  ['DOWNLOAD_NOT_CACHED', 'file_not_ready'],
  ['ITEM_NOT_ALLOWED', 'file_refused'],
  ['DOWNLOAD_TOO_LARGE', 'file_not_found'],
  ['BOZO_TORRENT', 'file_not_found'],
  ['BOZO_NZB', 'file_not_found'],
  ['INVALID_HASH', 'file_not_found'],
  // The server with this one file, not TorBox.
  ['DOWNLOAD_SERVER_OFFLINE', 'file_not_found'],
  ['LINK_OFFLINE', 'file_not_found'],
  ['ITEM_NOT_FOUND', 'entry_gone'],
  ['NOT_OWNER', 'entry_gone'],
])
const STATUS_FAILURES = new Map<number, DebridFailureKind>([
  [401, 'account_refused'],
  [403, 'account_refused'],
  [404, 'entry_gone'],
  [429, 'account_limited'],
])

type Operation = 'cache' | 'add' | 'fetch' | 'info' | 'link' | 'remove'

function failureKind(
  status: number,
  code: unknown,
  operation: Operation,
): DebridFailureKind {
  const said = FAILURES.get(code)
  // A cache check asks about no single file.
  if (said && !(said.startsWith('file_') && operation === 'cache')) return said
  // It lets 60 an hour be fetched, and says so as any other limit.
  if (operation === 'fetch' && status === 429) return 'account_full'
  return STATUS_FAILURES.get(status) ?? 'account_down'
}

/** What was asked, as the clients know it: to them, fetching is adding. */
const rejectedAt = (operation: Operation) =>
  (operation === 'fetch' ? 'add' : operation) + '/rejected'

/** TorBox's own words go no further than here. */
function rejection(reply: Response, code: unknown, operation: Operation) {
  const kind = failureKind(reply.status, code, operation)
  return new DebridFailure(kind, {
    // Nothing is being prepared: the file was not added.
    reason: kind === 'file_not_ready' ? 'no_source' : undefined,
    diagnostic: rejectedAt(operation),
    upstreamStatus: reply.status,
    retryAfterMs: retryAfter(reply),
    // Only a 5xx says that TorBox is down.
    inconclusive: kind === 'account_down' && reply.status < 500,
  })
}

/** Only a Pro plan has Usenet (#3603). That is no failure of the key, whose
 * torrents play on: the file gives way to the next one, and no other is asked
 * of the key for a while. */
function withoutUsenet(key: string, status: number, operation: Operation) {
  const failure = new DebridFailure('file_not_found', {
    diagnostic: rejectedAt(operation),
    upstreamStatus: status,
  })
  planLeavesOut(accountOf(key), 'usenet', failure)
  return failure
}

const malformed = (operation: Operation) =>
  new DebridFailure('account_down', { diagnostic: operation + '/malformed' })

type Asked = {
  query?: Record<string, string>
  body?: FormData | string
  /** The codes that are an answer, and not a failure. */
  unless?: readonly string[]
}

const send = (
  key: string,
  signal: AbortSignal,
  path: string,
  { query, body }: Asked,
) =>
  fetch(API + path + (query ? '?' + new URLSearchParams(query) : ''), {
    signal,
    redirect: 'error',
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Authorization: 'Bearer ' + key,
      ...(typeof body === 'string' && { 'Content-Type': 'application/json' }),
    },
    body,
  })

/** The code of a refusal; without a body to read, its status says the rest. */
async function refusalCode(reply: Response) {
  const data: unknown = await reply.json().catch(() => undefined)
  return record(data) ? data.error : undefined
}

/** The `data` of the answer; undefined when TorBox refuses with the
 * codes `unless`. */
async function call(
  key: string,
  signal: AbortSignal,
  operation: Operation,
  path: string,
  asked: Asked = {},
) {
  let status: number | undefined
  const began = Date.now()
  const refused = (reply: Response, code: unknown) => {
    if (asked.unless?.some((one) => one === code)) return undefined
    if (code === 'PLAN_RESTRICTED_FEATURE' && path.startsWith('usenet/'))
      throw withoutUsenet(key, reply.status, operation)
    throw rejection(reply, code, operation)
  }
  try {
    const reply = await send(key, signal, path, asked)
    status = reply.status
    keyAnswered(accountOf(key))
    if (!reply.ok) return refused(reply, await refusalCode(reply))
    const answer: unknown = await reply.json()
    const { success, error, data } = record(answer) ? answer : {}
    // It answers `success: true` for an item it does not have too.
    return success === true && !error ? data : refused(reply, error)
  } catch (error) {
    if (error instanceof DebridFailure) throw error
    throw unanswered(operation, error, { signal, began, status })
  }
}

const hashIn = (row: unknown) =>
  record(row) && typeof row.hash === 'string'
    ? row.hash.toLowerCase()
    : undefined

/** Which of the files, all of one kind, TorBox has cached for anyone. No
 * entry has them yet: adding one makes it. */
async function cachedOn(
  endpoints: EndpointSet,
  key: string,
  signal: AbortSignal,
  files: readonly DebridSource[],
  unknown: Set<string>,
) {
  const hashes = [...new Set(files.map(({ hash }) => hash.toLowerCase()))]
  const batches = Array.from(
    { length: Math.ceil(hashes.length / CACHE_BATCH) },
    (_, i) => hashes.slice(i * CACHE_BATCH, (i + 1) * CACHE_BATCH),
  )
  const answers = await Promise.all(
    batches.map(async (batch) => {
      try {
        const rows = await call(key, signal, 'cache', endpoints.calls.cache, {
          query: { hash: batch.join(), format: 'list' },
        })
        if (Array.isArray(rows)) return rows.flatMap((row) => hashIn(row) ?? [])
        console.warn('TorBox cache check malformed')
      } catch (error) {
        if (endpoints === USENET && leavesOut(accountOf(key), 'usenet'))
          return []
        if (!(error instanceof DebridFailure) || !error.inconclusive)
          throw error
        outsideFailed('torbox', 'cache check', error)
      }
      // Only this batch is unknown. A positive in another still leads.
      for (const hash of batch) unknown.add(hash)
      return []
    }),
  )
  return answers.flat()
}
const noEntry = (hash: string) => [hash, ''] as const

async function cachedHashes(
  key: string,
  signal: AbortSignal,
  files: readonly DebridSource[],
) {
  const nzbs = leavesOut(accountOf(key), 'usenet') ? [] : files.filter(isUsenet)
  const torrents = files.filter((file) => !isUsenet(file))
  const unknown = new Set<string>()
  // Leave the rest of the play for file checks even with a single key.
  const stop = new AbortController()
  const until = AbortSignal.any([
    signal,
    stop.signal,
    AbortSignal.timeout(1500),
  ])
  try {
    const cached = await Promise.all([
      cachedOn(TORRENTS, key, until, torrents, unknown),
      cachedOn(USENET, key, until, nzbs, unknown),
    ])
    signal.throwIfAborted()
    return Object.assign(new Map(cached.flat().map(noEntry)), { unknown })
  } finally {
    stop.abort()
  }
}

const idOf = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? String(value)
    : undefined

function create(
  key: string,
  source: DebridSource,
  signal: AbortSignal,
  operation: 'add' | 'fetch',
  unless: readonly string[],
) {
  const { form, calls } = endpointsOf(source)
  const fields = form(source)
  if (!fields) throw noSource()
  const body = new FormData()
  for (const [name, value] of Object.entries(fields)) body.set(name, value)
  if (operation === 'add') body.set('add_only_if_cached', 'true')
  return call(key, signal, operation, calls.add, { body, unless })
}

/** The entry with the number a row or an answer has under `name`. */
function entryIn(row: unknown, endpoints: EndpointSet, name: string) {
  const id = idOf(record(row) && row[name])
  return id === undefined ? undefined : endpoints.prefix + id
}

/** The entry in the answer to an add. */
const addedId = (added: unknown, endpoints: EndpointSet) =>
  entryIn(added, endpoints, endpoints.added)

async function addCached(
  key: string,
  source: DebridSource,
  signal: AbortSignal,
): Promise<AddedEntry> {
  const endpoints = endpointsOf(source)
  const added = await create(key, source, signal, 'add', ['DUPLICATE_ITEM'])
  const existed = added === undefined
  const id = existed
    ? await entryOf(key, source.hash, signal, endpoints)
    : addedId(added, endpoints)
  if (id === undefined) throw malformed('add')
  return existed ? { id, existed } : { id }
}

/** Has TorBox download the source, unless the account has it: this server may
 * have asked before it restarted, or the Casa itself. One that waits in
 * TorBox's queue has no entry yet. */
async function fetchSource(
  key: string,
  source: DebridSource,
  signal: AbortSignal,
) {
  const endpoints = endpointsOf(source)
  const inAccount = () => entryOf(key, source.hash, signal, endpoints)
  const had = await inAccount()
  if (had !== undefined) return had
  // The second is what it says of one that is in its queue already.
  const there = ['DUPLICATE_ITEM', 'DIFF_ISSUE']
  const added = await create(key, source, signal, 'fetch', there)
  const id = added === undefined ? await inAccount() : addedId(added, endpoints)
  if (id !== undefined) return id
  if (added === undefined || (record(added) && idOf(added.queued_id)))
    throw new DebridFailure('file_not_ready', { reading: { state: 'queued' } })
  throw malformed('add')
}

const listed = (key: string, signal: AbortSignal, { calls } = TORRENTS) =>
  call(key, signal, 'info', calls.list, {
    query: { bypass_cache: 'true', files: 'false' },
  })

/** The entries of one kind, by hash; undefined when they are not all
 * there. */
async function contentsOf(
  endpoints: EndpointSet,
  key: string,
  signal: AbortSignal,
) {
  const rows = await listed(key, signal, endpoints).catch((error: unknown) => {
    // The plan was found to have no Usenet: no NZB is added to it either.
    if (endpoints === USENET && leavesOut(accountOf(key), 'usenet')) return []
    throw error
  })
  if (!Array.isArray(rows) || rows.length >= FULL_LIST) return undefined
  const entries = rows.map((row) => [
    hashIn(row),
    entryIn(row, endpoints, 'id'),
  ])
  // One that cannot be read may be the very one a check adds.
  return entries.every(
    (one): one is [string, string] => !one.includes(undefined),
  )
    ? entries
    : undefined
}

async function accountContents(
  key: string,
  signal: AbortSignal,
  kinds: ReadonlySet<SourceKind>,
): Promise<AccountContents | undefined> {
  const [torrents, nzbs] = await Promise.all([
    contentsOf(TORRENTS, key, signal),
    kinds.has('usenet') ? contentsOf(USENET, key, signal) : [],
  ])
  if (!torrents || !nzbs) return undefined
  const entries = [...torrents, ...nzbs]
  return {
    ids: new Set(entries.map(([, id]) => id)),
    entries: new Map(entries),
  }
}

async function entryOf(
  key: string,
  hash: string,
  signal: AbortSignal,
  endpoints = TORRENTS,
) {
  const rows = await listed(key, signal, endpoints)
  const row = Array.isArray(rows)
    ? rows.find((one) => hashIn(one) === hash.toLowerCase())
    : undefined
  return entryIn(row, endpoints, 'id')
}

type FileRow = { id: number; path: string }

/** The files, each at the place of its id. */
function placed(files: unknown[]) {
  const rows: FileRow[] = []
  for (const file of files) {
    if (!record(file) || typeof file.name !== 'string') throw noSource()
    const id = Number(idOf(file.id) ?? NaN)
    if (Number.isNaN(id)) throw noSource()
    rows[id] = { id, path: file.name }
  }
  return rows
}

/** Names a file of the account to `open`, and gives nothing away: it is not
 * the address the link is asked at. */
const REF = /^https:\/\/torbox\.app\/((?:usenet-)?\d+)\/(\d+)$/

/** What TorBox says of a download it has not finished: `progress` goes from 0 to
 * 1, and `download_speed` is in bytes a second. */
function readingOf(said: string, data: Body): Reading {
  if (/^queued/i.test(said)) return { state: 'queued' }
  const state = /^(?:stalled|paused)/i.test(said)
    ? 'stalled'
    : /^(?:extracting|verifying|repairing|processing)/i.test(said)
      ? 'working'
      : 'going'
  return {
    state,
    progress: measured(data.progress, 1),
    speed: measured(data.download_speed),
  }
}

async function entryState(
  key: string,
  id: string,
  signal: AbortSignal,
): Promise<EntryState & { reading?: Reading }> {
  const { endpoints, number } = placeOf(id)
  const data = await call(key, signal, 'info', endpoints.calls.item, {
    query: { id: number, bypass_cache: 'true' },
  })
  if (!record(data)) throw malformed('info')
  const { files } = data
  const ready =
    data.download_present === true &&
    data.download_finished === true &&
    Array.isArray(files)
  const said =
    typeof data.download_state === 'string' ? data.download_state : ''
  if (!ready && endpoints.givenUp.test(said)) throw noSource()
  return {
    isNew: !ready,
    reading:
      !ready && endpoints.going.test(said) ? readingOf(said, data) : undefined,
    file(source) {
      if (!ready) return undefined
      const rows = placed(files)
      const { id: position, path } = chooseFile(rows, source)
      return {
        position,
        link: `https://torbox.app/${id}/${position}`,
        episodeIdentity: episodeIdentity(path),
        onlyVideo: videosIn(rows).length === 1,
      }
    },
  }
}

/** The file of `source`: one TorBox has cached is ready at once, or nearly.
 * With `atOnce`, one it is downloading is not waited for. */
async function whenReady(
  key: string,
  id: string,
  source: DebridSource,
  signal: AbortSignal,
  { atOnce = false }: Parameters<DebridClient['ready']>[3] = {},
) {
  let reading: Reading | undefined
  for (let step = 0; step < 5; step++) {
    if (step > 0) await new Promise((resolve) => setTimeout(resolve, 500))
    const state = await entryState(key, id, signal)
    const file = state.file(source)
    if (file) return file
    reading = state.reading
    if (atOnce && reading) break
  }
  throw new DebridFailure('file_not_ready', { reading })
}

/** The link to the bytes. TorBox takes the key in the address it is asked at,
 * so nobody else may see that address, and a link that still has the key, or
 * leads back to it, is a failure of the whole account: any other link would
 * have it too. */
async function requestLink(
  key: string,
  { link = '', position, onlyVideo, episodeIdentity }: ReadyFile,
  signal: AbortSignal,
) {
  const [, entry, file] = REF.exec(link) ?? []
  if (!entry || !file) throw noSource()
  const { endpoints, number } = placeOf(entry)
  const data = await call(key, signal, 'link', endpoints.calls.link, {
    query: { token: key, [endpoints.id]: number, file_id: file },
  })
  if (typeof data !== 'string') throw malformed('link')
  const url = directLink(data, key)
  if (!url || new URL(url).host === new URL(API).host)
    throw new DebridFailure('account_down', { diagnostic: 'link/unsafe' })
  return { url, position, onlyVideo, episodeIdentity }
}

async function remove(key: string, { id }: Entry, signal: AbortSignal) {
  const { endpoints, number } = placeOf(id)
  try {
    await call(key, signal, 'remove', endpoints.calls.remove, {
      body: JSON.stringify({
        [endpoints.id]: Number(number),
        operation: 'delete',
      }),
    })
  } catch (error) {
    // Gone already.
    if (!(error instanceof DebridFailure) || error.kind !== 'entry_gone')
      throw error
  }
}

export const torBox = (key: string): DebridClient => ({
  ...accountOf(key),
  kinds: ['torrent', 'usenet'],
  checksCache: true,
  held: async (signal, files) => cachedHashes(key, signal, await files()),
  contents: (signal, kinds) => accountContents(key, signal, kinds),
  going: (source, signal) =>
    entryOf(key, source.hash, signal, endpointsOf(source)),
  add: (source, signal) => addCached(key, source, signal),
  fetch: (source, signal) => fetchSource(key, source, signal),
  state: (id, signal) => entryState(key, id, signal),
  ready: (id, source, signal, options) =>
    whenReady(key, id, source, signal, options),
  open: (file, signal) => requestLink(key, file, signal),
  remove: (entry, signal) => remove(key, entry, signal),
})
