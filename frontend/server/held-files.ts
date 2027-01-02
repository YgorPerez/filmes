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

/** The accounts that took no file, which may grow as a play goes on. */
export type Addless = { has: (client: DebridClient) => boolean }

/** One that took no file is asked only for what it has. */
export const asRanked = (client: DebridClient, addless?: Addless): PlayKey => ({
  client,
  debrid: {
    service: client.service,
    converts: client.converted !== undefined,
    get onlyCached() {
      return (client.checksCache && !client.fetch) || addless?.has(client)
    },
    cachedFirst: client.fetch !== undefined,
  },
  // It may say only later what it has.
  get cached() {
    return addless?.has(client) ? new Set<string>() : undefined
  },
  takes: (kind) => client.kinds.includes(kind) && !leavesOut(client, kind),
  refuses: (file) => refusedLately(client, file),
})

/** How long a play with a file ready to open waits for a key that did not say
 * yet what it holds: that one may hold a better file, or come first in the
 * Casa's order. */
export const GRACE_MS = 1500

/** The file that leads and the key it opens through, when that one holds
 * it. A link needs none. */
export type Lead = { file: string; client?: DebridClient }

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
 * is one. `watch` takes what to run after each answer. */
function settledLead(
  keys: readonly PlayKey[],
  files: readonly DebridSource[],
  leadOf: (keys: readonly PlayKey[]) => Lead | undefined,
  watch: (look: () => void) => void,
) {
  const { promise, resolve } = Promise.withResolvers<void>()
  let grace: ReturnType<typeof setTimeout> | undefined
  const all = new Set(files.map(({ hash }) => hash))
  function look() {
    const lead = leadOf(keys)
    if (!lead) return
    // The best that the silent ones could still say.
    const best = leadOf(
      keys.map((key) => (key.held ? key : { ...key, cached: all })),
    )
    if (best?.file === lead.file && best.client === lead.client) resolve()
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

type Asked = {
  signal: AbortSignal
  listing: Promise<{ streams: DebridSource[] }>
  addless?: Addless
}

/** Asks each key what it holds of the list. `keys` fill in as they answer. */
function askKeys(
  clients: readonly DebridClient[],
  { signal, listing, addless }: Asked,
  answered: () => void,
) {
  const keys = clients.map((client) => asRanked(client, addless))
  const asked = clients.map(async (client, i) => {
    const held = await throughClient(client, signal, () =>
      client.held(
        signal,
        async () =>
          (await listing).streams.filter(({ kind = 'torrent' }) =>
            client.kinds.includes(kind),
          ),
        clients.length === 1,
      ),
    )
    keys[i] = withInventory(keys[i]!, held)
    answered()
  })
  return { keys, asked }
}

/** The same for a play that prepares its files side by side: it waits for no
 * account (#6242). `pending` resolves with the key that failed, or nothing. */
export function keysAsTheyAnswer(
  clients: readonly DebridClient[],
  asking: Asked & { cancelled?: AbortSignal },
) {
  const { keys, asked } = askKeys(clients, asking, () => {})
  return {
    keys: keys as readonly PlayKey[],
    pending: asked.map((one) =>
      one.catch((error: unknown) => {
        restLate(error, asking.cancelled)
        if (error instanceof KeyFailed) return error
      }),
    ),
  }
}

/** The list, once it is there, and what the keys hold of it. */
export async function heldByKeys<L extends { streams: DebridSource[] }>(
  clients: readonly DebridClient[],
  {
    signal,
    cancelled,
    listing,
    addless,
    more,
    release,
  }: {
    signal: AbortSignal
    cancelled?: AbortSignal
    listing: Promise<L>
    addless?: Addless
    /** The next list, which ends the wait for a lead of this one. */
    more?: (list: L) => Promise<unknown> | undefined
    /** Ends the wait for the accounts, after the same moment. */
    release: AbortSignal
  },
  leadOf: (list: L, keys: readonly PlayKey[]) => Lead | undefined,
) {
  const alone = clients.length === 1
  let answered = () => {}
  let isOld = false
  const { keys, asked } = askKeys(clients, { signal, listing, addless }, () =>
    answered(),
  )
  const silent = new Set(asked)
  for (const one of asked)
    one.then(
      () => silent.delete(one),
      () => silent.delete(one),
    )
  const all = Promise.all(asked)
  // A key that fails ends the wait for the list.
  const list = await Promise.race([listing, all.then(() => listing)])
  if (alone) await all
  else {
    const lead = settledLead(
      keys,
      list.streams,
      (known) => leadOf(list, known),
      (look) => (answered = look),
    )
    const next = more?.(list)?.then(
      () => {
        isOld = !leadOf(list, keys)
        return isOld ? undefined : lead.promise
      },
      // Who reads that list says why.
      () => lead.promise,
    )
    let end: ReturnType<typeof setTimeout> | undefined
    const { promise: late, resolve } = Promise.withResolvers<void>()
    const wait = () => (end = setTimeout(resolve, GRACE_MS))
    if (release.aborted) wait()
    else release.addEventListener('abort', wait, { once: true })
    try {
      await Promise.race([all, lead.promise, late, ...(next ? [next] : [])])
    } finally {
      release.removeEventListener('abort', wait)
      clearTimeout(end)
      // A late answer starts no other wait.
      answered = () => {}
      lead.end()
    }
    for (const one of asked)
      void one.catch((error: unknown) => restLate(error, cancelled))
  }
  return {
    list,
    /** The next list came before any file of this one could lead. */
    isOld,
    /** Filled in as the ones left behind answer. */
    keys: keys as readonly PlayKey[],
    /** Resolves with the next answer of a key, or none when all did. */
    next: () =>
      silent.size
        ? Promise.race([...silent].map((one) => one.catch(() => undefined)))
        : undefined,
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
