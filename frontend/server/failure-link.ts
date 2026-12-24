import {
  createCipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto'
import {
  listHouseholds,
  playCredential,
  readHouseholdDebrid,
  type Engine,
} from '@filmes/engine'
import type { FailureLinks } from '@filmes/mcp-server'
import {
  add,
  call,
  downloadId,
  ProviderFailure,
  reason,
  torrentLink,
} from './real-debrid'
import { takeEntry } from './check-entries'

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

/** What was opened: the download and, when it was added for this, the
 * torrent. Signed with the account's own key: it deletes nothing else of the
 * Casa's, and still works after a deploy. */
const ticketOf = (key: string, download: string, torrent: string) => {
  const mac = createHmac('sha256', key)
    .update(`failure-link:v1:${download}:${torrent}`)
    .digest('base64url')
  return `${download}.${torrent}.${mac}`
}

/** The file's link, and the torrent only when this added it: what the Casa
 * already had stays. */
async function openedFile(key: string, file: File, signal: AbortSignal) {
  const source = { filename: file.name, index: file.fileIndex }
  const hash = file.infoHash.toLowerCase()
  const { data } = await call(key, signal, 'info', 'torrents?limit=5000')
  const rows = (data.rows ?? []) as { hash?: unknown; id?: unknown }[]
  const had = rows.find((row) => String(row.hash).toLowerCase() === hash)
  if (
    typeof had?.id === 'string' &&
    (await takeEntry({ kind: 'torrents', id: had.id }))
  )
    try {
      const link = await torrentLink(had.id, source, key, signal)
      return { ...link, torrent: '' }
    } catch (error) {
      // Hers may leave this file out.
      if (reason(error) !== 'no_source') throw error
    }
  const torrent = await add(key, signal, hash)
  try {
    return { ...(await torrentLink(torrent, source, key, signal)), torrent }
  } catch (error) {
    await remove(key, 'torrents/delete/' + torrent)
    throw error
  }
}

/** Deletes it at Real-Debrid; one that is gone already is no error. */
async function remove(key: string, path: string) {
  try {
    await call(key, AbortSignal.timeout(10_000), 'remove', path)
  } catch (error) {
    if (!(error instanceof ProviderFailure) || error.upstreamStatus !== 404)
      throw error
  }
}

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
  return grant.output?.service === 'real-debrid' ? grant.output : none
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
        const { url, download, torrent } = await openedFile(key, file, signal)
        if (typeof url !== 'string' || !download || url.includes(key))
          return { error: 'provider_unavailable' }
        return {
          link: sealed(url, sealingKey),
          ticket: ticketOf(key, download, torrent),
        }
      }),
    close: (ticket) =>
      withKey(async (key) => {
        const [download = '', torrent = ''] = ticket.split('.')
        const expected = Buffer.from(ticketOf(key, download, torrent))
        const given = Buffer.from(ticket)
        if (
          !downloadId(download) ||
          given.length !== expected.length ||
          !timingSafeEqual(given, expected)
        )
          return { error: 'invalid_ticket' }
        await remove(key, 'downloads/delete/' + download)
        if (torrent) await remove(key, 'torrents/delete/' + torrent)
        return { deleted: true }
      }),
  }
}
