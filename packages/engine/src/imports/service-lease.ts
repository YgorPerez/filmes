import { Clock, Effect } from 'effect'
import {
  DataStore,
  ENGINE_AUTHOR,
  type WriteOptions,
} from '../data/DataStore.ts'
import type {
  LiveService,
  StagedSync,
  SyncRecord,
} from '../sources/connected-service.ts'
import type { ServiceId } from '../sources/service-ids.ts'
import {
  connectionFailure,
  failureKind,
  logServiceFailure,
  SourceFailure,
} from '../sources/failure.ts'
import type { Connection } from '../sqlite/Sqlite.ts'
import { LEASE_MS } from './service-agreement.ts'

// One run at a time on a Pessoa's connection to a service, under the lease the app keeps, and what the run leaves in her
// sync record.
//
// The record is in the app's login database and her data in the `DataStore`: no transaction covers both, and a lock kept on
// the first while the second commits stops the server, or the other image's (#4884). So they go in three short writes
// (`saveWith`), and the data's own says whether it was kept:
//
// 1. The app puts the record on hold, under the lease, with an id (`stageSync`).
// 2. Her data goes, and in the same write that id (`<service>-sync.json`). Inside it, before anything changes, the run checks
//    that it still has the lease: whoever ends the connection takes the lease first and cleans her data by a write of its
//    own, so either this one sees it is over or that one runs after.
// 3. The app makes the record on hold the last one.
//
// A process that ends after 1 leaves her data as it was; after 2, her data with the record on hold. The next run asks the
// data which one it was before it reads the record (`settleLeft`), inside a write: the run before may still be in its own. A
// record on hold goes with its connection, and her next one starts with none.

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

export interface LeasedAccount {
  readonly service: LiveService
  readonly lease: string | undefined
  readonly previous: SyncRecord
}

/** Which of her data's writes a sync record went with last. */
const markOf = (slug: string, service: ServiceId) =>
  `connected-services/${slug}/${service}-sync.json`
const markBy = (id: string) => JSON.stringify({ kept: id }) + '\n'

/** Says nothing to her, and stays out of her export. A slug may end in `-sync`
 * too, and the files named after it are hers. */
export const isMark = (path: string) =>
  /^connected-services\/[^/]+\/[^/]+-sync\.json$/.test(path)

export const dropMark = (slug: string, service: ServiceId) =>
  Effect.flatMap(DataStore, (store) => store.remove(markOf(slug, service)))

/** Ends a record on hold by what her data says. */
const settle = Effect.fnUntraced(function* (
  slug: string,
  service: ServiceId,
  staged: StagedSync,
) {
  const { id } = staged
  const store = yield* DataStore
  const kept =
    id !== undefined &&
    (yield* store.transactionFiles(
      { author: ENGINE_AUTHOR, message: `settle ${service} ${slug}` },
      () => store.read(markOf(slug, service)),
    )) === markBy(id)
  yield* promised(async () => staged(kept), undefined)
})

/** Settles what a run that did not end left on hold. Before the record is read,
 * and before anything goes to the service. */
export const settleLeft = Effect.fnUntraced(function* (
  slug: string,
  { id, connection }: LiveService,
  lease: string | undefined | null,
) {
  const { stagedSync } = connection
  if (!lease || !stagedSync) return
  const staged = yield* promised(() => stagedSync(slug, lease), null)
  if (staged) yield* settle(slug, id, staged)
})

/** One write of her data, for `saveWith` to run. */
export interface Change<A, E, R> {
  readonly options: WriteOptions
  readonly step: (db: Connection) => Effect.Effect<A, E, R>
}

export const oneWrite = <A, E, R>(
  options: WriteOptions,
  step: (db: Connection) => Effect.Effect<A, E, R>,
): Change<A, E, R> => ({ options, step })

/** Keeps `record` and `data` together, or neither; null when the lease is gone
 * and neither was. `current`: whether this run still has the connection after
 * it. */
export const saveWith = Effect.fnUntraced(function* <
  A = never,
  E = never,
  R = never,
>(
  slug: string,
  { service, lease }: Pick<LeasedAccount, 'service' | 'lease'>,
  record: SyncRecord,
  data: Change<A, E, R> | null,
) {
  const store = yield* DataStore
  const { stageSync, keepSync } = service.connection
  if (!lease || !stageSync) {
    const value = data && (yield* store.transaction(data.options, data.step))
    yield* promised(keepSync && (() => keepSync(slug, record)), undefined)
    return { value, current: true }
  }
  let settled = false
  const confirm = (staged: StagedSync) =>
    promised(async () => {
      settled = true
      return staged(true) !== false
    }, false)
  return yield* Effect.acquireUseRelease(
    promised(() => stageSync(slug, lease, record), null),
    (staged) =>
      Effect.gen(function* () {
        if (staged === null) return null
        if (data === null)
          return (yield* confirm(staged))
            ? { value: null, current: true }
            : null
        const kept = yield* store.transaction(data.options, (db) =>
          Effect.gen(function* () {
            if (staged.held?.() === false) return null
            const value = yield* data.step(db)
            if (staged.id !== undefined)
              yield* store.write(markOf(slug, service.id), markBy(staged.id))
            return { value }
          }),
        )
        return kept && { ...kept, current: yield* confirm(staged) }
      }),
    // A write that failed may still have been kept, and so may an interrupted
    // one: her data says. When it cannot, the next run asks again.
    (staged) =>
      staged === null || settled
        ? Effect.void
        : Effect.catch(settle(slug, service.id, staged), (error) =>
            Effect.logWarning(
              `connected service ${service.id}: sync record left on hold: ${error._tag}`,
            ),
          ),
  )
})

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
  yield* settleLeft(slug, service, lease)
  const current =
    lease && lastSync
      ? yield* promised(() => lastSync(slug, lease), null)
      : previous
  if (!current || syncDelay(current, now, asked)) return null
  return { service, lease, previous: current }
})

/** Whether it was kept and the run may go on. */
export const saveResult = <A = never, E = never, R = never>(
  slug: string,
  account: LeasedAccount,
  record: SyncRecord,
  data: Change<A, E, R> | null,
) =>
  Effect.map(
    saveWith(slug, account, record, data),
    (saved) => saved?.current ?? false,
  )

export const failed = Effect.fnUntraced(function* (
  slug: string,
  account: LeasedAccount,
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
    null,
  )
  return null
})
