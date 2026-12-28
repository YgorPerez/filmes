// How a play and a Conferência do arquivo use a debrid account, whatever the
// service: what is asked once, what is remembered, and which entries of a
// check a play takes for the Casa (#3316).
import {
  deleteEntry,
  isCheckEntry,
  isDeleted,
  leaveEntry,
  moment,
  recordEntry,
  takeEntry,
  type Entry,
} from './check-entries'
import {
  DebridFailure,
  entryGone,
  fail,
  notReady,
  patiently,
  refusedFile,
  rejectedAdd,
  type DebridClient,
  type DebridSource,
  type ReadyFile,
} from './debrid-client'
import { playbackFile } from './playback-file'

type Job = { expires: number; id: Promise<string>; signal: AbortSignal }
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
  torrentOf(client, source) + ':' + String(source.index)

/** The names a refused file is kept by, and the ones it is looked up by. An
 * addon that does not say the file's place names it, and two such episodes of
 * a torrent are two files; the same file may come with its place from another
 * addon (#4670). Two files with places are told apart by those alone. */
function refusalRefs(client: DebridClient, source: DebridSource) {
  const { index, filename } = source
  const torrent = torrentOf(client, source)
  const named = (how: string) => JSON.stringify([torrent, how, filename])
  const placed = index !== undefined
  const file = placed ? [fileOf(client, source)] : []
  return {
    keep: [...file, named(placed ? 'placed' : 'unplaced')],
    find: [
      torrent,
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

/** Adds a source for a play. */
export const add = (
  client: DebridClient,
  source: DebridSource,
  signal: AbortSignal,
) => patiently(signal, () => addOnce(client, source, signal))

/** Adds a source only to look at a file of it (#3316). Once sent, the request
 * is not cancelled: the service could add an entry nobody has the id of. */
export async function addToCheck(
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
async function joined(ref: string, active: Job, signal: AbortSignal) {
  try {
    return {
      id: await active.id,
      // Another play may have added it again already.
      forget: () => void (jobs.get(ref) === active && jobs.delete(ref)),
    }
  } catch (error) {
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
): Promise<{ id: string; forget?: () => void }> {
  const torrent = torrentOf(client, source)
  // What is fetched is the whole torrent, whichever of its files is asked for.
  const ref = fetches ? torrent : fileOf(client, source)
  const now = Date.now()
  for (const [id, j] of jobs) if (j.expires <= now) jobs.delete(id)
  const active = jobs.get(ref)
  if (active)
    return (
      (await joined(ref, active, signal)) ??
      job(client, source, signal, fetches)
    )
  if (jobs.size >= 1024) fail('provider_unavailable')
  const id = addOnce(client, source, signal, fetches)
  jobs.set(ref, { id, signal, expires: now + 3600000 })
  try {
    return { id: await id }
  } catch (error) {
    jobs.delete(ref)
    rememberRefusal([torrent], error)
    throw error
  }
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

/** Opens a file of an entry the account has, by the entry's id. */
export async function openEntry(
  client: DebridClient,
  id: string,
  source: DebridSource,
  signal: AbortSignal,
  attempted = new Set<string>(),
  atOnce = false,
) {
  const ready = await client.ready(id, source, signal, { atOnce })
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

/** The entry of a source added to see whether the service has it ready, and
 * whether this made it: one with anything done to it was there. */
async function addedEntry(
  client: DebridClient,
  source: DebridSource,
  signal: AbortSignal,
) {
  const sent = moment()
  const { id, existed } = await addToCheck(client, source, signal)
  const entry: Entry = { kind: 'torrents', id }
  // Its state may look new: one that TorBox still downloads does.
  if (existed) return { entry, ours: false }
  if (!recordEntry(client.account, entry, sent)) return { entry, ours: false }
  try {
    // Not cancelled, as the add is not: nobody else knows of the entry.
    const time = AbortSignal.timeout(10_000)
    const { isNew } = await patiently(time, () => client.state(id, time))
    if (!isNew) leaveEntry(entry)
    return { entry, ours: isNew }
  } catch (error) {
    // Only its state says whether the add made the entry or answered one that
    // was there, which another Casa may be playing. So it stays, off the
    // record that a check deletes from. If it is new, nothing was selected in
    // it: the service fetches nothing, and the next play of it finds it so.
    leaveEntry(entry)
    throw error
  }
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

/** The last look asked for at each torrent, by account and hash. */
const looking = new Map<string, Promise<void>>()

/** Opens a file only when the service has it ready (ADR 0020). A service that
 * tells no cache is asked by adding the source, and what was added goes again
 * unless it opened. One request at a time looks at a torrent: the service may
 * answer two with the same entry. */
async function openCached(
  client: DebridClient,
  source: DebridSource,
  signal: AbortSignal,
  attempted: Set<string>,
) {
  const torrent = torrentOf(client, source)
  const before = looking.get(torrent)
  const { promise, resolve: over } = Promise.withResolvers<void>()
  looking.set(torrent, promise)
  const end = () => {
    if (looking.get(torrent) === promise) looking.delete(torrent)
    over()
  }
  let added: Entry | undefined
  try {
    await before
    signal.throwIfAborted()
    const { entry, ours } = await addedEntry(client, source, signal)
    if (ours) added = entry
    const file = ours
      ? await client.ready(entry.id, source, signal, {
          mayPrepare: () => isCheckEntry(entry),
          atOnce: true,
        })
      : await readyIn(client, source, entry, signal)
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
 * only a file the service has ready opens. Only a `patient` play waits when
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
    readyOnly = client.cachedOnly ?? false,
  } = {},
) {
  if (readyOnly) return openCached(client, source, signal, attempted)
  const adding = () => job(client, source, signal, fetches)
  const added = () => (patient ? patiently(signal, adding) : adding())
  const opening = ({ id }: { id: string }) =>
    openEntry(client, id, source, signal, attempted, fetches)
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
  const state = await client.state(id, signal).catch((error: unknown) => {
    if (isDeleted({ kind: 'torrents', id })) return undefined
    throw error
  })
  return state?.file(source)
}

/** The file of an entry the account has, for a play to open, unless a check
 * deleted the entry meanwhile (#3316). */
export const heldForPlay = async (file: ReadyFile | undefined, id = '') =>
  file && (await takeEntry({ kind: 'torrents', id })) ? file : undefined
