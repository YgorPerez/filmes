import {
  createCipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto'
import {
  debridCredentialsOf,
  listHouseholds,
  playCredential,
  readHouseholdDebrid,
  type Engine,
} from '@filmes/engine'
import type { FailureLinks } from '@filmes/mcp-server'
import {
  downloadId,
  Failure,
  reason,
  type AccountContents,
  type DebridClient,
  type DebridSource,
  type ReadyFile,
} from './debrid-client'
import {
  addedEntry,
  lookedFile,
  removeAdded,
  torrentsNow,
  turnToCheck,
} from './debrid-files'
import { inLook, joinLook } from './shared-look'
import { realDebrid } from './real-debrid-client'
import {
  deleteEntry,
  isCheckEntry,
  moment,
  recordEntry,
  stillOurs,
  takeEntry,
  type Entry,
} from './check-entries'
import { valueOrCode } from '#/platform/engine-log'

// A temporary Real-Debrid link to the file of a Relatório de falha (#2932), for an admin to repeat the failure on her
// own PC. It is her own Casa's account, never the one of whoever reported. The key stays here, and the link leaves
// encrypted under a key of the caller's, so no transcript of the MCP call has it.

type File = Parameters<FailureLinks['open']>[0]

/** AES-256-GCM: nonce, tag and text, in base64url. */
function sealed(text: string, key: string) {
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(key, 'hex'), nonce)
  const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
  return Buffer.concat([nonce, cipher.getAuthTag(), body]).toString('base64url')
}

/** What this server added for a link: the download and the torrent, each only when the
 * account did not have it from somebody else. Signed with the account's own key: it deletes nothing else of the
 * Casa's, and still works after a deploy. */
const ticketOf = (key: string, download: string, torrent: string) => {
  const mac = createHmac('sha256', key)
    .update(`failure-link:v1:${download}:${torrent}`)
    .digest('base64url')
  return `${download}.${torrent}.${mac}`
}

const noList = () => new Failure('provider_unavailable')

/** The open links that use each torrent added for one, by its account and id. After a restart only
 * the ones opened since: closing the last of them removes it. */
const using = new Map<string, Set<string>>()
/** The part of those links among the looks at the file (`shared-look.ts`): none of
 * them removes the entry while a link is open, nor a link while one looks (#4669). */
type Hold = { hash: string; part: ReturnType<typeof joinLook> }
const holds = new Map<string, Hold>()
/** How long a link that nobody closes keeps its torrent. Nobody reads a report's film
 * for longer. */
const HELD_MS = 6 * 60 * 60_000

function holdEntry(client: DebridClient, source: DebridSource, id: string) {
  const entry: Entry = { kind: 'torrents', id }
  const name = `${client.account}:${id}`
  if (holds.has(name) && inLook(client.account, entry)) return
  // What is known by that name is of an entry that is gone.
  using.delete(name)
  const part = joinLook(client.account, lookedFile(source))
  part.uses(entry)
  const hold = { hash: source.hash, part }
  holds.set(name, hold)
  const end = setTimeout(() => {
    if (holds.get(name) !== hold) return
    using.delete(name)
    void letGo(client, id)
  }, HELD_MS)
  end.unref()
}

/** Ends the part of the links that had the torrent, and deletes it when no look uses
 * it. In its turn: the next look may add it again. */
async function letGo(client: DebridClient, id: string) {
  const name = `${client.account}:${id}`
  const hold = holds.get(name)
  holds.delete(name)
  const left = hold?.part.leave()
  const time = AbortSignal.timeout(10_000)
  // The looks may have gone on with another entry, and left it to the link.
  if (left && left.id !== id)
    await removeAdded(client, left, time, 'failure link')
  // After a restart only the account says which torrent it is.
  const hash = hold?.hash ?? (await hashOf(client, id, time))
  return removeUnused(client, id, hash, time)
}

async function removeUnused(
  client: DebridClient,
  id: string,
  hash: string | undefined,
  time: AbortSignal,
) {
  const end =
    hash &&
    (await turnToCheck(client, { hash }, time).catch(() => {
      // Its time is over: the ticket is there for another try.
    }))
  if (hash && !end) return false
  try {
    if (inLook(client.account, { kind: 'torrents', id })) return false
    return await remove(client, 'torrents', id)
  } finally {
    if (end) end()
  }
}
async function hashOf(client: DebridClient, id: string, signal: AbortSignal) {
  const all = await torrentsNow(client, signal)
  return [...(all?.entries ?? [])].find(([, entry]) => entry === id)?.[0]
}

/** The file's link, and what is this server's own of it: what the Casa already had stays.
 * Decision of the Owner (#5008): the whole account is read before the add, an entry
 * that was there is only read, and without the list nothing is asked for. Opening a
 * report is no Play. */
async function openedFile(
  client: DebridClient,
  file: File,
  signal: AbortSignal,
) {
  const hash = file.infoHash.toLowerCase()
  const source = { hash, filename: file.name, index: file.fileIndex }
  const before = await client.contents(signal, new Set(['torrent'] as const))
  // A check may be looking at the torrent.
  const end = before && (await turnToCheck(client, source, signal))
  if (!end) throw noList()
  const added: Entry[] = []
  try {
    const { ready, torrent } = await readyFile(client, source, signal, added)
    const link = await newLink(client, ready, before, added)
    if (torrent) holdEntry(client, source, torrent)
    return { ...link, torrent }
  } catch (error) {
    const time = AbortSignal.timeout(10_000)
    await Promise.all(
      added.map((entry) => removeAdded(client, entry, time, 'failure link')),
    )
    throw error
  } finally {
    end()
  }
}

/** The file, ready to open, and its torrent when that is this server's own. What this
 * adds is put in `added`. */
async function readyFile(
  client: DebridClient,
  source: DebridSource,
  signal: AbortSignal,
  added: Entry[],
) {
  const { entry, ours } = await addedEntry(client, source, signal, noList)
  if (ours) added.push(entry)
  // One that another link added goes on as that. Any other is the Casa's, off the
  // record that a check deletes from.
  const own = ours || stillOurs(entry)
  if (!own && !(await takeEntry(entry))) throw new Failure('no_source')
  const ready = await client.ready(entry.id, source, signal, {
    mayPrepare: () => own && isCheckEntry(entry),
    atOnce: !own,
  })
  if (ready.link === undefined) throw new Failure('no_source')
  return { ready, torrent: own ? entry.id : '' }
}

/** The link of a `ready` file, and its download when that is this server's own. */
async function newLink(
  client: DebridClient,
  ready: ReadyFile,
  before: AccountContents,
  added: Entry[],
) {
  // Not cancelled once sent: nobody else would know of the download.
  const sent = moment()
  const opened = await client.open(ready, AbortSignal.timeout(10_000))
  const { url, download } = opened
  if (!download) throw new Failure('provider_unavailable')
  const link: Entry = { kind: 'downloads', id: download }
  const isNew =
    !before.ids.has(download) && recordEntry(client.account, link, sent)
  if (isNew) added.push(link)
  if (!url) throw new Failure('provider_unavailable')
  return { url, download: isNew || stillOurs(link) ? download : '' }
}

/** Whether `ticket` is one of the account of `key`, and what it names. */
function readTicket(key: string, ticket: string) {
  const [download = '', torrent = ''] = ticket.split('.')
  const expected = Buffer.from(ticketOf(key, download, torrent))
  const given = Buffer.from(ticket)
  const signed =
    given.length === expected.length && timingSafeEqual(given, expected)
  return signed && (!download || downloadId(download))
    ? { download, torrent }
    : undefined
}

/** Whether closing the link of `ticket` deleted its torrent: not while another link
 * has it. */
async function lastClosed(
  client: DebridClient,
  ticket: string,
  torrent: string,
) {
  const name = `${client.account}:${torrent}`
  const others = using.get(name)
  others?.delete(ticket)
  if (!torrent || others?.size) return false
  using.delete(name)
  return letGo(client, torrent)
}

/** Deletes what this added, unless a play came to use it. */
const remove = (client: DebridClient, kind: Entry['kind'], id: string) =>
  deleteEntry({ kind, id }, () =>
    client.remove({ kind, id }, AbortSignal.timeout(10_000)),
  )

type Key = { key: string } | { error: string }
type As = { owner: string; account: string }

/** The key of a Casa of hers with Real-Debrid, where she may play: the same
 * gate and Termos de reprodução as any play of hers. */
async function keyOf(engine: Engine, as: As, household: string): Promise<Key> {
  const none = { error: 'no_debrid' }
  const status = await engine.run(readHouseholdDebrid({ household }), as)
  if (
    status.exitCode !== 0 ||
    !status.output.some(({ service }) => service === 'real-debrid')
  )
    return none
  const grant = await engine.run(
    playCredential(household, [as.owner], null),
    as,
  )
  // `playback_off`, `playback_terms`.
  if (grant.exitCode !== 0)
    return { error: grant.output.error.reason ?? none.error }
  // Whichever of her keys plays first.
  const keys = valueOrCode(
    'failure link keys',
    await engine.run(debridCredentialsOf(household)),
  )
  return keys?.find(({ service }) => service === 'real-debrid') ?? none
}

/** Her first Casa that has one; else why one with Real-Debrid may not. */
async function householdKey(engine: Engine, as: As): Promise<Key> {
  const listed = await engine.run(listHouseholds({}), as)
  if (listed.exitCode !== 0) return { error: 'no_debrid' }
  const keys = await Promise.all(
    listed.output.households.map((h) => keyOf(engine, as, h.household)),
  )
  return (
    keys.find((k) => 'key' in k) ??
    keys.find((k) => 'error' in k && k.error !== 'no_debrid') ?? {
      error: 'no_debrid',
    }
  )
}

/** The links an admin may open with her Casa's account. */
export function failureLinks(engine: Engine, as: As): FailureLinks {
  const withKey = async <A>(work: (key: string) => Promise<A>) => {
    const household = await householdKey(engine, as)
    if ('error' in household) return household
    try {
      return await work(household.key)
    } catch (error) {
      return { error: reason(error) }
    }
  }
  return {
    open: (file, sealingKey) =>
      withKey(async (key) => {
        const signal = AbortSignal.timeout(30_000)
        const client = realDebrid(key)
        const { url, download, torrent } = await openedFile(
          client,
          file,
          signal,
        )
        const ticket = ticketOf(key, download, torrent)
        const name = `${client.account}:${torrent}`
        if (torrent) using.set(name, (using.get(name) ?? new Set()).add(ticket))
        return { link: sealed(url, sealingKey), ticket }
      }),
    close: (ticket) =>
      withKey(async (key) => {
        const named = readTicket(key, ticket)
        if (!named) return { error: 'invalid_ticket' }
        const { download, torrent } = named
        const client = realDebrid(key)
        const link =
          download !== '' && (await remove(client, 'downloads', download))
        const entry = await lastClosed(client, ticket, torrent)
        return { deleted: link || entry }
      }),
  }
}
