// How a play and a Conferência do arquivo use a debrid account, whatever the
// service: what is asked once, what is remembered, and which entries of a
// check a play takes for the Casa (#3316).
import { isDeleted, moment, takeEntry, type Entry } from './check-entries'
import {
  fail,
  refusedFile,
  type DebridClient,
  type DebridFailure,
  type DebridSource,
  type ReadyFile,
} from './debrid-client'
import { playbackFile } from './playback-file'

const jobs = new Map<string, { expires: number; id: Promise<string> }>()
const REFUSAL_MS = 6 * 3600000
/** The torrents a service refused to add as restricted, by account and hash:
 * asking again gets the same answer and spends the rate limit (#2697). */
const refusals = new Map<string, { expires: number; error: DebridFailure }>()

function rememberRefusal(ref: string, error: unknown) {
  if (!refusedFile(error)) return
  const now = Date.now()
  for (const [id, r] of refusals) if (r.expires <= now) refusals.delete(id)
  if (refusals.size < 4096)
    refusals.set(ref, { expires: now + REFUSAL_MS, error })
}
function throwRefused(torrent: string) {
  const refusal = refusals.get(torrent)
  if (refusal && refusal.expires > Date.now()) throw refusal.error
}
const torrentOf = ({ account }: DebridClient, { hash }: DebridSource) =>
  account + ':' + hash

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

/** Adds a source for a play. */
export const add = (
  client: DebridClient,
  source: DebridSource,
  signal: AbortSignal,
) =>
  forPlay(
    'torrents',
    () => client.add(source, signal),
    (id) => id,
  )

/** Adds a source only to look at a file of it (#3316). Once sent, the request
 * is not cancelled: the service could add an entry nobody has the id of. */
export async function addToCheck(
  client: DebridClient,
  source: DebridSource,
  signal: AbortSignal,
) {
  const torrent = torrentOf(client, source)
  throwRefused(torrent)
  signal.throwIfAborted()
  try {
    return await client.add(source, signal, () => AbortSignal.timeout(10_000))
  } catch (error) {
    rememberRefusal(torrent, error)
    throw error
  }
}

/** The entry of a source added for a play, added once for all that ask. */
async function job(
  client: DebridClient,
  source: DebridSource,
  signal: AbortSignal,
) {
  const torrent = torrentOf(client, source)
  const ref = torrent + ':' + String(source.index)
  const now = Date.now()
  throwRefused(torrent)
  for (const [id, j] of jobs) if (j.expires <= now) jobs.delete(id)
  const active = jobs.get(ref)
  if (active) return active.id
  if (jobs.size >= 1024) fail('provider_unavailable')
  const id = add(client, source, signal)
  jobs.set(ref, { id, expires: now + 3600000 })
  try {
    return await id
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
) {
  const ready = await client.ready(id, source, signal)
  return openReady(client, signal, ready, attempted)
}

/** Adds the source, or joins who did, and opens its file. */
export const addAndOpen = async (
  client: DebridClient,
  source: DebridSource,
  signal: AbortSignal,
  attempted: Set<string>,
) =>
  openEntry(
    client,
    await job(client, source, signal),
    source,
    signal,
    attempted,
  )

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
