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
import { playbackFile } from './playback-file'

type Job = { expires: number; id: Promise<string> }
const jobs = new Map<string, Job>()
const REFUSAL_MS = 6 * 3600000
/** What a service refused as restricted or rejected on add: a torrent it does
 * not add, by account and hash, or one file, by its index too. Asking again
 * gets the same answer and spends the rate limit (#2697, #4049). */
const refusals = new Map<string, { expires: number; error: DebridFailure }>()

function rememberRefusal(ref: string, error: unknown) {
  if (!refusedFile(error) && !rejectedAdd(error)) return
  const now = Date.now()
  for (const [id, r] of refusals) if (r.expires <= now) refusals.delete(id)
  if (refusals.size < 4096)
    refusals.set(ref, { expires: now + REFUSAL_MS, error })
}
const torrentOf = ({ account }: DebridClient, { hash }: DebridSource) =>
  account + ':' + hash
const fileOf = (client: DebridClient, source: DebridSource) =>
  torrentOf(client, source) + ':' + String(source.index)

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

/** The names a refusal of the file goes by. Without a place, a file of a pack
 * opens by its name (`chooseFile`), so another name is another file. The only
 * video of a torrent is the same one however it is listed (#5229). */
function refusedAs(client: DebridClient, source: DebridSource) {
  const { hash, index, filename = '' } = source
  const file = fileOf(client, source)
  const listed = index === undefined ? `${file}:${filename}` : file
  return singles.has(hash)
    ? [listed, torrentOf(client, source) + ':only']
    : [listed]
}

/** The refusal of the file, or of its torrent, that the account remembers. */
function refusalOf(client: DebridClient, source: DebridSource) {
  const now = Date.now()
  return [torrentOf(client, source), ...refusedAs(client, source)]
    .map((ref) => refusals.get(ref))
    .find((refusal) => refusal && refusal.expires > now)
}
export const refusedLately = (client: DebridClient, source: DebridSource) =>
  refusalOf(client, source) !== undefined

/** What `open` got of the file for a play, unless the account refused it
 * lately. */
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
    const refs = rejectedAdd(error)
      ? [torrentOf(client, source)]
      : refusedAs(client, source)
    for (const ref of refs) rememberRefusal(ref, error)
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
    rememberRefusal(torrent, error)
    throw error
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
    return {
      id: await active.id,
      // Another play may have added it again already.
      forget: () => void (jobs.get(ref) === active && jobs.delete(ref)),
    }
  if (jobs.size >= 1024) fail('provider_unavailable')
  const id = addOnce(client, source, signal, fetches)
  jobs.set(ref, { id, expires: now + 3600000 })
  try {
    return { id: await id }
  } catch (error) {
    jobs.delete(ref)
    rememberRefusal(torrent, error)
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
  const ready = await readyFile(client, id, source, signal, { atOnce })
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
      ? await readyFile(client, entry.id, source, signal, {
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
export type Read = { client: DebridClient; tracks?: FileTracks }

export type Opened = {
  opened: OpenedFile & { linkId: string }
  /** The file plays: what was added for it is the Casa's from now on. */
  keep: () => void
  /** It does not: what was added for it goes. */
  drop: () => void
}
export type LookedAt = Opened & { read: Read }

/** Opens the file of `source`, in the entry `id` if the account is said to have
 * one, when the service has it ready. `contents` is all that the account had
 * before: without it nobody could tell what was added, so nothing is. */
export async function openToLook(
  client: DebridClient,
  source: DebridSource,
  id: string | undefined,
  contents: Promise<AccountContents | undefined>,
  signal: AbortSignal,
): Promise<Opened> {
  const added: Entry[] = []
  const drop = () => {
    for (const entry of added.splice(0))
      void removeAdded(
        client,
        entry,
        AbortSignal.timeout(CLEANUP_MS),
        'search beside',
      )
  }
  const keep = () => {
    for (const entry of added.splice(0)) leaveEntry(entry)
  }
  const isRecorded = (before: AccountContents, entry: Entry, sent: number) =>
    !before.ids.has(entry.id) && recordEntry(client.account, entry, sent)
  const readIn = async (entry: string) => {
    const file = await inspectHeld(client, source, entry, signal)
    return file ?? Promise.reject(new DebridFailure('file_not_ready'))
  }

  async function add(before: AccountContents): Promise<ReadyFile> {
    const had = before.entries.get(source.hash.toLowerCase())
    if (had) return readIn(had)
    signal.throwIfAborted()
    const sent = moment()
    const made = await client.add(source, AbortSignal.timeout(SENT_MS))
    const entry: Entry = { kind: 'torrents', id: made.id }
    if (made.existed || !isRecorded(before, entry, sent)) return readIn(made.id)
    // Somebody may have added it since the list was read: until its state says
    // that it is new, it is not ours to remove.
    if (!client.checksCache && !(await isNewEntry(client, entry)))
      return readIn(made.id)
    added.push(entry)
    signal.throwIfAborted()
    return readyFile(client, made.id, source, signal, {
      mayPrepare: () => isCheckEntry(entry),
      atOnce: true,
    })
  }

  try {
    const [held, before] = await Promise.all([
      inspectHeld(client, source, id, signal),
      contents,
    ])
    if (!before)
      throw new DebridFailure('account_down', {
        diagnostic: 'contents/partial',
        inconclusive: true,
      })
    const file = held ?? (await add(before))
    if (file.link === undefined) throw noSource()
    signal.throwIfAborted()
    const sent = moment()
    const opened = await client.open(file, AbortSignal.timeout(SENT_MS))
    const { download } = opened
    if (download) {
      const entry: Entry = { kind: 'downloads', id: download }
      if (isRecorded(before, entry, sent)) added.push(entry)
    }
    signal.throwIfAborted()
    const linkId = playbackFile({ url: file.link })
    return { opened: { ...opened, linkId }, keep, drop }
  } catch (error) {
    drop()
    throw error
  }
}
