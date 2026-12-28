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
import type { SourceKind } from './source-kind'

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

type KeyFailure = {
  kind: DebridFailureKind
  until: number
  /** It rests only for its silence, which any answer ends. */
  silent?: true
}
export type Key = Pick<DebridClient, 'service' | 'account'>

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

/** Records why a key left a play, and lets it rest when its whole account
 * failed; the failure's kind, or none for what says nothing of the account: an
 * entry that is gone, a play that was cancelled or one that ran out of time
 * elsewhere. */
export function keyFailed(
  client: DebridClient,
  error: unknown,
  cancelled?: AbortSignal,
) {
  if (!(error instanceof DebridFailure) || cancelled?.aborted) return undefined
  const { kind, inconclusive } = error
  const whose = client.cachedOnly ? 'platform key' : 'household key'
  const rest = inconclusive ? undefined : RESTS[kind]
  if (rest !== undefined || (kind === 'account_full' && !inconclusive))
    outsideFailed(client.service, `${whose} ${kind}`, error)
  // It says nothing against the key, but another may open the file, and then
  // nothing else tells of this one.
  else
    console.warn(
      'Finder resolver key left',
      client.service,
      client.cachedOnly ? 'platform' : 'household',
      inconclusive ? `inconclusive ${kind}` : kind,
      error.diagnostic,
      error.upstreamStatus,
      error.upstreamCode,
    )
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

/** The last file each key was silent about, with no answer about anything since
 * (#4673). It is forgotten after as long as a key that is down rests. */
const silences = new Map<string, { file: string; until: number }>()

/** The key said nothing about `file` in its share of the time. One file may
 * just be slow; a second one, with no answer of any kind between them, says
 * that the service is down, and the key rests as after any outage. */
export function keySilent(client: DebridClient, file: string) {
  const name = nameOf(client)
  const now = Date.now()
  for (const [one, { until }] of silences)
    if (until <= now) silences.delete(one)
  const before = silences.get(name)
  if (!before || before.file === file) {
    silences.set(name, { file, until: now + MINUTE })
    return
  }
  silences.delete(name)
  const error = new DebridFailure('account_down', {
    diagnostic: 'files/timeout',
  })
  keyFailed(client, error)
  const failure = failures.get(name)
  if (failure) failure.silent = true
}

/** The service answered the key, whatever it said: it is not silent. */
export function keyAnswered(key: Key) {
  const name = nameOf(key)
  silences.delete(name)
  if (failures.get(name)?.silent) failures.delete(name)
}

/** The key works: it rests no more. */
export function keyWorks(key: Key) {
  silences.delete(nameOf(key))
  failures.delete(nameOf(key))
}

/** How long a kind of source is not asked for again after the service said
 * that the plan of the key leaves it out: the Casa may change plans. */
const LEFT_OUT_MS = 60 * MINUTE
const leftOut = new Map<string, number>()
const kindOf = (key: Key, kind: SourceKind) => `${nameOf(key)} ${kind}`

/** Whether the plan of the key leaves out sources of that kind (#3603). It is no
 * failure of the key, which goes on with the others and does not rest. */
export const leavesOut = (key: Key, kind: SourceKind) =>
  (leftOut.get(kindOf(key, kind)) ?? 0) > Date.now()

export function planLeavesOut(key: Key, kind: SourceKind, error: unknown) {
  outsideFailed(key.service, `plan without ${kind}`, error)
  const now = Date.now()
  for (const [name, until] of leftOut) if (until <= now) leftOut.delete(name)
  leftOut.set(kindOf(key, kind), now + LEFT_OUT_MS)
}

/** The key was saved again: whatever was known of it is asked again. */
export function keyRenewed(key: Key) {
  keyWorks(key)
  leftOut.delete(kindOf(key, 'usenet'))
}

/** Forgets every failure: for tests. */
export function forgetKeyFailures() {
  failures.clear()
  silences.clear()
  leftOut.clear()
}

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
