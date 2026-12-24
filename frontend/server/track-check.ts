// The Conferência do arquivo (#3316): before a play needs it, the server opens
// files whose Faixas nobody knows yet, best first, until one plays by itself
// on the website that asked (`self-sufficient.ts`). Real-Debrid opens only
// what the account has, so a file is added to be looked at, and what was added
// is deleted afterwards. An entry the account had is only read.
import { createHash } from 'node:crypto'
import { addons as listed } from './addons/index'
import {
  deleteEntry,
  isCheckEntry,
  leaveEntry,
  leftEntries,
  moment,
  recordEntry,
  type Entry,
} from './check-entries'
import { resource, type Addon, type Media, type Stream } from './addons/stremio'
import { directLink } from './direct-link'
import { knownTracks } from './file-tracks'
import { knownSufficient } from './known-sufficient'
import { learnTracks } from './learn-tracks'
import { afterPlays } from './play-first'
import { definiteFile, playbackFile } from './playback-file'
import {
  addToCheck,
  call,
  inspectHeld,
  patiently,
  playCandidates,
  ProviderFailure,
  readyFile,
  reason,
  unrestrict,
  type ReadyFile,
  type SourceOptions,
} from './real-debrid'
import { maySuffice, wantsSelfSufficient } from './self-sufficient'

/** Files whose tracks are looked for, and the time for all of it. */
const MAX_FILES = 5
const CHECK_MS = 20_000
const AT_ONCE = 2
/** The most Real-Debrid lists at once: a longer list is not all there. */
const FULL_LIST = 5000
const CLEANUP_MS = 30_000

type Judged = { source: Stream; fileId: string }

/** The first of `files` known to play by itself for whoever asks. */
function sufficientFile(files: readonly Judged[], options: SourceOptions) {
  const known = knownSufficient(
    files.map(({ source }) => source),
    options,
  )
  return files.find(({ source }) => known.has(source))?.fileId
}

/** Resolves when `signal` aborts. */
function aborted(signal: AbortSignal) {
  const { promise, resolve } = Promise.withResolvers<void>()
  if (signal.aborted) resolve()
  else signal.addEventListener('abort', () => resolve(), { once: true })
  return promise
}

/** What the account has under `kind`; undefined when it cannot be told in
 * full, and then nothing new can be told from it either. */
async function accountList(
  kind: Entry['kind'],
  key: string,
  signal: AbortSignal,
) {
  const path = `${kind}?limit=${FULL_LIST}`
  const { data, status } = await call(key, signal, 'info', path)
  const rows: unknown = status === 204 ? [] : data.rows
  return Array.isArray(rows) && rows.length < FULL_LIST
    ? (rows as { id?: unknown; hash?: unknown; status?: unknown }[])
    : undefined
}

/** What the account had before the check. */
type Before = {
  ids: Set<unknown>
  /** By hash, one that is downloaded if any is. */
  torrents: Map<string, string>
}

async function accountBefore(
  key: string,
  signal: AbortSignal,
): Promise<Before | undefined> {
  const [torrents, downloads] = await Promise.all([
    accountList('torrents', key, signal),
    accountList('downloads', key, signal),
  ])
  if (!torrents || !downloads) return undefined
  const held = new Map<string, string>()
  for (const { id, hash, status } of torrents) {
    const name = String(hash).toLowerCase()
    if (status === 'downloaded' || !held.has(name)) held.set(name, String(id))
  }
  return {
    ids: new Set([...torrents, ...downloads].map(({ id }) => id)),
    torrents: held,
  }
}

class Check {
  readonly #stop = new AbortController()
  readonly #signal: AbortSignal
  readonly #entries: Entry[] = []
  #waiting = 0
  /** Why Real-Debrid as a whole refused, if it did. */
  error: string | undefined
  /** Once nothing is left to find or to wait for. */
  readonly over: Promise<void>
  /** Once the account is as it was, too. */
  readonly clean: Promise<void>

  constructor(
    private readonly key: string,
    private readonly account: string,
    private readonly files: Judged[],
    private readonly options: SourceOptions,
    limit: AbortSignal,
  ) {
    this.#signal = AbortSignal.any([limit, this.#stop.signal])
    this.over = aborted(this.#signal)
    this.clean = this.#search().then(() => this.#cleanUp(this.#entries))
  }

  get running() {
    return !this.#signal.aborted
  }

  /** Waits for the end, or until `signal`: a check nobody waits for stops. */
  async join(signal: AbortSignal) {
    this.#waiting++
    await Promise.race([this.over, aborted(signal)])
    if (--this.#waiting === 0) this.#stop.abort()
  }

  async #search() {
    try {
      const left = leftEntries(this.account)
      if (!left) return
      await this.#cleanUp(left)
      if (!this.files.length) return
      await this.#turn()
      if (!this.running) return
      const before = await accountBefore(this.key, this.#signal)
      if (before) await this.#look(before)
    } catch (error) {
      if (this.running) this.error = reason(error)
    } finally {
      this.#stop.abort()
    }
  }

  /** A play of the account goes first (#3318). */
  #turn() {
    return afterPlays(this.key, this.#signal)
  }

  /** `AT_ONCE` files at a time, never more than `MAX_FILES` opened. */
  async #look(before: Before) {
    const queue = [...this.files]
    let left = MAX_FILES
    const look = async () => {
      while (left > 0) {
        await this.#turn()
        if (!this.running || left <= 0) return
        const file = queue.shift()
        if (!file) return
        left--
        if (!(await this.#checked(file, before))) left++
        else if (sufficientFile([file], this.options)) this.#stop.abort()
      }
    }
    await Promise.all(Array.from({ length: AT_ONCE }, look))
  }

  /** Whether the file opened, and so counts as checked. One that is refused or
   * not ready does not; a failure of the account ends the check. */
  async #checked(file: Judged, before: Before) {
    try {
      const opened = await this.#open(file.source, before)
      const url = opened && directLink(opened.url, this.key)
      if (!url || !definiteFile(file.source, opened.position)) return false
      const { download } = opened
      await learnTracks(
        { fileId: file.fileId, url, download },
        this.key,
        this.#signal,
      )
      return true
    } catch (error) {
      const why = reason(error)
      if (this.running && why !== 'no_source' && why !== 'preparing') {
        this.error = why
        this.#stop.abort()
      }
      return false
    }
  }

  async #open(source: Stream, before: Before) {
    const had = before.torrents.get(source.hash.toLowerCase())
    const { files, links, file } = had
      ? await inspectHeld(source, had, this.key, this.#signal)
      : await this.#added(source, before)
    if (!files || !links || !file) return undefined
    await this.#turn()
    this.#signal.throwIfAborted()
    // Not cancelled once sent, as in `addToCheck`.
    const sending = AbortSignal.timeout(10_000)
    const sent = moment()
    const opened = await unrestrict(this.key, sending, { files, links, file })
    const { download } = opened
    if (download)
      this.#record({ kind: 'downloads', id: download }, before, sent)
    return opened
  }

  /** The file in a torrent added for this. */
  async #added(source: Stream, before: Before): Promise<Partial<ReadyFile>> {
    const sent = moment()
    const id = await addToCheck(this.key, source.hash, this.#signal)
    const entry: Entry = { kind: 'torrents', id }
    if (!this.#record(entry, before, sent)) return {}
    const path = 'torrents/info/' + id
    const { data } = await call(this.key, this.#signal, 'info', path)
    // A new entry has no file selected yet. Another one was there, whatever
    // the list said.
    if (!NEW.includes(String(data.status))) {
      leaveEntry(entry)
      return {}
    }
    return readyFile(id, source, this.key, this.#signal, () =>
      isCheckEntry(entry),
    )
  }

  /** Keeps the entry, asked for at `sent`, for `#cleanUp`, if it is new to the
   * account. */
  #record(entry: Entry, before: Before, sent: number) {
    if (before.ids.has(entry.id) || !recordEntry(this.account, entry, sent))
      return false
    this.#entries.push(entry)
    return true
  }

  /** Deletes the entries. It has its own time: the check's is over. */
  async #cleanUp(entries: readonly Entry[]) {
    // Before any is marked as being deleted: a play would wait for that one.
    await afterPlays(this.key, AbortSignal.timeout(CLEANUP_MS))
    const signal = AbortSignal.timeout(CLEANUP_MS)
    const remove = async (entry: Entry) => {
      try {
        await deleteEntry(entry, () => this.#delete(entry, signal))
      } catch (error) {
        const { diagnostic, upstreamStatus } = error as ProviderFailure
        console.warn('track check: entry left', diagnostic, upstreamStatus)
      }
    }
    await Promise.all(entries.map(remove))
  }

  async #delete({ kind, id }: Entry, signal: AbortSignal) {
    try {
      await patiently(signal, () =>
        call(this.key, signal, 'remove', `${kind}/delete/${id}`),
      )
    } catch (error) {
      // Gone already.
      if (!(error instanceof ProviderFailure) || error.upstreamStatus !== 404)
        throw error
    }
  }
}

const NEW = ['magnet_conversion', 'magnet_error', 'waiting_files_selection']

/** The check of each account and title, until the account is clean. */
const checks = new Map<string, Check>()

/** The check to wait for: the one running for the title, or a new one. */
async function currentCheck(
  ref: string,
  signal: AbortSignal,
  start: () => Check,
) {
  let check = checks.get(ref)
  while (check && !check.running && !signal.aborted) {
    await Promise.race([check.clean, aborted(signal)])
    check = checks.get(ref)
  }
  if (check || signal.aborted) return check
  const started = start()
  checks.set(ref, started)
  void started.clean.finally(() => checks.delete(ref))
  return started
}

/** The files to look at: nobody knows their tracks, their id stands for one
 * file, and nothing in their name rules them out for this browser. */
function unknownFiles(files: Judged[], { capabilities = {} }: SourceOptions) {
  const known = knownTracks(files.map(({ fileId }) => fileId))
  return files.filter(
    ({ source, fileId }) =>
      !known.has(fileId) && maySuffice(source, capabilities),
  )
}

/** The file of `media` that plays by itself on the website that asks, by its
 * playback file id, or none. When none is known, files are looked at first, at
 * most `MAX_FILES` and for `CHECK_MS`, and what they show is kept for every
 * Casa. A second request for the title waits for the check already running,
 * and gets its own answer from what that one learned. */
export async function checkTracks(
  media: Media,
  key: string,
  options: SourceOptions,
  authorize: () => Promise<Response | null>,
  from: readonly Addon[] = listed,
): Promise<Response | { fileId?: string; error?: string }> {
  if (!wantsSelfSufficient(options)) return {}
  const limit = AbortSignal.timeout(CHECK_MS)
  const signal = options.signal
    ? AbortSignal.any([limit, options.signal])
    : limit
  try {
    const candidates = await playCandidates(
      media,
      key,
      { ...options, signal },
      from,
    )
    const files = candidates
      .filter(({ index }) => index !== undefined)
      .map((source) => ({ source, fileId: playbackFile(source) }))
    const denied = await authorize()
    if (denied) return denied
    const known = sufficientFile(files, options)
    if (known) return { fileId: known }
    const account = createHash('sha256').update(key).digest('hex')
    const check = await currentCheck(
      `${account} ${resource(media)}`,
      signal,
      () =>
        new Check(key, account, unknownFiles(files, options), options, limit),
    )
    await check?.join(signal)
    const fileId = sufficientFile(files, options)
    return (
      (await authorize()) ?? (fileId ? { fileId } : { error: check?.error })
    )
  } catch (error) {
    return { error: reason(error) }
  }
}
