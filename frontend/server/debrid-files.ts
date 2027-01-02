// How a play and a Conferência do arquivo use a debrid account, whatever the
// service: what is asked once, what is remembered, and which entries of a
// check a play takes for the Casa (#3316).
import { listTime, type ListTime } from './list-time'
import {
  deleteEntry,
  isCheckEntry,
  isDeleted,
  leaveEntry,
  moment,
  ofCheck,
  recordEntry,
  takeEntry,
  takeTurn,
  type Entry,
  stillOurs,
} from './check-entries'
import {
  DebridFailure,
  entryGone,
  fail,
  noSource,
  notReady,
  patiently,
  refusedFile,
  rejectedAdd,
  type AccountContents,
  type DebridClient,
  type DebridSource,
  type OpenedFile,
  type ReadyFile,
} from './debrid-client'
import type { FileTracks } from './file-tracks'
import { isFollowed } from './preparation'
import { playbackFile } from './playback-file'
import { addedFor, addsFor, inLook, isAdded, joinLook } from './shared-look'

type Job = {
  expires: number
  id: Promise<string>
  signal: AbortSignal
  /** Whether a file may be chosen in the entry by who did not press Play. */
  mayChoose: () => Promise<boolean>
}
const JOB_MS = 3600000
const jobs = new Map<string, Job>()
const REFUSAL_MS = 6 * 3600000
/** What a service refused as restricted or rejected on add: a torrent it does
 * not add, by account and hash, or one file, by its index too. Asking again
 * gets the same answer and spends the rate limit (#2697, #4049). */
const refusals = new Map<string, { expires: number; error: DebridFailure }>()

function rememberRefusal(refs: readonly string[], error: unknown) {
  if (!refusedFile(error) && !rejectedAdd(error)) return
  const now = Date.now()
  for (const [id, r] of refusals) if (r.expires <= now) refusals.delete(id)
  for (const ref of refs)
    if (refusals.size < 4096)
      refusals.set(ref, { expires: now + REFUSAL_MS, error })
}
const torrentOf = ({ account }: DebridClient, { hash }: DebridSource) =>
  account + ':' + hash
const fileOf = (client: DebridClient, source: DebridSource) =>
  torrentOf(client, source) +
  ':' +
  (source.uncertainFile ? playbackFile(source) : String(source.index))

/** The torrents seen to have a single video, by hash, newest last. */
const singles = new Set<string>()
const MOST_SINGLES = 5000

/** `file`, of `source`, once it is noted whether its torrent has another. */
function noted<File extends ReadyFile | undefined>(
  { hash }: DebridSource,
  file: File,
) {
  if (!file?.onlyVideo) return file
  singles.delete(hash)
  singles.add(hash)
  if (singles.size > MOST_SINGLES)
    singles.delete(singles.values().next().value!)
  return file
}

/** The file of `source` in an entry, once the service has it ready. */
export const readyFile = async (
  client: DebridClient,
  ...asked: Parameters<DebridClient['ready']>
) => noted(asked[1], await client.ready(...asked))

/** The names a refused file is kept by, and the ones it is looked up by. An
 * addon that does not say the file's place names it, and two such episodes of
 * a torrent are two files; the same file may come with its place from another
 * addon (#4670). Two files with places are told apart by those alone. */
function refusalRefs(client: DebridClient, source: DebridSource) {
  const { index, filename } = source
  const torrent = torrentOf(client, source)
  if (source.uncertainFile) {
    const file = fileOf(client, source)
    return { keep: [file], find: [torrent, file] }
  }
  const named = (how: string) => JSON.stringify([torrent, how, filename])
  const placed = index !== undefined
  const file = placed ? [fileOf(client, source)] : []
  const only = singles.has(source.hash) ? [torrent + ':only'] : []
  return {
    keep: [...only, ...file, named(placed ? 'placed' : 'unplaced')],
    find: [
      torrent,
      ...only,
      ...file,
      ...(placed && filename === undefined ? [] : [named('unplaced')]),
      ...(placed ? [] : [named('placed')]),
    ],
  }
}

/** The refusal of the file, or of its torrent, that the account remembers. */
function refusalOf(client: DebridClient, source: DebridSource) {
  const now = Date.now()
  return refusalRefs(client, source)
    .find.map((ref) => refusals.get(ref))
    .find((refusal) => refusal && refusal.expires > now)
}
export const refusedLately = (client: DebridClient, source: DebridSource) =>
  refusalOf(client, source) !== undefined

/** What `open` got of the file, unless the account refused it lately. */
export async function unlessRefused<A>(
  client: DebridClient,
  source: DebridSource,
  open: () => Promise<A>,
) {
  const refusal = refusalOf(client, source)
  if (refusal) throw refusal.error
  try {
    return await open()
  } catch (error) {
    rememberRefusal(
      rejectedAdd(error)
        ? [torrentOf(client, source)]
        : refusalRefs(client, source).keep,
      error,
    )
    throw error
  }
}

/** What `make` got from the service, for a play. When it is an entry a check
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

/** Adds a source for a play, for the service to fetch if `fetches`. It does not
 * wait when the service asks for fewer requests. */
const addOnce = (
  client: DebridClient,
  source: DebridSource,
  signal: AbortSignal,
  fetches = false,
) =>
  forPlay(
    'torrents',
    () =>
      fetches && client.fetch
        ? client.fetch(source, signal)
        : client.add(source, signal).then(({ id }) => id),
    (id) => id,
  )

/** Adds a source only to look at a file of it (#3316). Once sent, the request
 * is not cancelled: the service could add an entry nobody has the id of. */
async function addToCheck(
  client: DebridClient,
  source: DebridSource,
  signal: AbortSignal,
) {
  const torrent = torrentOf(client, source)
  const refusal = refusalOf(client, source)
  if (refusal) throw refusal.error
  signal.throwIfAborted()
  try {
    return await patiently(signal, () =>
      client.add(source, AbortSignal.timeout(10_000)),
    )
  } catch (error) {
    rememberRefusal([torrent], error)
    throw error
  }
}

/** The entry that an earlier request added, with what to do when it is gone;
 * none when that request gave up and the service said nothing: this one goes
 * on by itself (#4673). */
async function joined(
  ref: string,
  active: Job,
  signal: AbortSignal,
  pressed: boolean,
) {
  try {
    return {
      id: await active.id,
      // Another play may have added it again already.
      forget: () => void (jobs.get(ref) === active && jobs.delete(ref)),
    }
  } catch (error) {
    // What she pressed needs no list.
    if (pressed && isUnlisted(error)) return undefined
    if (!active.signal.aborted || signal.aborted) throw error
    return undefined
  }
}

/** The entry of a source added for a play, added once for all that ask. One
 * that an earlier request added comes with what to do when it is gone. */
async function job(
  client: DebridClient,
  source: DebridSource,
  signal: AbortSignal,
  fetches: boolean,
  pressed: boolean,
  lists: ListTime,
): Promise<{
  id: string
  mayChoose: () => Promise<boolean>
  forget?: () => void
}> {
  const torrent = torrentOf(client, source)
  // What is fetched is the whole torrent, whichever of its files is asked for.
  const ref = fetches ? torrent : fileOf(client, source)
  const now = Date.now()
  for (const [id, j] of jobs) if (j.expires <= now) jobs.delete(id)
  const active = jobs.get(ref)
  if (active) {
    // It may take longer than that, and is not to be added again.
    active.expires = now + JOB_MS
    const entry = await joined(ref, active, signal, pressed)
    return entry
      ? { ...entry, mayChoose: active.mayChoose }
      : job(client, source, signal, fetches, pressed, lists)
  }
  if (jobs.size >= 1024) fail('provider_unavailable')
  // Only what she pressed is added with no look at what the account has.
  const added = pressed
    ? addOnce(client, source, signal, fetches).then((id) => ({
        id,
        ours: true,
      }))
    : addBeside(client, source, signal, fetches, lists)
  const id = added.then((entry) => entry.id)
  const mayChoose = async () => (await added).ours
  jobs.set(ref, { id, signal, mayChoose, expires: now + JOB_MS })
  try {
    return { id: await id, mayChoose }
  } catch (error) {
    jobs.delete(ref)
    rememberRefusal([torrent], error)
    throw error
  }
}

/** Adds a source for a play that nobody pressed: only once the whole list of the
 * account came, and nothing without it, as for a check (`addProven`). Its answer
 * may be an entry that was there, which is used as it is. `ours`: whether a file
 * may be chosen in it. The account may have the torrent in another entry too, which
 * did not play (`openFile`), and is left alone. */
async function addBeside(
  client: DebridClient,
  source: DebridSource,
  signal: AbortSignal,
  fetches: boolean,
  lists: ListTime,
) {
  // The others say in the answer that the account had it.
  if (!client.torrents)
    return { id: await addOnce(client, source, signal, fetches), ours: true }
  const before = await lists.read(client.account, signal, (until) =>
    listToAdd(client, until),
  )
  if (!before) throw unlisted()
  signal.throwIfAborted()
  const id = await addOnce(client, source, signal, fetches)
  return { id, ours: !before.ids.has(id) }
}

const UNLISTED = 'torrents/not whole'
/** The file was not added for want of the list: nothing refused it, and it has no
 * other turn in this play. */
const unlisted = () =>
  new DebridFailure('file_stalled', { diagnostic: UNLISTED })
export const isUnlisted = (error: unknown) =>
  error instanceof DebridFailure && error.diagnostic === UNLISTED

/** The list before an add. One that fails is as one that says nothing, and what is
 * asked next tells an outage; but a key that the service refuses opens no other file
 * either. */
async function listToAdd(client: DebridClient, until: AbortSignal) {
  try {
    const all = await client.torrents?.(until)
    if (!all) console.warn('debrid add: list not whole', client.service)
    return all && withoutDeleted(all)
  } catch (error) {
    const kind = error instanceof DebridFailure ? error.kind : 'unknown'
    if (['account_refused', 'account_no_premium'].includes(kind)) throw error
    const why = until.aborted ? 'time over' : kind
    console.warn('debrid add: no list', client.service, why)
    return undefined
  }
}

/** Whether an account downloads the file already: this server asked for it, or
 * the account has it so, as after a restart. A play goes on with that one. */
export async function isGoing(
  client: DebridClient,
  source: DebridSource,
  signal: AbortSignal,
) {
  const ref = client.fetch ? torrentOf(client, source) : fileOf(client, source)
  if (jobs.has(ref)) return true
  const id = await client.going?.(source, signal).catch((error: unknown) => {
    // It is only not known, and the play goes on by itself.
    const why = error instanceof DebridFailure ? error.kind : 'unknown'
    console.warn('debrid download not looked for', client.service, why)
    return undefined
  })
  if (id === undefined || jobs.has(ref)) return id !== undefined
  jobs.set(ref, {
    id: Promise.resolve(id),
    signal,
    // Somebody chose the file in it.
    mayChoose: async () => false,
    expires: Date.now() + JOB_MS,
  })
  return true
}

/** Opens a ready file for a play, unless the link behind it is one of those
 * `attempted`. */
export async function openReady(
  client: DebridClient,
  signal: AbortSignal,
  ready: ReadyFile,
  attempted: Set<string>,
) {
  const { link } = ready
  if (link === undefined) return fail('no_source')
  const linkId = playbackFile({ url: link })
  if (attempted.has(linkId)) fail('no_source')
  attempted.add(linkId)
  const opened = await forPlay(
    'downloads',
    () => client.open(ready, signal),
    ({ download }) => download,
  )
  return { ...opened, linkId }
}

/** A search that runs before anybody asked for the play (#4334). It opens only what
 * the account has, changes nothing there, and leaves nothing of itself for the play
 * to go by. At anything else it gives up, and the play itself does it. */
export type Ahead = {
  giveUp: (why: string) => void
  /** The entries of what it opened: a play takes them as it gets the answer. */
  readonly uses: { entry: Entry; sent?: number }[]
}

/** Why a file did not open, in a word. */
const wordOf = (error: unknown) =>
  error instanceof DebridFailure ? error.kind : 'time over'

/** Opens the file of an entry that the account has, for a search `ahead`: with no
 * add, and with no entry taken from a check. */
export async function openAhead(
  client: DebridClient,
  source: DebridSource,
  id: string | undefined,
  signal: AbortSignal,
  ahead: Ahead,
) {
  let why = 'the account would change'
  const theirs = ({ entry }: Ahead['uses'][number]) =>
    ofCheck(client.account, entry)
  try {
    const ready = await inspectHeld(client, source, id, signal)
    const torrent = { entry: { kind: 'torrents', id: id! } } as const
    if (ready?.link !== undefined && !theirs(torrent)) {
      const sent = moment()
      const opened = await client.open(ready, signal)
      const { download } = opened
      const entry = { kind: 'downloads', id: download! } as const
      const uses = download ? [torrent, { entry, sent }] : [torrent]
      if (!uses.some(theirs)) {
        ahead.uses.push(...uses)
        return { ...opened, linkId: playbackFile({ url: ready.link }) }
      }
    }
  } catch (error) {
    // The play asks again, and says what comes of it.
    why = wordOf(error)
  }
  ahead.giveUp(why)
  return fail('preparing')
}

/** Gives the entries of an answer to the play that has it now. False when one of
 * them is gone. */
export async function takeUses({ uses }: Ahead) {
  for (const { entry, sent } of uses)
    if (!(await takeEntry(entry, sent))) return false
  return true
}

/** Opens a file of an entry the account has, by the entry's id. */
async function openEntry(
  client: DebridClient,
  id: string,
  source: DebridSource,
  signal: AbortSignal,
  attempted = new Set<string>(),
  options: Parameters<DebridClient['ready']>[3] = {},
  read = () => {},
) {
  const ready = await readyFile(client, id, source, signal, options)
  read()
  return openReady(client, signal, ready, attempted)
}

/** Deletes an entry this server added, unless a play took it. One that could
 * not be deleted is left to the account's next check. */
export async function removeAdded(
  client: DebridClient,
  entry: Entry,
  signal: AbortSignal,
  who: string,
) {
  // The last look that uses it removes it.
  if (inLook(client.account, entry)) return
  try {
    await deleteEntry(entry, () =>
      patiently(signal, () => client.remove(entry, signal)),
    )
  } catch (error) {
    const { diagnostic, upstreamStatus } = error as DebridFailure
    console.warn(`${who}: entry left`, diagnostic, upstreamStatus)
  }
}

/** The service does not have it ready, and nobody waits for it to: the next
 * file goes on. */
const notCached = () =>
  new DebridFailure('file_not_ready', { reason: 'no_source' })

/** Whether the add that was just answered made the entry. Only its state tells
 * that from an entry that was there, which another Casa or app may be playing:
 * when it does not come, the entry stays, off the record that a check deletes
 * from. If it is new, nothing was selected in it: the service fetches nothing,
 * and the next play of it finds it so. The request has its own time, as the add
 * has: nobody else knows of the entry. */
export async function isNewEntry(
  client: DebridClient,
  entry: Entry,
  ask = (_: AbortSignal, state: () => ReturnType<DebridClient['state']>) =>
    state(),
) {
  const time = AbortSignal.timeout(10_000)
  try {
    const { isNew } = await ask(time, () => client.state(entry.id, time))
    if (!isNew) leaveEntry(entry)
    return isNew
  } catch (error) {
    leaveEntry(entry)
    throw error
  }
}

/** The list without what a check of ours is taking out of the account: it may show
 * that still, and nobody else has it. */
export function withoutDeleted({
  ids,
  entries,
}: AccountContents): AccountContents {
  const gone = (id: unknown) => isDeleted({ kind: 'torrents', id: String(id) })
  return {
    ids: new Set([...ids].filter((id) => !gone(id))),
    entries: new Map([...entries].filter(([, id]) => !gone(id))),
  }
}

/** Every torrent the account has now; undefined when nobody can tell. What the
 * answer says of the account itself is thrown, as when anything else is asked. */
export async function torrentsNow(client: DebridClient, signal: AbortSignal) {
  try {
    const all = await client.torrents?.(signal)
    if (!all) console.warn('debrid check: list not whole', client.service)
    return all && withoutDeleted(all)
  } catch (error) {
    return noList(client, error)
  }
}
function noList({ service }: DebridClient, error: unknown) {
  const failed = error instanceof DebridFailure ? error : undefined
  console.warn('debrid check: no list', service, failed?.kind ?? 'unknown')
  if (failed?.kind.startsWith('account_') && !failed.inconclusive) throw failed
  return undefined
}

/** Whether the account had the torrent, by its hash or by the id of its entry: not by
 * the hash of `other`, which is known to be for another file. */
const isThere = (
  { ids, entries }: AccountContents,
  { hash }: DebridSource,
  id: string,
  other?: string,
) => ids.has(id) || (other === undefined && entries.has(hash.toLowerCase()))

/** The file by which looks share an entry: by its name when nobody says its place, for
 * two episodes of a torrent are two files. */
export const lookedFile = (source: DebridSource) =>
  source.index === undefined && !source.uncertainFile
    ? JSON.stringify([source.hash, source.filename])
    : playbackFile(source)

/** What a check adds to an account, to look at a file of it (#4669). Decision of
 * the Owner: the whole list of the account is read before the add, and only an
 * entry it lacks is touched or removed. Somebody else may still add the same
 * torrent between the two, which he accepted. Undefined without a list to go by:
 * then nothing is added. `list`: how to read it, for whoever has less time. */
export async function addProven(
  client: DebridClient,
  source: DebridSource,
  signal: AbortSignal,
  list = () => torrentsNow(client, signal),
): Promise<{ entry: Entry; ours: boolean; shared?: true } | undefined> {
  // The others say in the answer that the account had it.
  const listing = client.torrents !== undefined
  const before = listing ? await list() : undefined
  if (listing && !before) return undefined
  const had = before?.entries.get(source.hash.toLowerCase())
  const file = lookedFile(source)
  const left = addedFor(client.account, file)
  if (left !== undefined && before?.ids.has(left)) {
    const entry: Entry = { kind: 'torrents', id: left }
    // Another look added it for this very file: this one goes on with it.
    if (stillOurs(entry)) return { entry, ours: true, shared: true }
  }
  if (had !== undefined) {
    const entry: Entry = { kind: 'torrents', id: had }
    // One that a look added for another file of the torrent has that one chosen.
    if (!isAdded(had) || !stillOurs(entry)) return { entry, ours: false }
  }
  const sent = moment()
  const { id, existed } = await addToCheck(client, source, signal)
  const entry: Entry = { kind: 'torrents', id }
  if (existed || (before && isThere(before, source, id, had)))
    return { entry, ours: false }
  const ours = recordEntry(client.account, entry, sent)
  if (ours) addsFor(client.account, file, entry)
  return { entry, ours }
}

/** The entry of a source added to look at a file of it, and whether this made it.
 * `noList` when nobody can tell what the account has: then nothing was added. */
export async function addedEntry(
  client: DebridClient,
  source: DebridSource,
  signal: AbortSignal,
  noList: () => Error = notCached,
) {
  const added = await addProven(client, source, signal)
  if (!added) throw noList()
  const { entry, ours } = added
  // A cache-checking service reports an existing entry in the add itself.
  // Its ready state cannot establish ownership and would be read twice.
  if (!ours || added.shared || client.checksCache) return added
  // In doubt it stays, and nothing was selected in it (`isNewEntry`).
  return { entry, ours: await isNewEntry(client, entry, patiently) }
}

/** The file in an entry that was there, which is only read. */
async function readyIn(
  client: DebridClient,
  source: DebridSource,
  { id }: Entry,
  signal: AbortSignal,
) {
  const held = await inspectHeld(client, source, id, signal)
  return (await heldForPlay(held, id)) ?? Promise.reject(notCached())
}

const aborted = (signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) resolve()
    signal.addEventListener('abort', () => resolve(), { once: true })
  })

/** The last look asked for at each torrent, by account and hash. */
const looking = new Map<string, Promise<void>>()

/** Waits for the turn to look at a torrent of an account, which a check has from
 * the list to the removal. What ends it, or undefined when another process has
 * it. */
export async function turnToCheck(
  client: DebridClient,
  source: DebridSource,
  signal: AbortSignal,
) {
  const torrent = torrentOf(client, source)
  const before = looking.get(torrent)
  const { promise, resolve: over } = Promise.withResolvers<void>()
  looking.set(torrent, promise)
  let giveBack: (() => void) | undefined
  const end = () => {
    giveBack?.()
    if (looking.get(torrent) === promise) looking.delete(torrent)
    over()
  }
  await Promise.race([before, aborted(signal)])
  if (!signal.aborted) giveBack = takeTurn(torrent)
  if (giveBack) return end
  end()
  signal.throwIfAborted()
  return undefined
}

/** Opens a file only when the service has it ready (ADR 0020). A service that
 * tells no cache is asked by adding the source, and what was added goes again
 * unless it opened. One request at a time looks at a torrent: the service may
 * answer two with the same entry. */
async function openCached(
  client: DebridClient,
  source: DebridSource,
  signal: AbortSignal,
  attempted: Set<string>,
  read = () => {},
) {
  const end = await turnToCheck(client, source, signal)
  // Another process looks at it.
  if (!end) throw notCached()
  let added: Entry | undefined
  try {
    const { entry, ours } = await addedEntry(client, source, signal)
    if (ours) added = entry
    const file = ours
      ? await readyFile(client, entry.id, source, signal, {
          mayPrepare: () => isCheckEntry(entry),
          atOnce: true,
        })
      : await readyIn(client, source, entry, signal)
    read()
    const opened = await openReady(client, signal, file, attempted)
    if (ours) leaveEntry(entry)
    end()
    return opened
  } catch (error) {
    // The answer does not wait for it; the next look at the torrent does.
    if (added) {
      const time = AbortSignal.timeout(30_000)
      void removeAdded(client, added, time, 'ready file').finally(end)
    } else end()
    throw notReady(error) ? notCached() : error
  }
}

/** Adds the source, or joins who did, and opens its file. With `fetches`, the
 * service does not have it cached and is asked to fetch it; with `readyOnly`,
 * only a file the service has ready opens. Only for one she `pressed` Play on is a
 * file chosen in an entry that was there with none (#4669). Only a `patient` play waits when
 * the service asks for fewer requests: another key may open the file
 * meanwhile (#3455). */
export async function addAndOpen(
  client: DebridClient,
  source: DebridSource,
  signal: AbortSignal,
  attempted: Set<string>,
  {
    patient = true,
    fetches = false,
    inventoryOnly = false,
    readyOnly = client.cachedOnly ?? false,
    pressed = false,
    lists = listTime(),
    /** Hears that the account said all it has to, before the file opens. */
    read = () => {},
  } = {},
) {
  if (inventoryOnly) throw notCached()
  if (readyOnly) return openCached(client, source, signal, attempted, read)
  const adding = () => job(client, source, signal, fetches, pressed, lists)
  const added = () => (patient ? patiently(signal, adding) : adding())
  const opening = ({ id, mayChoose }: Awaited<ReturnType<typeof job>>) =>
    openEntry(
      client,
      id,
      source,
      signal,
      attempted,
      {
        // One look tells of a download that a play waits for already.
        atOnce: fetches || isFollowed(client, source.hash),
        mayPrepare: pressed ? undefined : mayChoose,
      },
      read,
    )
  const first = await added()
  try {
    return await opening(first)
  } catch (error) {
    // The Casa took it out of the account since: it is added again, once.
    if (!first.forget || !entryGone(error)) throw error
    first.forget()
    return opening(await added())
  }
}

type Reading = {
  state: ReturnType<DebridClient['state']>
  stop: AbortController
  readers: number
}
const readings = new WeakMap<DebridClient, Map<string, Reading>>()

/** What the account says of an entry, asked once for all who ask meanwhile. It
 * ends with the last of them. */
async function readOnce(client: DebridClient, id: string, signal: AbortSignal) {
  signal.throwIfAborted()
  const all = readings.get(client) ?? new Map<string, Reading>()
  readings.set(client, all)
  let reading = all.get(id)
  if (!reading) {
    const stop = new AbortController()
    reading = { state: client.state(id, stop.signal), stop, readers: 0 }
    all.set(id, reading)
  }
  const own = reading
  const left = Promise.withResolvers<never>()
  const leave = () => {
    const isLast = --own.readers === 0
    if (isLast && all.get(id) === own) all.delete(id)
    return isLast
  }
  const end = () => {
    // The service says how the last one ends.
    if (leave()) own.stop.abort(signal.reason)
    else left.reject(signal.reason)
  }
  signal.addEventListener('abort', end, { once: true })
  own.readers++
  try {
    return await Promise.race([own.state, left.promise])
  } finally {
    signal.removeEventListener('abort', end)
    if (!signal.aborted) {
      if (leave()) own.stop.abort()
      // It said it: who asks from now on hears what is so by then.
      if (all.get(id) === own) all.delete(id)
    }
  }
}

/** The account listing is just a hint. Inspect existing downloads without
 * touching their selection. Only the chosen file can request a new link. */
export async function inspectHeld(
  client: DebridClient,
  source: DebridSource,
  id: string | undefined,
  signal: AbortSignal,
): Promise<ReadyFile | undefined> {
  // The listing may still show what a check has deleted since (#3316).
  if (!id || isDeleted({ kind: 'torrents', id })) return undefined
  const state = await readOnce(client, id, signal).catch((error: unknown) => {
    if (isDeleted({ kind: 'torrents', id })) return undefined
    throw error
  })
  return noted(source, state?.file(source))
}

/** The file of an entry the account has, for a play to open, unless a check
 * deleted the entry meanwhile (#3316). */
export const heldForPlay = async (file: ReadyFile | undefined, id = '') =>
  file && (await takeEntry({ kind: 'torrents', id })) ? file : undefined

// Opening a file only to see whether it serves a play that is trying another one
// (#5012). It starts no wait for the service to fetch anything, and keeps
// account of what it added, for whoever asked to keep it or remove it. An entry
// that the account had is only read.

/** A request that adds something is not cancelled once sent: nobody would have
 * the id of what it added. */
const SENT_MS = 10_000
const CLEANUP_MS = 30_000

/** What was read of a file, and through which key it opened. */
export type Read = {
  client: DebridClient
  tracks?: FileTracks
  /** It opened, and its time was over before its tracks were read. */
  late?: boolean
}

export type Opened = {
  opened: OpenedFile & { linkId: string }
  /** The file plays: what was added for it is the Casa's from now on. */
  keep: () => void
  /** It does not: what was added for it goes. */
  drop: () => void
}
export type LookedAt = Opened & { read: Read }

/** Nobody can tell what the account has. It says nothing of the file, nor of the
 * key: neither is remembered for it. */
const notListed = () =>
  new DebridFailure('account_down', {
    diagnostic: 'contents/partial',
    inconclusive: true,
  })

/** Opens the file of `source`, in the entry `id` if the account is said to have
 * one, when the service has it ready. `contents` tells what was made for it from
 * what the account had: without it nothing is asked. It is added as any check adds
 * one (`addProven`): only after the whole `list`, and one look at a torrent at a
 * time. */
export async function openToLook(
  client: DebridClient,
  source: DebridSource,
  id: string | undefined,
  {
    contents,
    list,
    inventoryOnly,
  }: {
    inventoryOnly?: boolean
    contents: Promise<AccountContents | undefined>
    list: () => Promise<AccountContents | undefined>
  },
  signal: AbortSignal,
): Promise<Opened> {
  /** The link it asked for, and the entry that it goes on with. */
  const links: Entry[] = []
  let used: Entry | undefined
  const look = joinLook(client.account, lookedFile(source))
  /** The turn to look at the torrent, while it is this one's. */
  let turn: (() => void) | undefined
  const giveTurn = () => {
    turn?.()
    turn = undefined
  }
  /** The next look at the torrent begins once what this added is gone. */
  async function remove(entries: Entry[]) {
    const time = AbortSignal.timeout(CLEANUP_MS)
    // Past that time it is removed all the same, and `deleteEntry` spares a play.
    turn ??= await turnToCheck(client, source, time).catch(() => undefined)
    await Promise.all(
      entries.map((entry) => removeAdded(client, entry, time, 'search beside')),
    )
    giveTurn()
  }
  const drop = () => {
    const torrent = look.leave()
    const entries = links.splice(0)
    if (torrent) entries.push(torrent)
    if (entries.length) void remove(entries)
    else giveTurn()
  }
  const keep = () => {
    for (const entry of links.splice(0)) leaveEntry(entry)
    if (used) leaveEntry(used)
    look.leave()
  }
  const readIn = async (entry: string) => {
    const file = await inspectHeld(client, source, entry, signal)
    return file ?? Promise.reject(new DebridFailure('file_not_ready'))
  }

  async function add(): Promise<ReadyFile> {
    // A play adds it now, or did: it is not added again.
    const going =
      jobs.get(fileOf(client, source)) ?? jobs.get(torrentOf(client, source))
    if (going) return readIn(await going.id)
    const made = await addProven(client, source, signal, list)
    if (!made) throw notListed()
    const { entry } = made
    // Somebody may have added it since the list was read: until its state says
    // that it is new, it is not ours to remove.
    if (
      !made.ours ||
      !(made.shared || client.checksCache || (await isNewEntry(client, entry)))
    )
      return readIn(entry.id)
    used = entry
    look.uses(entry)
    signal.throwIfAborted()
    return readyFile(client, entry.id, source, signal, {
      mayPrepare: () => isCheckEntry(entry),
      atOnce: true,
    })
  }
  async function addedInTurn() {
    turn = await turnToCheck(client, source, signal)
    // Another process looks at it.
    if (!turn) throw notListed()
    return add()
  }

  try {
    const [held, before] = await Promise.all([
      inspectHeld(client, source, id, signal),
      contents,
    ])
    if (!before) throw notListed()
    // One that another look added and still has is not to go before this one is over.
    if (held && id !== undefined && stillOurs({ kind: 'torrents', id })) {
      used = { kind: 'torrents', id }
      look.uses(used)
    }
    if (!held && inventoryOnly) throw new DebridFailure('file_not_ready')
    const file = held ?? (await addedInTurn())
    if (file.link === undefined) throw noSource()
    signal.throwIfAborted()
    const sent = moment()
    const opened = await client.open(file, AbortSignal.timeout(SENT_MS))
    const { download } = opened
    if (download) {
      const entry: Entry = { kind: 'downloads', id: download }
      if (!before.ids.has(download) && recordEntry(client.account, entry, sent))
        links.push(entry)
    }
    signal.throwIfAborted()
    const linkId = playbackFile({ url: file.link })
    // From here on the entry has its file: another look goes on with it.
    giveTurn()
    return { opened: { ...opened, linkId }, keep, drop }
  } catch (error) {
    drop()
    throw error
  }
}
