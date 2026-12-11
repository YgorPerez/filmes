// The cache of heavy read results (#890, map #887): a Galeria page, the
// seed grid, the Lançamentos, the film and name pages. The process keeps
// the results it computed, keyed on the operation, its input, what the
// database can show (`Sqlite.version`: the file, its writes and this
// process's writes to the derived database, filmes-dados and users.sqlite),
// today and, for an operation that depends on who asks, the logged-in
// Pessoa and Conta. Any write, reload or swap of the file changes the
// version, so no result outlives the data it was read from.
//
// A result is kept only when the request got no new warning and switched
// no source off while computing it: a failed on-demand source is never
// remembered. The config (`FILMES_CONFIG`) is not in the key: it changes
// only with a deploy, which starts a new process.
//
// The bound is `FILMES_RESULT_CACHE_MB`, counted by the result's JSON
// length; the least recently used result goes first. Each hit is a copy,
// so a caller that changes it changes nothing kept.

import { Context, Deferred, Effect, Exit, Layer } from 'effect'
import type { SqliteError } from '../sqlite/Sqlite.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { AccountAccess } from './AccountAccess.ts'
import { Environment } from './Environment.ts'
import type { EngineError } from './EngineError.ts'
import { Owner } from './Owner.ts'
import { Run } from './Run.ts'

/** A result bigger than this part of the bound is not kept. */
const LARGEST_SHARE = 4

interface Entry {
  readonly value: unknown
  readonly bytes: number
}

export class ResultCache extends Context.Service<
  ResultCache,
  {
    /** A copy of the result kept under `key`, if any. */
    readonly get: (key: string) => { readonly value: unknown } | undefined
    /** Keeps a copy of `value` under `key`, when it fits. */
    readonly set: (key: string, value: unknown) => void
    /** The computations of `sharedRead` still running, by key. */
    readonly running: Map<string, Deferred.Deferred<unknown, 'failed'>>
  }
>()('@filmes/engine/runtime/ResultCache') {
  static readonly layer: Layer.Layer<ResultCache, never, Environment> =
    Layer.effect(
      ResultCache,
      Effect.gen(function* () {
        const limit = (yield* Environment).resultCacheBytes
        // A Map keeps insertion order: the first key is the least recently
        // used, as every hit moves its key to the end.
        const entries = new Map<string, Entry>()
        let used = 0
        const drop = (key: string) => {
          const entry = entries.get(key)
          if (entry === undefined) return
          entries.delete(key)
          used -= entry.bytes
        }
        return ResultCache.of({
          running: new Map(),
          get: (key) => {
            const entry = entries.get(key)
            if (entry === undefined) return undefined
            entries.delete(key)
            entries.set(key, entry)
            return { value: structuredClone(entry.value) }
          },
          set: (key, value) => {
            if (limit === 0) return
            const bytes =
              2 * (key.length + (JSON.stringify(value)?.length ?? 0))
            if (bytes > limit / LARGEST_SHARE) return
            drop(key)
            entries.set(key, { value: structuredClone(value), bytes })
            used += bytes
            for (const oldest of entries.keys()) {
              if (used <= limit) break
              drop(oldest)
            }
          },
        })
      }),
    )
}

export interface CachedOptions {
  /** Whether the result depends on who asks (the Dono's Notas, Já vistos
   * or watchlist, the Pessoas the Conta sees): then the key has the
   * logged-in Pessoa and Conta. */
  readonly perViewer: boolean
}

/** `effect`, the operation `name` on `input`, from the cache when it was
 * computed on the same data; otherwise computed and kept. */
export const cachedRead = <A, E, R>(
  name: string,
  input: unknown,
  options: CachedOptions,
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<
  A,
  E | EngineError | SqliteError,
  R | ResultCache | Sqlite | Run
> =>
  Effect.gen(function* () {
    const cache = yield* ResultCache
    const run = yield* Run
    const version = yield* (yield* Sqlite).version
    const access = yield* AccountAccess
    const viewer = options.perViewer
      ? [yield* Owner, access === null ? null : [access.account, access.self]]
      : null
    const key = JSON.stringify([name, input, version, run.today, viewer])
    const kept = cache.get(key)
    if (kept !== undefined) return kept.value as A
    const before = yield* degradation(run)
    const value = yield* effect
    if ((yield* degradation(run)) === before) cache.set(key, value)
    return value
  })

/** `effect`, the operation `name` on `input` for the logged-in Pessoa and
 * Conta, shared between requests (#1583): one that asks while another
 * computes it waits for that one instead of starting a second, and a
 * result computed on the same data is reused. Unlike `cachedRead`, a
 * result with warnings is kept (they are part of it, as a Recomendação's
 * are, a source without its key too); one computed while a source did not
 * answer is not. A failed or
 * interrupted computation leaves nothing: the next asker computes. */
export const sharedRead = <A, E, R>(
  name: string,
  input: unknown,
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<
  A,
  E | EngineError | SqliteError,
  R | ResultCache | Sqlite | Run
> =>
  Effect.gen(function* () {
    const cache = yield* ResultCache
    const run = yield* Run
    const key = yield* sharedKey(name, input)
    const running = cache.running.get(key)
    if (running !== undefined) {
      const joined = yield* Effect.exit(Deferred.await(running))
      if (Exit.isSuccess(joined)) return structuredClone(joined.value) as A
    }
    const kept = cache.get(key)
    if (kept !== undefined) return kept.value as A
    const deferred = Deferred.makeUnsafe<unknown, 'failed'>()
    cache.running.set(key, deferred)
    const before = yield* run.failedSources
    return yield* effect.pipe(
      Effect.tap((value) =>
        Effect.gen(function* () {
          if ((yield* run.failedSources) === before) cache.set(key, value)
        }),
      ),
      Effect.onExit((exit) => settle(cache, key, deferred, exit)),
    )
  })

/** The key of `sharedRead`: the operation, its input, the database's
 * version, Hoje and who asks. */
const sharedKey = (name: string, input: unknown) =>
  Effect.gen(function* () {
    const run = yield* Run
    const version = yield* (yield* Sqlite).version
    const access = yield* AccountAccess
    const viewer = [
      yield* Owner,
      access === null ? null : [access.account, access.self],
    ]
    return JSON.stringify([name, input, version, run.today, viewer])
  })

/** Ends the computation of `key` with `exit`: the askers waiting on
 * `deferred` get a copy of the value, or a failure that sends them to
 * compute. */
const settle = <A, E>(
  cache: ResultCache['Service'],
  key: string,
  deferred: Deferred.Deferred<unknown, 'failed'>,
  exit: Exit.Exit<A, E>,
) =>
  Effect.suspend(() => {
    if (cache.running.get(key) === deferred) cache.running.delete(key)
    return Deferred.done(
      deferred,
      Exit.isSuccess(exit)
        ? Exit.succeed(structuredClone(exit.value) as unknown)
        : Exit.fail('failed' as const),
    )
  })

/** The request's warnings and switched-off sources, as one count that only
 * grows. */
const degradation = (run: Run['Service']) =>
  Effect.gen(function* () {
    return (yield* run.warnings).length + (yield* run.disabledSources)
  })
