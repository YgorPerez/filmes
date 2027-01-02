// The keys of a Casa in one play (#3455, ADR 0020): a play uses all that work
// at once, and one whose account fails gives way to the others. What each
// failure says of the key is in `key-rests.ts`.
import { AddonFailure } from './addons/stremio'
import {
  DebridFailure,
  debridKind,
  noSource,
  reason,
  type DebridClient,
  type DebridFailureKind,
} from './debrid-client'
import { jointFailure, keyFailed, restOf } from './key-rests'
import { isStalled } from './stalled-file'

/** A key that failed, and not a file of it. */
export class KeyFailed extends Error {
  constructor(
    readonly client: DebridClient,
    readonly failure: unknown,
    /** The time of the play was over: another key would have none. */
    readonly late: boolean,
  ) {
    super('key failed')
  }
}

/** What a client answers a play. A failure of a file is thrown as it is. */
export async function throughClient<A>(
  client: DebridClient,
  signal: AbortSignal,
  work: () => Promise<A>,
) {
  try {
    return await work()
  } catch (error) {
    // Nor is a failure of the addons, whose list a client may wait for.
    if (
      ['no_source', 'preparing'].includes(reason(error)) ||
      error instanceof AddonFailure
    )
      throw error
    throw new KeyFailed(client, error, signal.aborted)
  }
}

/** One key that opens a file: `id` is its entry, when the account has one,
 * only a `patient` one waits when its service asks for fewer requests, and one
 * that `fetches` has its service download the file. */
export type Way = {
  client: DebridClient
  id?: string
  patient: boolean
  fetches: boolean
  /** Its account downloads the file already: nothing begins through it. */
  going?: true
  /** Selecting a new file could start a download on a shared account. */
  inventoryOnly?: boolean
}

function log({ client }: Way, error: unknown) {
  if (error instanceof DebridFailure)
    console.warn(
      'Finder resolver other key',
      client.service,
      error.diagnostic,
      error.upstreamStatus,
      error.upstreamCode,
    )
}

/** The keys to open a file through: the ones known now, then the ones that
 * said later that they hold it. */
export type Ways = {
  now: readonly Way[]
  later: () => Promise<readonly Way[]>
  /** A key left out of them refused the file lately. */
  refused?: boolean
  /** The one whose account downloads the file already, which goes first: no other
   * one is made to download it too. */
  going?: () => Promise<Way | undefined>
  /** The keys that may bring the file when none of the others could be asked to: one
   * whose account gives no list adds nothing (#4669). */
  instead?: () => Promise<readonly Way[]>
}

async function* each({ now, later, going }: Ways) {
  const first = await going?.()
  if (first) yield first
  const tried = new Set(first && [first.client])
  // Besides that one, only a key that has the file: any other would download it.
  const others = first ? now.filter(({ id }) => id !== undefined) : now
  for (const way of others)
    if (!tried.has(way.client)) {
      tried.add(way.client)
      yield way
    }
  for (const way of await later()) if (!tried.has(way.client)) yield way
}

/** What `open` gets of a file through the first of `ways` that has it. When
 * none does, one that is still fetching it says so, then one that was only slow
 * with it, else the first. */
export async function throughWays<A>(
  ways: Ways,
  signal: AbortSignal,
  open: (way: Way) => Promise<A>,
): Promise<{ way: Way; got: A }> {
  const failures: { way: Way; error: unknown }[] = []
  for await (const way of each(ways))
    try {
      const got = await throughClient(way.client, signal, () => open(way))
      for (const failed of failures) log(failed.way, failed.error)
      return { way, got }
    } catch (error) {
      if (error instanceof KeyFailed) throw error
      failures.push({ way, error })
    }
  const fetching = failures.find(({ error }) => reason(error) === 'preparing')
  // Without any way, the last key for it was just found not to take it.
  const slow = failures.find(({ error }) => isStalled(error))
  throw (fetching ?? slow ?? failures[0])?.error ?? noSource()
}

class KeyPool {
  readonly #failed = new Map<
    DebridClient,
    { error: unknown; kind?: DebridFailureKind }
  >()
  /** The ones asked for fewer requests: they are only waited for once no other
   * key is left. */
  readonly #limited = new Set<DebridClient>()

  constructor(
    private readonly clients: readonly DebridClient[],
    private readonly cancelled?: AbortSignal,
    private readonly ahead = false,
  ) {}

  /** The keys to play through now; while all that are left rest, one of
   * them. */
  usable() {
    const left = this.clients.filter((c) => !this.#failed.has(c))
    const awake = left.filter((c) => !this.#limited.has(c) && !restOf(c))
    return awake.length ? awake : left.slice(0, 1)
  }

  #failureKind(client: DebridClient, error: unknown) {
    // Only a receiver's own play can put an account to rest.
    if (!this.ahead) return keyFailed(client, error, this.cancelled)
    console.warn(
      'Cast inventory failed',
      error instanceof DebridFailure ? debridKind(error) : 'unexpected',
    )
    return undefined
  }

  /** Takes a key out of the play. Whether another one goes on with it. */
  leave({ client, failure: error, late }: KeyFailed, alone: boolean) {
    const kind = this.#failureKind(client, error)
    if (kind === 'account_limited' && !alone && !this.#limited.has(client))
      this.#limited.add(client)
    else this.#failed.set(client, { error, kind })
    if (this.cancelled?.aborted || (late && kind === undefined)) return false
    return this.usable().length > 0
  }

  /** Why no key played: what the first one in the Casa's order met. */
  failure() {
    const failed = this.clients.map((client) => this.#failed.get(client))
    return {
      error: failed.find((one) => one)?.error,
      /** The accounts failed as a whole: another key may play. */
      failure: jointFailure(failed.map((one) => one?.kind)),
    }
  }
}

/** What `round` answers through the keys that work, again without each one
 * that fails as a whole. Else why it did not. A round that goes on without a
 * key says so with `leave`. */
export async function throughPool<A>(
  clients: readonly DebridClient[],
  cancelled: AbortSignal | undefined,
  round: (
    usable: readonly DebridClient[],
    leave: (failed: KeyFailed) => void,
  ) => Promise<A>,
  ahead = false,
): Promise<{ answer: A } | { error: unknown; failure?: DebridFailureKind }> {
  const pool = new KeyPool(clients, cancelled, ahead)
  for (;;) {
    const usable = pool.usable()
    try {
      return {
        answer: await round(usable, (failed) => {
          pool.leave(failed, usable.length === 1)
        }),
      }
    } catch (error) {
      if (!(error instanceof KeyFailed)) return { error }
      if (!pool.leave(error, usable.length === 1)) return pool.failure()
    }
  }
}
