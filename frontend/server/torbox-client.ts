// TorBox as a `DebridClient` (#3453), by https://api-docs.torbox.app. Only
// TorBox receives the key, and this file is all that talks to it while
// something plays. It adds only what TorBox has cached for anyone, so nothing
// is ever fetched, and hands out no link that carries the key.
import { createHash } from 'node:crypto'
import {
  chooseFile,
  DebridFailure,
  noSource,
  patiently,
  retryAfter,
  unanswered,
  type DebridClient,
  type DebridFailureKind,
  type DebridSource,
  type EntryState,
  type ReadyFile,
} from './debrid-client'
import type { Entry } from './check-entries'
import { directLink } from './direct-link'
import { outsideFailed } from './outside-failure'

const API = 'https://api.torbox.app/v1/api/'
/** The hashes one cache check takes: TorBox documents "around 100". */
const CACHE_BATCH = 100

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
  ['DOWNLOAD_NOT_CACHED', 'file_not_ready'],
  ['ITEM_NOT_ALLOWED', 'file_refused'],
  ['DOWNLOAD_TOO_LARGE', 'file_not_found'],
  ['BOZO_TORRENT', 'file_not_found'],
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

type Operation = 'cache' | 'add' | 'info' | 'link' | 'remove'

function failureKind(
  status: number,
  code: unknown,
  operation: Operation,
): DebridFailureKind {
  const said = FAILURES.get(code)
  // A cache check asks about no single file.
  if (said && !(said.startsWith('file_') && operation === 'cache')) return said
  return STATUS_FAILURES.get(status) ?? 'account_down'
}

/** TorBox's own words go no further than here. */
function rejection(reply: Response, code: unknown, operation: Operation) {
  const kind = failureKind(reply.status, code, operation)
  return new DebridFailure(kind, {
    // Nothing is being prepared: the file was not added.
    reason: kind === 'file_not_ready' ? 'no_source' : undefined,
    diagnostic: operation + '/rejected',
    upstreamStatus: reply.status,
    retryAfterMs: retryAfter(reply),
    // Only a 5xx says that TorBox is down.
    inconclusive: kind === 'account_down' && reply.status < 500,
  })
}

const malformed = (operation: Operation) =>
  new DebridFailure('account_down', { diagnostic: operation + '/malformed' })

type Asked = {
  query?: Record<string, string>
  body?: FormData | string
  /** The code that is an answer, and not a failure. */
  unless?: string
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
 * code `unless`. */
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
    if (code && code === asked.unless) return undefined
    throw rejection(reply, code, operation)
  }
  try {
    const reply = await send(key, signal, path, asked)
    status = reply.status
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

/** Which of the files TorBox has cached for anyone. No entry has them yet:
 * adding one makes it. */
async function cachedHashes(
  key: string,
  signal: AbortSignal,
  files: readonly DebridSource[],
) {
  const hashes = [...new Set(files.map(({ hash }) => hash.toLowerCase()))]
  const batches = Array.from(
    { length: Math.ceil(hashes.length / CACHE_BATCH) },
    (_, i) => hashes.slice(i * CACHE_BATCH, (i + 1) * CACHE_BATCH),
  )
  try {
    const answers = await Promise.all(
      batches.map((batch) =>
        call(key, signal, 'cache', 'torrents/checkcached', {
          query: { hash: batch.join(), format: 'list' },
        }),
      ),
    )
    const cached = answers.flatMap((rows) => (Array.isArray(rows) ? rows : []))
    return new Map(cached.flatMap((row) => hashIn(row) ?? []).map(noEntry))
  } catch (error) {
    if (!(error instanceof DebridFailure) || !error.inconclusive) throw error
    // It says nothing of the account: the play goes on without it.
    if (!signal.aborted) outsideFailed('torbox', 'cache check', error)
    return new Map<string, string>()
  }
}
const noEntry = (hash: string) => [hash, ''] as const

const idOf = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? String(value)
    : undefined

async function addCached(
  key: string,
  { hash }: DebridSource,
  signal: AbortSignal,
  sending = () => signal,
) {
  const added = await patiently(signal, () => {
    const body = new FormData()
    body.set('magnet', 'magnet:?xt=urn:btih:' + hash)
    body.set('add_only_if_cached', 'true')
    body.set('allow_zip', 'false')
    return call(key, sending(), 'add', 'torrents/createtorrent', {
      body,
      unless: 'DUPLICATE_ITEM',
    })
  })
  const id =
    added === undefined
      ? await torrentOf(key, hash, signal)
      : idOf(record(added) && added.torrent_id)
  if (id === undefined) throw malformed('add')
  return id
}

async function torrentOf(key: string, hash: string, signal: AbortSignal) {
  const rows = await call(key, signal, 'info', 'torrents/mylist', {
    query: { bypass_cache: 'true', files: 'false' },
  })
  const row = Array.isArray(rows)
    ? rows.find((one) => hashIn(one) === hash.toLowerCase())
    : undefined
  return record(row) ? idOf(row.id) : undefined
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
const REF = /^https:\/\/torbox\.app\/(\d+)\/(\d+)$/

async function torrentState(
  key: string,
  id: string,
  signal: AbortSignal,
): Promise<EntryState> {
  const data = await call(key, signal, 'info', 'torrents/myitem', {
    query: { id, bypass_cache: 'true' },
  })
  if (!record(data)) throw malformed('info')
  const { files } = data
  const ready =
    data.download_present === true &&
    data.download_finished === true &&
    Array.isArray(files)
  return {
    isNew: !ready,
    file(source) {
      if (!ready) return undefined
      const { id: position } = chooseFile(placed(files), source)
      return { position, link: `https://torbox.app/${id}/${position}` }
    },
  }
}

/** The file of `source`: one TorBox has cached is ready at once, or nearly. */
async function whenReady(
  key: string,
  id: string,
  source: DebridSource,
  signal: AbortSignal,
) {
  for (let step = 0; step < 5; step++) {
    if (step > 0) await new Promise((resolve) => setTimeout(resolve, 500))
    const file = (await torrentState(key, id, signal)).file(source)
    if (file) return file
  }
  throw new DebridFailure('file_not_ready')
}

/** The link to the bytes. TorBox takes the key in the address it is asked at,
 * so nobody else may see that address, and a link that still has the key, or
 * leads back to it, is a failure of the whole account: any other link would
 * have it too. */
async function requestLink(
  key: string,
  { link = '', position }: ReadyFile,
  signal: AbortSignal,
) {
  const [, torrent, file] = REF.exec(link) ?? []
  if (!torrent || !file) throw noSource()
  const data = await call(key, signal, 'link', 'torrents/requestdl', {
    query: { token: key, torrent_id: torrent, file_id: file },
  })
  if (typeof data !== 'string') throw malformed('link')
  const url = directLink(data, key)
  if (!url || new URL(url).host === new URL(API).host)
    throw new DebridFailure('account_down', { diagnostic: 'link/unsafe' })
  return { url, position }
}

async function remove(key: string, { id }: Entry, signal: AbortSignal) {
  try {
    await call(key, signal, 'remove', 'torrents/controltorrent', {
      body: JSON.stringify({ torrent_id: Number(id), operation: 'delete' }),
    })
  } catch (error) {
    // Gone already.
    if (!(error instanceof DebridFailure) || error.kind !== 'entry_gone')
      throw error
  }
}

export const torBox = (key: string): DebridClient => ({
  service: 'torbox',
  account: createHash('sha256').update(key).digest('hex'),
  takes: new Set(['torrent'] as const),
  checksCache: true,
  held: async (signal, files) => cachedHashes(key, signal, await files()),
  // The Conferência do arquivo looks at nothing through TorBox yet (#3456).
  contents: async () => undefined,
  find: (hash, signal) => torrentOf(key, hash, signal),
  add: (source, signal, sending) => addCached(key, source, signal, sending),
  state: (id, signal) => torrentState(key, id, signal),
  ready: (id, source, signal) => whenReady(key, id, source, signal),
  open: (file, signal) => requestLink(key, file, signal),
  remove: (entry, signal) => remove(key, entry, signal),
})
