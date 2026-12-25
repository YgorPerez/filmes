// A debrid key that fails as a whole (#3451, ADR 0020): it rests, and while it
// does another key the Casa may use goes first, so no play waits for it again.
// Which failures bring in the Chave do Finder is decided here too. Kept in
// memory, by the client's opaque `account`: a restart only asks once more.
import {
  DebridFailure,
  type DebridClient,
  type DebridFailureKind,
} from './debrid-client'
import { outsideFailed } from './outside-failure'

const MINUTE = 60_000
/** How long a key rests after each failure of its account. A service that
 * asks for fewer requests may say how long itself. */
const RESTS: Partial<Record<DebridFailureKind, number>> = {
  account_refused: 15 * MINUTE,
  account_no_premium: 15 * MINUTE,
  account_down: MINUTE,
  account_limited: MINUTE,
}
/** How long after the rest a failure is remembered: a film the Chave do Finder
 * opened goes on with it. */
const REMEMBERED_MS = 6 * 60 * MINUTE

type KeyFailure = { kind: DebridFailureKind; until: number }
type Key = Pick<DebridClient, 'service' | 'account'>

const failures = new Map<string, KeyFailure>()
const nameOf = ({ service, account }: Key) => `${service} ${account}`

/** The failure the key rests from now. */
export function restOf(key: Key): KeyFailure | undefined {
  const failure = failures.get(nameOf(key))
  return failure && failure.until > Date.now() ? failure : undefined
}

/** One that waits its turn is not failing: it works in a moment. */
const isFailing = (kind?: DebridFailureKind) =>
  kind !== undefined && kind !== 'account_limited'

/** Whether nothing plays through the key while it rests. */
const failing = (key: Key) => isFailing(restOf(key)?.kind)

/** Whether a play found the key failing a while ago, and nobody saved it again
 * nor played through it since. */
export const failedLately = (key: Key) =>
  isFailing(failures.get(nameOf(key))?.kind)

/** Whether a play lately had the key itself refused, which only a Dono can
 * fix. */
export const needsFixing = (key: Key) => {
  const kind = restOf(key)?.kind
  return kind === 'account_refused' || kind === 'account_no_premium'
}

/** Records a failure of the key's whole account, and lets the key rest; the
 * failure's kind, or none for what says nothing of the account: a file, a play
 * that was cancelled or one that ran out of time elsewhere. */
export function keyFailed(
  client: DebridClient,
  error: unknown,
  cancelled?: AbortSignal,
) {
  if (!(error instanceof DebridFailure) || cancelled?.aborted) return undefined
  const { kind, inconclusive } = error
  if (inconclusive) return undefined
  const rest = RESTS[kind]
  const whose = client.cachedOnly ? 'platform key' : 'household key'
  if (rest !== undefined || kind === 'account_full')
    outsideFailed(client.service, `${whose} ${kind}`, error)
  if (rest === undefined) return undefined
  const now = Date.now()
  for (const [name, { until }] of failures)
    if (until + REMEMBERED_MS <= now) failures.delete(name)
  failures.set(nameOf(client), {
    kind,
    until: now + (error.retryAfterMs ?? rest),
  })
  return kind
}

/** The key works, or was saved again: it rests no more. */
export const keyWorks = (key: Key) => void failures.delete(nameOf(key))

/** Forgets every failure: for tests. */
export const forgetKeyFailures = () => failures.clear()

/** The failure of several keys that all failed: one that only waits its turn
 * says that not all of them are failing. */
export const jointFailure = (
  kinds: readonly (DebridFailureKind | undefined)[],
) =>
  kinds.includes(undefined)
    ? undefined
    : (kinds.find((kind) => !isFailing(kind)) ?? kinds[0])

/** The keys to play through, in the order to try them: the Casa's that work
 * together, the Chave do Finder only for when all of those fail, and last the
 * Casa's that rest after a failure. A Chave do Finder that rests is left
 * alone. */
export function keyOrder<K extends { client: DebridClient }>(
  own: readonly K[],
  fallback: K | undefined,
): (readonly K[])[] {
  if (!fallback || failing(fallback.client)) return [own]
  const { working = [], resting = [] } = Object.groupBy(own, ({ client }) =>
    failing(client) ? 'resting' : 'working',
  )
  return [working, [fallback], resting].filter((keys) => keys.length > 0)
}

/** What `attempt` answers through the first of `keys` whose account does not
 * fail, one after the other; those that rest come last. */
export async function throughEach<K extends { client: DebridClient }, A>(
  keys: readonly K[],
  attempt: (key: K) => Promise<{ answer: A; failure?: DebridFailureKind }>,
) {
  const resting = ({ client }: K) => (restOf(client) ? 1 : 0)
  const failed: { answer: A; failure?: DebridFailureKind }[] = []
  for (const key of [...keys].sort((a, b) => resting(a) - resting(b))) {
    const tried = await attempt(key)
    if (!tried.failure) return tried
    failed.push(tried)
  }
  const failure = jointFailure(failed.map((one) => one.failure))
  return { answer: failed[0]!.answer, failure }
}

/** What `attempt` answers through the first keys whose accounts do not all
 * fail. When none is left, the Casa's own answer stands, as with no other
 * key. */
export async function throughKeys<K extends { client: DebridClient }, A>(
  own: readonly K[],
  fallback: K | undefined,
  attempt: (
    keys: readonly K[],
  ) => Promise<{ answer: A; failure?: DebridFailureKind }>,
): Promise<{ answer: A; keys: readonly K[] }> {
  let last: { answer: A; keys: readonly K[] } | undefined
  for (const keys of keyOrder(own, fallback)) {
    const { answer, failure } = await attempt(keys)
    const tried = { answer, keys }
    if (!failure) return tried
    if (keys[0] === fallback) continue
    if (!isFailing(failure)) return tried
    if (!last || keys.includes(own[0]!)) last = tried
  }
  return last!
}
