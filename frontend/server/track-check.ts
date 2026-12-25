// The Conferência do arquivo (#3316): before a play needs it, the server opens
// files whose Faixas nobody knows yet, best first, until one plays by itself
// on the website that asked (`self-sufficient.ts`). A debrid opens only
// what the account has, so a file is added to be looked at, and what was added
// is deleted afterwards. An entry the account had is only read.
import { addons as listed } from './addons/index'
import {
  isCheckEntry,
  leaveEntry,
  leftEntries,
  moment,
  recordEntry,
  type Entry,
} from './check-entries'
import { resource, type Addon, type Media, type Stream } from './addons/stremio'
import { knownTracks } from './file-tracks'
import { knownSufficient } from './known-sufficient'
import { learnTracks } from './learn-tracks'
import { afterPlays } from './play-first'
import { keyFailed } from './key-rests'
import { definiteFile, playbackFile } from './playback-file'
import {
  reason,
  type AccountContents,
  type DebridClient,
  type DebridFailureKind,
  type ReadyFile,
} from './debrid-client'
import { clientOf, type DebridAccess } from './debrid-clients'
import { addToCheck, inspectHeld, removeAdded } from './debrid-files'
import { playCandidates, type SourceOptions } from './debrid-playback'
import { maySuffice, wantsSelfSufficient } from './self-sufficient'

/** Files whose tracks are looked for, and the time for all of it. */
const MAX_FILES = 5
const CHECK_MS = 20_000
const AT_ONCE = 2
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

class Check {
  readonly #stop = new AbortController()
  readonly #signal: AbortSignal
  readonly #entries: Entry[] = []
  #waiting = 0
  /** Why the account as a whole refused, if it did. */
  error: string | undefined
  /** How it did, when that says something of its key (#3451). */
  failure: DebridFailureKind | undefined
  /** Once nothing is left to find or to wait for. */
  readonly over: Promise<void>
  /** Once the account is as it was, too. */
  readonly clean: Promise<void>

  constructor(
    private readonly client: DebridClient,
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
      const left = leftEntries(this.client.account)
      if (!left) return
      await this.#cleanUp(left)
      if (!this.files.length) return
      await this.#turn()
      if (!this.running) return
      const before = await this.client.contents(this.#signal)
      if (before) await this.#look(before)
    } catch (error) {
      if (this.running) this.#refused(error)
    } finally {
      this.#stop.abort()
    }
  }

  #refused(error: unknown) {
    this.error = reason(error)
    this.failure = keyFailed(this.client, error)
  }

  /** A play of the account goes first (#3318). */
  #turn() {
    return afterPlays(this.client.account, this.#signal)
  }

  /** `AT_ONCE` files at a time, never more than `MAX_FILES` opened. */
  async #look(before: AccountContents) {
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
  async #checked(file: Judged, before: AccountContents) {
    try {
      const opened = await this.#open(file.source, before)
      if (!opened?.url || !definiteFile(file.source, opened.position))
        return false
      const { url, download } = opened
      await learnTracks(
        { fileId: file.fileId, url, download },
        this.client,
        this.#signal,
      )
      return true
    } catch (error) {
      const why = reason(error)
      if (this.running && why !== 'no_source' && why !== 'preparing') {
        this.#refused(error)
        this.#stop.abort()
      }
      return false
    }
  }

  async #open(source: Stream, before: AccountContents) {
    const had = before.torrents.get(source.hash.toLowerCase())
    const file = had
      ? await inspectHeld(this.client, source, had, this.#signal)
      : await this.#added(source, before)
    if (!file) return undefined
    await this.#turn()
    this.#signal.throwIfAborted()
    // Not cancelled once sent, as in `addToCheck`.
    const sending = AbortSignal.timeout(10_000)
    const sent = moment()
    const opened = await this.client.open(file, sending)
    const { download } = opened
    if (download)
      this.#record({ kind: 'downloads', id: download }, before, sent)
    return opened
  }

  /** The file in a torrent added for this. */
  async #added(
    source: Stream,
    before: AccountContents,
  ): Promise<ReadyFile | undefined> {
    const sent = moment()
    const id = await addToCheck(this.client, source, this.#signal)
    const entry: Entry = { kind: 'torrents', id }
    if (!this.#record(entry, before, sent)) return undefined
    // One that is not new was there, whatever the list said.
    if (!(await this.client.state(id, this.#signal)).isNew) {
      leaveEntry(entry)
      return undefined
    }
    return this.client.ready(id, source, this.#signal, {
      mayPrepare: () => isCheckEntry(entry),
      atOnce: this.client.cachedOnly,
    })
  }

  /** Keeps the entry, asked for at `sent`, for `#cleanUp`, if it is new to the
   * account. */
  #record(entry: Entry, before: AccountContents, sent: number) {
    if (
      before.ids.has(entry.id) ||
      !recordEntry(this.client.account, entry, sent)
    )
      return false
    this.#entries.push(entry)
    return true
  }

  /** Deletes the entries. It has its own time: the check's is over. */
  async #cleanUp(entries: readonly Entry[]) {
    // Before any is marked as being deleted: a play would wait for that one.
    await afterPlays(this.client.account, AbortSignal.timeout(CLEANUP_MS))
    const signal = AbortSignal.timeout(CLEANUP_MS)
    await Promise.all(
      entries.map((entry) =>
        removeAdded(this.client, entry, signal, 'track check'),
      ),
    )
  }
}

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
  access: DebridAccess,
  options: SourceOptions,
  authorize: () => Promise<Response | null>,
  from: readonly Addon[] = listed,
): Promise<
  Response | { fileId?: string; error?: string; failure?: DebridFailureKind }
> {
  if (!wantsSelfSufficient(options)) return {}
  const limit = AbortSignal.timeout(CHECK_MS)
  const signal = options.signal
    ? AbortSignal.any([limit, options.signal])
    : limit
  const client = clientOf(access)
  try {
    const candidates = await playCandidates(
      media,
      client,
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
    const check = await currentCheck(
      `${client.account} ${resource(media)}`,
      signal,
      () => new Check(client, unknownFiles(files, options), options, limit),
    )
    await check?.join(signal)
    const fileId = sufficientFile(files, options)
    return (
      (await authorize()) ??
      (fileId ? { fileId } : { error: check?.error, failure: check?.failure })
    )
  } catch (error) {
    return {
      error: reason(error),
      failure: keyFailed(client, error, options.signal),
    }
  }
}
