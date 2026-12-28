import { Clock, Effect, Exit } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import type { LiveService, SyncRecord } from '../sources/connected-service.ts'
import {
  connectionFailure,
  failureKind,
  logServiceFailure,
  SourceFailure,
} from '../sources/Source.ts'
import type { SqliteError } from '../sqlite/Sqlite.ts'
import { LEASE_MS } from './service-agreement.ts'

// One run at a time on a Pessoa's connection to a service, under the lease the app keeps, and what the run leaves in her
// sync record.

/** Not sooner than this after the last one, unless she asks. */
export const SYNC_EVERY_MS = 15 * 60_000

// Check again under the lease: another run may have finished or hit
// a rate limit since the preliminary check.
export function syncDelay(record: SyncRecord, now: number, asked: boolean) {
  if (record.waitUntil && record.waitUntil > now)
    return { status: 'waiting', until: record.waitUntil } as const
  if (!asked && now - (record.triedAt ?? 0) < SYNC_EVERY_MS)
    return { status: 'recent' } as const
  return null
}

export const promised = <A>(ask: (() => Promise<A>) | undefined, without: A) =>
  ask === undefined
    ? Effect.succeed(without)
    : Effect.tryPromise({
        try: ask,
        catch: (error) =>
          new SourceFailure({
            reason: connectionFailure(error),
            transient: false,
          }),
      })

export const NOTHING: SyncRecord = {
  cursor: null,
  syncedAt: null,
  failure: null,
}

export interface Account {
  readonly service: LiveService
  readonly lease: string | undefined
  readonly previous: SyncRecord
}

export const claim = Effect.fnUntraced(function* (
  slug: string,
  service: LiveService,
  now: number,
  asked: boolean,
) {
  const { connected, lastSync, startSync, endSync } = service.connection
  if (!(yield* promised(connected && (() => connected(slug)), true)))
    return null
  const previous =
    (yield* promised(lastSync && (() => lastSync(slug)), null)) ?? NOTHING
  if (syncDelay(previous, now, asked)) return null
  const lease = yield* Effect.acquireRelease(
    promised(
      startSync &&
        (() =>
          startSync(slug, LEASE_MS, asked ? undefined : now - SYNC_EVERY_MS)),
      undefined,
    ),
    (token) =>
      token && endSync
        ? promised(() => endSync(slug, token), undefined).pipe(
            Effect.catch((failure) =>
              logServiceFailure(service.id, 'send', failure),
            ),
          )
        : Effect.void,
  )
  if (lease === null) return 'busy' as const
  const current =
    lease && lastSync
      ? yield* promised(() => lastSync(slug, lease), null)
      : previous
  if (!current || syncDelay(current, now, asked)) return null
  return { service, lease, previous: current }
})

export const saveResult = Effect.fnUntraced(function* (
  slug: string,
  { service, lease }: Account,
  record: SyncRecord,
  apply: Effect.Effect<void, EngineError | GitError | SqliteError, DataStore>,
) {
  const { stageSync, keepSync } = service.connection
  if (lease && stageSync)
    return yield* Effect.acquireUseRelease(
      promised(() => stageSync(slug, lease, record), null),
      (finish) => (finish ? Effect.as(apply, true) : Effect.succeed(false)),
      (finish, exit) => Effect.sync(() => finish?.(Exit.isSuccess(exit))),
    )
  yield* apply
  yield* promised(keepSync && (() => keepSync(slug, record)), undefined)
  return true
})

export const failed = Effect.fnUntraced(function* (
  slug: string,
  account: Account,
  doing: 'send' | 'read',
  failure: SourceFailure,
) {
  const { service, previous } = account
  yield* logServiceFailure(service.id, doing, failure)
  const triedAt = yield* Clock.currentTimeMillis
  const waitUntil = failure.retryAfter
    ? triedAt + failure.retryAfter * 1000
    : null
  yield* saveResult(
    slug,
    account,
    { ...previous, triedAt, waitUntil, failure: failureKind(failure) },
    Effect.void,
  )
  return null
})
