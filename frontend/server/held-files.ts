// What each of the Casa's keys holds of the files listed (#3455), asked of all
// of them side by side. One slow to say does not hold back a play whose file
// another one already has.
import {
  type DebridClient,
  type DebridFailureKind,
  type DebridSource,
} from './debrid-client'
import { refusedLately } from './debrid-files'
import { KeyFailed, throughClient } from './key-pool'
import { keyFailed, leavesOut } from './key-rests'
import type { RankedKey } from './sources'

/** One key of a play, with the entry behind each hash it holds, once its
 * service said. */
export type PlayKey = RankedKey & {
  client: DebridClient
  held?: ReadonlyMap<string, string>
}

export const asRanked = (client: DebridClient): PlayKey => ({
  client,
  debrid: {
    service: client.service,
    converts: client.converted !== undefined,
    onlyCached: client.checksCache && !client.fetch,
    cachedFirst: client.fetch !== undefined,
  },
  takes: (kind) => client.kinds.includes(kind) && !leavesOut(client, kind),
  refuses: (file) => refusedLately(client, file),
})

/** How long a play with a file ready to open waits for a key that did not say
 * yet what it holds: that one may hold a better file, or come first in the
 * Casa's order. */
const GRACE_MS = 1500

/** The file that leads and the key it opens through, when that one holds
 * it. */
export type Lead = { file: string; client: DebridClient }

/** What the accounts said so far of a list. `confirmed` is the best that one of
 * them holds already, whoever leads: `enough` may start, and `reserve` is below
 * the height a play starts at by itself. */
export type Standing = { lead?: Lead; confirmed?: 'enough' | 'reserve' }

/** A key that failed after the play went on without it rests all the same. */
function restLate(
  error: unknown,
  cancelled?: AbortSignal,
): DebridFailureKind | undefined {
  return error instanceof KeyFailed
    ? keyFailed(error.client, error.failure, cancelled)
    : undefined
}

/** Resolves once the lead is known not to change, or `GRACE_MS` after there
 * is one. Parallel preparation needs no lead: a confirmed file that may start
 * ends the wait, and one in reserve gives the silent accounts a moment
 * (#6240). `watch` takes what to run after each answer. */
function settledLead(
  keys: readonly PlayKey[],
  files: readonly DebridSource[],
  standingOf: (keys: readonly PlayKey[]) => Standing,
  watch: (look: () => void) => void,
  parallel: boolean,
) {
  const { promise, resolve } = Promise.withResolvers<void>()
  let grace: ReturnType<typeof setTimeout> | undefined
  const all = new Set(files.map(({ hash }) => hash))
  function look() {
    const { lead, confirmed } = standingOf(keys)
    // The silent accounts keep their turn beside the preparation.
    if (parallel && confirmed === 'enough') return resolve()
    if (!lead) {
      // Preparation holds it back while HD may still come, until its deadline.
      if (parallel && confirmed) grace ??= setTimeout(resolve, GRACE_MS)
      return
    }
    // The best that the silent ones could still say.
    const { lead: best } = standingOf(
      keys.map((key) => (key.held ? key : { ...key, cached: all })),
    )
    // Parallel preparation can use the confirmed copy immediately when
    // only the account order could change. Keep listening to the other keys.
    if (best?.file === lead.file && (parallel || best.client === lead.client))
      resolve()
    else grace ??= setTimeout(resolve, GRACE_MS)
  }
  watch(look)
  look()
  return { promise, end: () => clearTimeout(grace) }
}

function withInventory(
  key: PlayKey,
  held: Awaited<ReturnType<DebridClient['held']>>,
): PlayKey {
  // A failed cache check is neither an account entry nor permission to fetch.
  const cached = {
    has: (hash: string) =>
      held.unknown?.has(hash) ? undefined : held.has(hash),
  }
  return { ...key, held, cached }
}

/** The list, once it is there, and what the keys hold of it. */
export async function heldByKeys<L extends { streams: DebridSource[] }>(
  clients: readonly DebridClient[],
  {
    signal,
    cancelled,
    listing,
    independent,
    parallel,
    advance,
  }: {
    parallel: boolean
    advance?: (list: L) => Promise<L> | undefined
    independent?: (list: L) => boolean
    signal: AbortSignal
    cancelled?: AbortSignal
    listing: Promise<L>
  },
  standingOf: (list: L, keys: readonly PlayKey[]) => Standing,
) {
  const keys = clients.map(asRanked)
  const alone = clients.length === 1
  let answered = () => {}
  const asked = clients.map(async (client, i) => {
    const held = await throughClient(client, signal, () =>
      client.held(
        signal,
        async () =>
          (await listing).streams.filter(({ kind = 'torrent' }) =>
            client.kinds.includes(kind),
          ),
        alone,
      ),
    )
    keys[i] = withInventory(keys[i]!, held)
    answered()
  })
  const all = Promise.all(asked)
  // A key that fails ends the wait for the list.
  let list = await Promise.race([listing, all.then(() => listing)])
  // A later addon can supply a direct file before even the first inventory
  // answers. Keep the original snapshot if inventory wins the race.
  let skip = independent?.(list)
  if (!skip) {
    const initial = list
    const lead = alone
      ? undefined
      : settledLead(
          keys,
          initial.streams,
          (known) => standingOf(initial, known),
          (look) => (answered = look),
          parallel,
        )
    const ready = lead ? Promise.race([all, lead.promise]) : all
    try {
      let cursor = initial
      while (true) {
        const next = advance?.(cursor)
        if (!next) {
          await ready
          // The last cumulative snapshot also closes failed numberings.
          list = cursor
          break
        }
        const later = await Promise.race([ready.then(() => undefined), next])
        if (!later) break
        if (independent?.(later)) {
          list = later
          skip = true
          break
        }
        cursor = later
      }
    } finally {
      lead?.end()
    }
  }
  const pending: Promise<void>[] = []
  if (!alone || skip)
    for (const [index, one] of asked.entries()) {
      const settled = one.catch((error: unknown) => {
        restLate(error, cancelled)
      })
      // A settled lead can start preparation while other keys still have
      // inventory to contribute, just like an independent listing.
      if ((skip || parallel) && !keys[index]!.held) pending.push(settled)
    }
  return {
    list,
    pending,
    /** Filled in as the ones left behind answer. */
    keys: keys as readonly PlayKey[],
    /** Whether a key said more, or did in a moment, once all else failed. */
    others: async () => {
      if (keys.every(({ held }) => held)) return
      const { promise, resolve } = Promise.withResolvers<void>()
      const grace = setTimeout(resolve, GRACE_MS)
      await Promise.race([Promise.allSettled(asked), promise])
      clearTimeout(grace)
    },
  }
}
