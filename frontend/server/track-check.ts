// The Conferência do arquivo (#3316): before a play needs it, the server opens
// files whose Faixas nobody knows yet, best first, until one plays by itself
// on the website that asked (`self-sufficient.ts`). It uses all the keys of the
// Casa, or the Chave do Finder (#3456). A debrid opens only what the account
// has, so a file is added to be looked at, and what was added is deleted
// afterwards. An entry the account had is only read. The app asks for one too, as
// a title's page opens, and looks for something else (`look-ahead.ts`).
import { addons as listed } from './addons/index'
import {
  isCheckEntry,
  leftEntries,
  moment,
  recordEntry,
  type Entry,
} from './check-entries'
import { resource, type Addon, type Media, type Stream } from './addons/stremio'
import {
  contentsTook,
  filesAhead,
  keepOpened,
  listTook,
  mayList,
  mayTakeFile,
  serves,
} from './look-ahead'
import { isDirect } from './direct-http'
import { isUnstated, tracksByFile } from './heard-audio'
import { knownSufficient } from './known-sufficient'
import { learnTracks } from './learn-tracks'
import { afterPlays } from './play-first'
import { definiteFile, playbackFile } from './playback-file'
import {
  reason,
  type AccountContents,
  type DebridClient,
  type DebridFailureKind,
  type ReadyFile,
} from './debrid-client'
import { clientsOf, type DebridAccesses } from './debrid-clients'
import {
  addProven,
  inspectHeld,
  isNewEntry,
  readyFile,
  removeAdded,
  torrentsNow,
  turnToCheck,
  unlessRefused,
} from './debrid-files'
import { playCandidates, type SourceOptions } from './debrid-playback'
import { asRanked, type PlayKey } from './held-files'
import { KeyFailed, throughPool } from './key-pool'
import { maySuffice, wantsSelfSufficient } from './self-sufficient'
import { takes, type Ranking } from './sources'

/** Files whose tracks are looked for, and the time for all of it. */
const MAX_FILES = 5
const CHECK_MS = 20_000
/** Files a check looks at side by side, over all its keys (#5015). */
const AT_ONCE = 4
const CLEANUP_MS = 30_000

/** What one request may spend, over all the keys it goes through. */
export type CheckLimits = { files: number; time: AbortSignal }
export const checkLimits = (): CheckLimits => ({
  files: MAX_FILES,
  time: AbortSignal.timeout(CHECK_MS),
})

export type CheckOptions = SourceOptions & {
  /** The keys the page needs a check for. */
  keys?: Ranking['keys']
  limits?: CheckLimits
  /** The app asks, as a title's page opens (#5015). */
  lookAhead?: boolean
  /** Told once when a check this request started looks at its first file
   * through `client`. */
  looks?: (client: DebridClient) => void
}

type Judged = { source: Stream; fileId: string }
/** A file in a check, and the keys that did not open it. */
type Waiting = Judged & {
  missed: Set<DebridClient>
  taken: boolean
  /** It opened, and its tracks were read if they could be. */
  opened: boolean
  /** Tells the budget of a look that the service did not even add it. */
  notAdded?: () => void
}

/** What a check looks for. */
type Goal = {
  /** The file that is known to be it before any is looked at. */
  known: () => string | undefined
  /** The files to look at, best first. */
  toLook: () => readonly Judged[]
  /** Whether the check may end, once a look at `file` did. */
  ends: (file: Judged, files: Files) => boolean
  /** The file to answer, with what is known by then. */
  found: () => string | undefined
  /** It comes before any tap, so it keeps to what the account may spend. */
  ahead: boolean
}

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

/** Whether a look through the account could learn the tracks: without a list
 * of the service's, only the start of a Matroska file says them. */
const mayLearn = (client: DebridClient, { source }: Judged) =>
  client.tracks !== undefined ||
  !/\.(?:mp4|m4v|mov|avi)$/i.test(source.filename ?? '')

/** The files of a check, best first, each for one key at a time. */
class Files {
  readonly #files: Waiting[]
  readonly #working: Set<DebridClient>
  /** Looks that may still take a file or give one back. */
  #busy: number
  /** The others, until something changes. */
  #waiting = 0
  /** Files being looked at now. */
  #looking = 0
  #changed = Promise.withResolvers<void>()

  constructor(
    files: readonly Judged[],
    private readonly keys: readonly PlayKey[],
    clients: readonly DebridClient[],
    private readonly limits: CheckLimits,
    private readonly ahead: boolean,
    /** Called once no key has anything left to look at. */
    private readonly done: () => void,
  ) {
    this.#files = files.map((file) => ({
      ...file,
      missed: new Set(),
      taken: false,
      opened: false,
    }))
    this.#working = new Set(clients)
    this.#busy = clients.length * AT_ONCE
  }

  get empty() {
    return this.#files.length === 0
  }

  /** The kinds of source among them. */
  get kinds() {
    return new Set(this.#files.map(({ source }) => source.kind ?? 'torrent'))
  }

  #keyOf(client: DebridClient) {
    return this.keys.find((one) => one.client === client)
  }

  #mayOpen(client: DebridClient, file: Waiting) {
    const key = this.#keyOf(client)
    return (
      key !== undefined &&
      takes(key, file.source) &&
      !file.missed.has(client) &&
      mayLearn(client, file)
    )
  }

  #holds(client: DebridClient, { source }: Judged) {
    return this.#keyOf(client)?.held?.has(source.hash) === true
  }

  /** The keys that hold a file open it. Only one that none of them does is
   * added to an account to see whether its service has it. */
  #isFor(client: DebridClient, file: Waiting) {
    if (file.taken || !this.#mayOpen(client, file)) return false
    if (this.#holds(client, file)) return true
    if (client.checksCache) return false
    return ![...this.#working].some(
      (other) => this.#mayOpen(other, file) && this.#holds(other, file),
    )
  }

  #take(client: DebridClient) {
    if (this.limits.files <= 0 || this.#looking >= AT_ONCE) return undefined
    const file = this.#files.find((one) => this.#isFor(client, one))
    if (!file) return undefined
    if (this.ahead) {
      file.notAdded = mayTakeFile(client)
      if (!file.notAdded) return undefined
    }
    this.limits.files--
    this.#looking++
    file.taken = true
    return file
  }

  /** They count as busy from now, and not once each one goes on: the last
   * busy one may stop before that. */
  #wake() {
    this.#busy += this.#waiting
    this.#waiting = 0
    this.#changed.resolve()
    this.#changed = Promise.withResolvers()
  }

  /** The next file for the key, once no play uses its account (#3318). One
   * with none waits for what the other looks give back. */
  async next(client: DebridClient, signal: AbortSignal) {
    for (;;) {
      await afterPlays(client.account, signal)
      if (signal.aborted) return undefined
      const file = this.#take(client)
      if (file) return file
      const { promise } = this.#changed
      this.#waiting++
      this.stopped()
      await Promise.race([promise, aborted(signal)])
    }
  }

  /** The file did not open through the key: it takes no place among the
   * `MAX_FILES`, and another key may have it. */
  giveBack(client: DebridClient, file: Waiting) {
    file.missed.add(client)
    file.taken = false
    this.limits.files++
    this.#looking--
    this.#wake()
  }

  /** The file opened: another one may be looked at in its place. */
  checked(file: Waiting) {
    file.opened = true
    this.#looking--
    this.#wake()
  }

  /** Whether one that `serves` is there, and no better one is still being
   * looked at: a play would begin with that one. */
  leads(serves: (file: Judged) => boolean) {
    const first = this.#files.find(
      (file) => (file.taken && !file.opened) || serves(file),
    )
    return first !== undefined && serves(first)
  }

  /** The key takes part no more. */
  leave(client: DebridClient) {
    this.#working.delete(client)
    this.#wake()
  }

  /** A look has nothing to do, for now or for good. */
  stopped() {
    if (--this.#busy === 0) this.done()
  }
}

/** What the keys of a check share. */
type Shared = {
  files: Files
  options: CheckOptions
  goal: Goal
  signal: AbortSignal
  /** What the check looks for was found. */
  found: () => void
  failed: (failure: KeyFailed) => void
}

/** The part of a check that goes through one key. */
class KeyCheck {
  readonly #left = new AbortController()
  readonly #signal: AbortSignal
  readonly #entries: Entry[] = []
  /** What ends the turn at each torrent, once the account is as it was. */
  readonly #turns: (() => void)[] = []
  #before: AccountContents | undefined
  #looked = false
  /** The file that each torrent was added for. */
  readonly #sources = new Map<string, Stream>()

  constructor(
    private readonly client: DebridClient,
    private readonly shared: Shared,
  ) {
    this.#signal = AbortSignal.any([shared.signal, this.#left.signal])
  }

  /** Looks at files until none is left for it, and leaves the account as it
   * was. */
  async run() {
    try {
      if (!(await this.#prepared())) this.#leave()
    } catch (error) {
      this.#fail(error)
    }
    await Promise.all(Array.from({ length: AT_ONCE }, () => this.#look()))
    // The clean up waits for the plays, and one of them may wait for these: it goes
    // on with the entry that this added.
    for (const end of this.#turns) end()
    await this.#cleanUp(this.#entries)
  }

  /** Whether files may be added: what an earlier check left is gone, and what
   * the account has is known in full. */
  async #prepared() {
    const { client } = this
    const left = leftEntries(client.account)
    if (!left) return false
    await this.#cleanUp(left)
    if (this.shared.files.empty) return true
    await this.#turn()
    if (this.#signal.aborted) return true
    if (this.shared.goal.ahead && !mayList(client)) return false
    this.#before = await client.contents(this.#signal, this.shared.files.kinds)
    if (this.shared.goal.ahead) contentsTook(client, this.#before?.requests)
    // A store that failed was logged by `leftEntries`.
    if (!this.#before)
      console.warn('track check: account not listed in full:', client.service)
    return this.#before !== undefined
  }

  #leave() {
    this.#left.abort()
    this.shared.files.leave(this.client)
  }

  #fail(error: unknown) {
    if (this.#signal.aborted) return
    this.shared.failed(new KeyFailed(this.client, error, false))
    this.#leave()
  }

  /** A play that uses the account goes first (#3318). */
  #turn() {
    return afterPlays(this.client.account, this.#signal)
  }

  async #look() {
    const { files, options, goal, found } = this.shared
    for (;;) {
      const file = await files.next(this.client, this.#signal)
      if (!file || !this.#before) break
      if (!this.#looked) options.looks?.(this.client)
      this.#looked = true
      if (await this.#checked(file, this.#before)) files.checked(file)
      else files.giveBack(this.client, file)
      if (goal.ends(file, files)) found()
    }
    files.stopped()
  }

  /** Whether the file opened, and so counts as checked. One that is refused or
   * not ready does not; a failure of the account ends its part. */
  async #checked(file: Waiting, before: AccountContents) {
    try {
      const opened = await unlessRefused(this.client, file.source, () =>
        this.#open(file, before),
      )
      if (!opened?.url) return false
      const fileIds = definiteFile(file.source, opened)
      // Nobody can tell which file of a pack it is, through any key.
      if (!fileIds) return file.source.index === undefined
      const { url, download } = opened
      await learnTracks({ fileIds, url, download }, this.client, this.#signal)
      keepOpened(this.client, file.source)
      return true
    } catch (error) {
      if (!['no_source', 'preparing'].includes(reason(error))) this.#fail(error)
      return false
    }
  }

  async #open(file: Waiting, before: AccountContents) {
    const { source } = file
    const had = before.entries.get(source.hash.toLowerCase())
    const ready = had
      ? await inspectHeld(this.client, source, had, this.#signal)
      : await this.#added(file)
    if (!ready) return undefined
    await this.#turn()
    this.#signal.throwIfAborted()
    // Not cancelled once sent, as in `addToCheck`.
    const sending = AbortSignal.timeout(10_000)
    const sent = moment()
    const opened = await this.client.open(ready, sending)
    const { download } = opened
    if (download) {
      const entry: Entry = { kind: 'downloads', id: download }
      if (this.#isRecorded(entry, before, sent)) this.#entries.push(entry)
    }
    return opened
  }

  /** The file in an entry added for this. */
  async #added({ source, notAdded }: Waiting): Promise<ReadyFile | undefined> {
    const end = await turnToCheck(this.client, source, this.#signal)
    if (!end) return undefined
    this.#turns.push(end)
    const added = await addProven(this.client, source, this.#signal, () =>
      this.#list(),
    ).catch((error: unknown) => {
      notAdded?.()
      throw error
    })
    if (!added?.ours) return undefined
    const { entry, shared } = added
    const { id } = entry
    this.#sources.set(id, source)
    // One that is not new was there, whatever the list said. What a service
    // has cached is ready as soon as it is added, and tells nothing: that one
    // says when the account had it (`existed`).
    const fresh = shared ?? this.client.checksCache
    if (!fresh && !(await isNewEntry(this.client, entry))) return undefined
    this.#entries.push(entry)
    return readyFile(this.client, id, source, this.#signal, {
      mayPrepare: () => isCheckEntry(entry),
      // What a play would wait for is no file to begin with.
      atOnce: this.client.cachedOnly ?? this.shared.goal.ahead,
    })
  }

  /** The whole list of the account, read before each add. With none the page
   * look, which nobody asked for, asks this key for nothing more. */
  async #list() {
    const { ahead } = this.shared.goal
    const all = await torrentsNow(this.client, this.#signal)
    if (ahead && all) listTook(this.client, all.requests)
    if (ahead && !all) this.#leave()
    return all
  }

  /** Keeps the entry, asked for at `sent`, on the record, if the account's list
   * does not have it. */
  #isRecorded(entry: Entry, before: AccountContents, sent: number) {
    return (
      !before.ids.has(entry.id) && recordEntry(this.client.account, entry, sent)
    )
  }

  /** Deletes the entries. It has its own time: the check's is over. */
  async #cleanUp(entries: readonly Entry[]) {
    // Before any is marked as being deleted: a play would wait for that one.
    await afterPlays(this.client.account, AbortSignal.timeout(CLEANUP_MS))
    const signal = AbortSignal.timeout(CLEANUP_MS)
    await Promise.all(
      entries.map(async (entry) => {
        const source = this.#sources.get(entry.id)
        // The next look at the torrent begins once it is gone.
        const end =
          source &&
          (await turnToCheck(this.client, source, signal).catch(
            () => undefined,
          ))
        await removeAdded(this.client, entry, signal, 'track check')
        end?.()
      }),
    )
  }
}

class Check {
  readonly #stop = new AbortController()
  readonly #signal: AbortSignal
  #waiting = 0
  /** The keys whose account failed as a whole. */
  readonly failed: KeyFailed[] = []
  /** Once nothing is left to find or to wait for. */
  readonly over: Promise<void>
  /** Once the accounts are as they were, too. */
  readonly clean: Promise<unknown>

  constructor(
    clients: readonly DebridClient[],
    keys: readonly PlayKey[],
    options: CheckOptions & { limits: CheckLimits },
    goal: Goal,
  ) {
    const { limits } = options
    const stop = () => this.#stop.abort()
    this.#signal = AbortSignal.any([limits.time, this.#stop.signal])
    this.over = aborted(this.#signal)
    const shared: Shared = {
      files: new Files(goal.toLook(), keys, clients, limits, goal.ahead, stop),
      options,
      goal,
      signal: this.#signal,
      found: stop,
      failed: (failure) => this.failed.push(failure),
    }
    this.clean = Promise.all(
      clients.map((client) => new KeyCheck(client, shared).run()),
    )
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
}

/** The check of each set of accounts and title, until those are clean. */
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

/** The files to look at: nobody knows their tracks, and nothing in their name
 * rules them out for this browser. */
function unknownFiles(files: Judged[], { capabilities = {} }: SourceOptions) {
  const known = tracksByFile(files.map(({ source }) => source))
  const unknown = files.filter(
    ({ source }) => !known.has(source) && maySuffice(source, capabilities),
  )
  // Few are looked at: the ones that name a language are the likely ones.
  return [
    ...unknown.filter(({ source }) => !isUnstated(source)),
    ...unknown.filter(({ source }) => isUnstated(source)),
  ]
}

type Candidates = Awaited<ReturnType<typeof playCandidates>>

/** What to look for through the keys that whoever watches may use. */
type GoalOf = (clients: readonly DebridClient[]) => Goal

/** The website looks for a file that plays by itself in the browser. */
function aloneGoal(
  compatible: Candidates['compatible'],
  options: SourceOptions,
): GoalOf {
  const files = compatible
    .filter((source) => !isDirect(source))
    .map((source) => ({ source, fileId: playbackFile(source) }))
  const found = () => sufficientFile(files, options)
  return () => ({
    known: found,
    toLook: () => unknownFiles(files, options),
    ends: (file) => sufficientFile([file], options) !== undefined,
    found,
    ahead: false,
  })
}

/** The app, for one that the next play may begin with (#5015). */
function aheadGoal(
  candidates: Pick<Candidates, 'compatible' | 'ranking'>,
  options: SourceOptions,
): GoalOf {
  const files = filesAhead(candidates, options)
  return (clients) => {
    const good = ({ source }: Judged) => serves(source, clients, options)
    return {
      known: () => files.slice(0, 1).find(good)?.fileId,
      toLook: () => {
        const known = files.findIndex(good)
        return known < 0 ? files : files.slice(0, known)
      },
      ends: (_, looked) => looked.leads(good),
      found: () => files.find(good)?.fileId,
      ahead: true,
    }
  }
}

/** Which keys failed in the check, as this request knows them: whoever joined
 * it has clients of its own. Each rests. Throws the last when none is left to
 * find a file. */
function withoutFailed(
  { failed }: Check,
  clients: readonly DebridClient[],
  leave: (failure: KeyFailed) => void,
  found: boolean,
) {
  const mine = failed.flatMap(({ client: { account }, failure }) =>
    clients
      .filter((client) => client.account === account)
      .map((client) => new KeyFailed(client, failure, false)),
  )
  const last = !found && mine.length === clients.length ? mine.pop() : undefined
  for (const one of mine) leave(one)
  if (last) throw last
}

type Authorize = (client?: DebridClient) => Promise<Response | null>
type Found = { fileId?: string }

/** The check of `media` through the keys that work. */
async function checkThrough(
  media: Media,
  usable: readonly DebridClient[],
  options: CheckOptions & { limits: CheckLimits; signal: AbortSignal },
  authorize: Authorize,
  from: readonly Addon[],
  leave: (failure: KeyFailed) => void,
): Promise<Response | Found> {
  const { signal, lookAhead } = options
  const { compatible, ranking, keys } = await playCandidates(
    media,
    usable,
    options,
    from,
  )
  const goalOf = lookAhead
    ? aheadGoal({ compatible, ranking }, options)
    : aloneGoal(compatible, options)
  // Only now: who watches may have left while the addons answered.
  const denied = await Promise.all(usable.map((client) => authorize(client)))
  const clients = usable.filter((_, i) => !denied[i])
  if (!clients.length) return denied[0]!
  const goal = goalOf(clients)
  const known = goal.known()
  if (known) return { fileId: known }
  const accounts = clients.map(({ service, account }) => service + account)
  const check = await currentCheck(
    // The two look for different files: neither may end the other's.
    `${accounts.sort().join(' ')} ${resource(media)}${lookAhead ? ' ahead' : ''}`,
    signal,
    () => new Check(clients, keys, options, goal),
  )
  await check?.join(signal)
  const fileId = goal.found()
  const refused = await authorize()
  if (refused) return refused
  if (check) withoutFailed(check, clients, leave, fileId !== undefined)
  return { fileId }
}

/** The file of `media` that plays by itself on the website that asks, by its
 * playback file id, or none; with `lookAhead`, the one the app's next play may begin
 * with. When none is known, files are looked at first
 * through all of `accesses`, at most `MAX_FILES` and for `CHECK_MS`, and what
 * they show is kept for every Casa. A second request for the title waits for
 * the check already running, and gets its own answer from what that one
 * learned. */
export async function checkTracks(
  media: Media,
  accesses: DebridAccesses,
  asked: CheckOptions,
  authorize: Authorize,
  from: readonly Addon[] = listed,
): Promise<
  Response | (Found & { error?: string; failure?: DebridFailureKind })
> {
  // With the Extensão, only the keys whose links it does not read.
  const clients = clientsOf(accesses).filter(
    (client) =>
      asked.lookAhead ||
      wantsSelfSufficient({ ...asked, keys: [asRanked(client)] }),
  )
  if (!clients.length) return {}
  const options = { ...asked, keys: clients.map((client) => asRanked(client)) }
  const { limits = checkLimits() } = options
  const signal = options.signal
    ? AbortSignal.any([limits.time, options.signal])
    : limits.time
  const checked = await throughPool(clients, options.signal, (usable, leave) =>
    checkThrough(
      media,
      usable,
      { ...options, limits, signal },
      authorize,
      from,
      leave,
    ),
  )
  return 'answer' in checked
    ? checked.answer
    : { error: reason(checked.error), failure: checked.failure }
}
