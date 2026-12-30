import {
  Clock,
  Context,
  Deferred,
  Effect,
  Exit,
  Layer,
  Ref,
  Semaphore,
} from 'effect'
import {
  type Connection,
  type SqliteError,
  type CacheScope,
  Sqlite,
} from '../sqlite/Sqlite.ts'
import {
  Today,
  Environment,
  engineError,
  type EngineError,
} from './EngineError.ts'
import { openingStage } from './OpeningClock.ts'
import { makeRankingTurns } from './RankingTurns.ts'
import { type Access, AccountAccess, Owner } from './Owner.ts'

// The account of a request and the Pessoas it may see (#516, map #458, ADR 0010): the edge passes the Conta
// (`engine.run(op, { account })`), or the logged-in Pessoa (`owner`), whose own Conta it is. Without either (a
// script, the tests, the Session link, which its HMAC already scopes), or a Dono of before sign-up who has no Conta
// yet, the request sees everything, as before accounts.

export { AccountAccess, type Access, Owner }

/** The request's Acesso when a Conta is behind it, or `null`: with none, or
 * in a profile that has no Conta. What takes one asks this. */
export const accountBehind = Effect.map(AccountAccess, (access) =>
  access?.account ? access : null,
)

/** Fails in a profile someone else opened (#3676): what follows takes her
 * own sign-in. */
export const ownSignIn = Effect.flatMap(AccountAccess, (access) =>
  access?.borrowed
    ? engineError(
        'invalid_usage',
        'Isto só abre com a entrada da própria Pessoa.',
        'borrowed_profile',
      )
    : Effect.void,
)

/** Who asks, for a cache key. */
const viewerKey = (owner: string | null, access: Access | null) => [
  owner,
  access && [access.account, access.self, access.borrowed === true],
]

// The Dono of a request (#76 §6.4): who "dono" is, who opens a Session, and who signs the filmes-dados commit, and
// "Você" on the Cartaz. Several Pessoas may be Donos (#131): it is the one logged in to the app or the MCP, which
// the edge passes to `engine.run(op, { owner })`. Without one (a script, the tests), the first slug with `dono = 1`
// stands in, as Python's single Dono did.

/** The request's Dono: the logged-in Pessoa, or else the database's first
 * Pessoa with `dono = 1`, or `null` when there is none. */
export const ownerOf = (
  db: Connection,
): Effect.Effect<string | null, SqliteError> =>
  Effect.gen(function* () {
    const owner = yield* Owner
    if (owner !== null) return owner
    const row = yield* db.get(
      'SELECT slug FROM pessoas WHERE dono = 1 ORDER BY slug',
    )
    return row ? String(row['slug']) : null
  })

// One request's state: what a Python process had for free by living for one command. A long-lived server shares its
// layers between requests, so what must not leak from one request to the next lives here, built fresh by
// `Engine.run` for each one:
//
// - today, fixed when the request starts (a request never sees two dates);
// - the warnings (`avisos`) the request returns, in the order given;
// - the on-demand sources switched off for the rest of the request after a
//   failure (Python's "desligada até o fim da execução");
// - how many times each recorded failure (`<key>.falha.json`) has failed
//   in this request, which its `vezes` limits.

/**
 * Request-scoped by design: a process-wide service whose methods need the
 * request's state (the on-demand sources) asks for it from every caller.
 *
 * @effect-leakable-service
 */
export class Run extends Context.Service<
  Run,
  {
    /** Today as `YYYY-MM-DD`, the same for the whole request. */
    readonly today: string
    /** Adds a warning to the request's list. */
    readonly warn: (text: string) => Effect.Effect<void>
    /** The warnings so far, in order. */
    readonly warnings: Effect.Effect<ReadonlyArray<string>>
    /** Switches a source (`omdb`, `ddd`, `tmdb`...) off until the request
     * ends; `failure` is the kind when it did not answer (not when it has
     * no key), never an error's own words. */
    readonly disableSource: (
      source: string,
      failure?: string,
    ) => Effect.Effect<void>
    readonly isSourceDisabled: (source: string) => Effect.Effect<boolean>
    /** Whether this is the first slow answer of `source` in the request, so
     * the log says it once. */
    readonly firstSlowAnswer: (source: string) => Effect.Effect<boolean>
    /** Counts one more question left with no answer by a source that failed
     * before it; nothing for one that is only without its key. */
    readonly leaveUnanswered: (source: string) => Effect.Effect<void>
    /** How many times a source went off or left a question with no answer:
     * what was read between two equal counts lacks nothing. */
    readonly missed: Effect.Effect<number>
    /** The same count, only of the sources that did not answer. */
    readonly missedByFailure: Effect.Effect<number>
    /** How the first of them failed. */
    readonly failure: Effect.Effect<string | undefined>
    /** How each source that did not answer failed. */
    readonly failures: Effect.Effect<ReadonlyMap<string, string>>
    /** How `source` failed, when it did. */
    readonly failureOf: (source: string) => Effect.Effect<string | undefined>
    /** Counts one more failure of a recorded answer (`source`, `key`) and
     * gives how many there were before it. */
    readonly countRecordedFailure: (
      source: string,
      key: string,
    ) => Effect.Effect<number>
  }
>()('@filmes/engine/runtime/Run') {
  static readonly layer: Layer.Layer<Run, never, Today> = Layer.effect(
    Run,
    Effect.gen(function* () {
      const today = yield* (yield* Today).date
      const warnings = yield* Ref.make<ReadonlyArray<string>>([])
      const disabled = yield* Ref.make<ReadonlySet<string>>(new Set())
      const failed = yield* Ref.make<ReadonlyMap<string, string>>(new Map())
      const slow = yield* Ref.make<ReadonlySet<string>>(new Set())
      const missed = yield* Ref.make({ all: 0, byFailure: 0 })
      const miss = (byFailure: boolean) =>
        Ref.update(missed, (count) => ({
          all: count.all + 1,
          byFailure: count.byFailure + (byFailure ? 1 : 0),
        }))
      const recordedFailures = yield* Ref.make<ReadonlyMap<string, number>>(
        new Map(),
      )
      return Run.of({
        today,
        warn: (text) => Ref.update(warnings, (list) => [...list, text]),
        warnings: Ref.get(warnings),
        disableSource: (source, failure) =>
          Effect.andThen(
            Ref.update(disabled, (set) => new Set([...set, source])),
            Effect.andThen(
              failure === undefined
                ? Effect.void
                : Ref.update(
                    failed,
                    (map) => new Map([...map, [source, failure]]),
                  ),
              miss(failure !== undefined),
            ),
          ),
        isSourceDisabled: (source) =>
          Effect.map(Ref.get(disabled), (set) => set.has(source)),
        firstSlowAnswer: (source) =>
          Ref.modify(slow, (set) => [
            !set.has(source),
            new Set([...set, source]),
          ]),
        leaveUnanswered: (source) =>
          Effect.flatMap(Ref.get(failed), (map) =>
            map.has(source) ? miss(true) : Effect.void,
          ),
        missed: Effect.map(Ref.get(missed), (count) => count.all),
        missedByFailure: Effect.map(
          Ref.get(missed),
          (count) => count.byFailure,
        ),
        failure: Effect.map(Ref.get(failed), (map) => [...map.values()][0]),
        failures: Ref.get(failed),
        failureOf: (source) =>
          Effect.map(Ref.get(failed), (map) => map.get(source)),
        countRecordedFailure: (source, key) =>
          Ref.modify(recordedFailures, (counts) => {
            const id = `${source}\0${key}`
            const before = counts.get(id) ?? 0
            return [before, new Map([...counts, [id, before + 1]])]
          }),
      })
    }),
  )
}

/** Today as the request sees it (`YYYY-MM-DD`), for a screen that says
 * "hoje" or "ontem" without reading the clock itself. */
export const requestToday: Effect.Effect<string, never, Run> = Effect.gen(
  function* () {
    return (yield* Run).today
  },
)

// The cache of heavy read results (#890, map #887): a Galeria page, the seed grid, the Lançamentos, the film and
// name pages. The process keeps the results it computed, keyed on the operation, its input, what the database can
// show (`Sqlite.version`: the file, its writes and this process's writes to the derived database, filmes-dados and
// users.sqlite), today and, for an operation that depends on who asks, the logged-in Pessoa and Conta. Writes in
// the requested scope, reloads and file swaps change the version.
//
// A result is kept only when the request got no new warning, switched no source off and left no question with no answer
// while computing it: a failed on-demand source is never remembered, however many times one request reads it. The config (`FILMES_CONFIG`) is not in the key: it changes only with a
// deploy, which starts a new process.
//
// The bound is `FILMES_RESULT_CACHE_MB`, counted by the result's JSON length; the least recently used result goes
// first. Read-only cachedRead hits reuse the stored reference. Mutable callers opt into cloning on reads and writes
// with clone: true. sharedRead defaults to cloning.

/** A result bigger than this part of the bound is not kept. */
const LARGEST_SHARE = 4

interface Entry {
  readonly value: unknown
  readonly bytes: number
  /** When it stops serving, in the clock's milliseconds; absent, never. */
  readonly until: number | undefined
}

/** What an entry takes, by its JSON, at two bytes a character. */
const sizeOf = (key: string, value: unknown) =>
  2 * (key.length + (JSON.stringify(value)?.length ?? 0))

/** A computation of `sharedRead` still running. */
interface Running {
  readonly done: Deferred.Deferred<unknown, 'failed'>
  readonly joined: (() => void) | undefined
}

export class ResultCache extends Context.Service<
  ResultCache,
  {
    /** The result kept under `key`, if any. Read-only hits return the kept
     * reference directly unless `clone` is true. One kept `until` a time
     * is found only by a caller whose `now` is before it. */
    readonly get: (
      key: string,
      options?: { readonly clone?: boolean; readonly now?: number },
    ) => { readonly value: unknown } | undefined
    /** Keeps `value` under `key`, when it fits. */
    readonly set: (
      key: string,
      value: unknown,
      options?: { readonly clone?: boolean; readonly until?: number },
    ) => void
    /** The computations of `sharedRead` still running, by key. */
    readonly running: Map<string, Running>
    /** The place of the Recomendação computed ahead of its open (#4542),
     * which only a preparation takes. There is one: every request shares a
     * single thread, so two would end no sooner and take more of it from an
     * open. */
    readonly preparing: Semaphore.Semaphore
    /** How that preparation steps aside for the rankings someone waits for. */
    readonly turns: ReturnType<typeof makeRankingTurns>
    /** The homes made again after a Sessão opened (#4864): one at a time in
     * the whole process, behind the ones somebody waits for (`turns`), and
     * the newest remake of each Casa, which ends the one before it. */
    readonly homes: {
      readonly place: Semaphore.Semaphore
      readonly turns: ReturnType<typeof makeRankingTurns>
      readonly newest: Map<string, object>
    }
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
          preparing: Semaphore.makeUnsafe(1),
          turns: makeRankingTurns(),
          homes: {
            place: Semaphore.makeUnsafe(1),
            turns: makeRankingTurns(),
            newest: new Map(),
          },
          get: (key, options) => {
            const entry = entries.get(key)
            if (entry === undefined) return undefined
            const { until } = entry
            if (until !== undefined && !(Number(options?.now) < until))
              return undefined
            entries.delete(key)
            entries.set(key, entry)
            return {
              value: options?.clone
                ? structuredClone(entry.value)
                : entry.value,
            }
          },
          set: (key, value, options) => {
            if (limit === 0) return
            const bytes = sizeOf(key, value)
            if (bytes > limit / LARGEST_SHARE) return
            drop(key)
            entries.set(key, {
              value: options?.clone ? structuredClone(value) : value,
              bytes,
              until: options?.until,
            })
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

interface CachedOptions {
  /** Whether the result depends on who asks (the Dono's Notas, Já vistos
   * or watchlist, the Pessoas the Conta sees): then the key has the
   * logged-in Pessoa and Conta. */
  readonly perViewer: boolean
  /** Domain invalidation scope; defaults to `{ catalog: true }` when
   * `perViewer` is false, or `{ all: true }` when true. */
  readonly scope?: CacheScope
  /** Whether callers may mutate the returned value (default false: read-only
   * hits skip `structuredClone`). */
  readonly clone?: boolean
}

const resolveScope = (scope: CacheScope, owner: string | null): CacheScope => {
  if (!scope.viewer || owner === null) return scope
  const people = scope.people ? [...scope.people, owner] : [owner]
  return { ...scope, people }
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
    const owner = yield* Owner
    const rawScope: CacheScope =
      options.scope ?? (options.perViewer ? { all: true } : { catalog: true })
    const version = yield* (yield* Sqlite).versionFor(
      resolveScope(rawScope, owner),
    )
    const access = yield* AccountAccess
    const viewer = options.perViewer ? viewerKey(owner, access) : null
    const key = JSON.stringify([name, input, version, run.today, viewer])
    const clone = options.clone === true
    const kept = cache.get(key, { clone })
    if (kept !== undefined) return kept.value as A
    const before = yield* degradation(run)
    const value = yield* effect
    if ((yield* degradation(run)) === before) cache.set(key, value, { clone })
    return value
  })

interface SharedOptions {
  /** Domain invalidation scope (defaults to `{ all: true }`). */
  readonly scope?: CacheScope
  /** Whether the key includes the logged-in viewer (default true). */
  readonly perViewer?: boolean
  /** Whether to `structuredClone` shared values (default true for mutable
   * recommendations; set false for read-only payloads). */
  readonly clone?: boolean
  /** For how many milliseconds a result that lacks the answer of a source
   * serves (#2686); absent, it is not kept. */
  readonly incompleteFor?: number
  /** Runs when the result comes from another request: `waited` for, or
   * `reused`. */
  readonly taken?: (how: 'waited' | 'reused') => Effect.Effect<void>
  /** Called when another request starts to wait for this computation. */
  readonly joined?: () => void
}

/** `effect`, the operation `name` on `input` for the logged-in Pessoa and
 * Conta, shared between requests (#1583): one that asks while another
 * computes it waits for that one instead of starting a second, and a
 * result computed on the same data is reused. Unlike `cachedRead`, a
 * result with warnings is kept (they are part of it, as a Recomendação's
 * are, a source without its key too); one computed while a source did not
 * answer is not, or only for `incompleteFor`. A failed or
 * interrupted computation leaves nothing: the next asker computes. */
export const sharedRead = <A, E, R>(
  name: string,
  input: unknown,
  effect: Effect.Effect<A, E, R>,
  options: SharedOptions = {},
): Effect.Effect<
  A,
  E | EngineError | SqliteError,
  R | ResultCache | Sqlite | Run
> =>
  Effect.gen(function* () {
    const cache = yield* ResultCache
    const run = yield* Run
    const clone = options.clone ?? true
    const taken = options.taken ?? (() => Effect.void)
    const key = yield* sharedKey(name, input, options)
    const before = yield* run.missedByFailure
    const now = yield* Clock.currentTimeMillis
    const keep = (value: A) =>
      Effect.gen(function* () {
        if ((yield* run.missedByFailure) === before)
          return cache.set(key, value, { clone })
        if (options.incompleteFor === undefined) return
        const until = (yield* Clock.currentTimeMillis) + options.incompleteFor
        cache.set(key, value, { clone, until })
      })
    // Looks and takes the computation in one step, or two would start it,
    // and no interruption (a page that went away) leaves its askers waiting.
    const turn = Effect.uninterruptibleMask(
      (restore): Effect.Effect<{ readonly value: A } | undefined, E, R> => {
        const running = cache.running.get(key)
        if (running !== undefined)
          return Effect.match(
            Effect.tap(restore(waitFor(running)), () => taken('waited')),
            {
              onSuccess: (value) => ({
                value: (clone ? structuredClone(value) : value) as A,
              }),
              onFailure: () => undefined,
            },
          )
        const kept = cache.get(key, { clone, now })
        if (kept !== undefined)
          return Effect.as(taken('reused'), { value: kept.value as A })
        const deferred = Deferred.makeUnsafe<unknown, 'failed'>()
        cache.running.set(key, { done: deferred, joined: options.joined })
        return restore(effect).pipe(
          Effect.tap(keep),
          Effect.onExit((exit) => settle(cache, key, deferred, exit, clone)),
          Effect.map((value) => ({ value })),
        )
      },
    )
    // The one it waited for ended with nothing: the next to look computes.
    for (;;) {
      const found = yield* turn
      if (found !== undefined) return found.value
    }
  })

/** What `sharedRead` would reuse now, if anything; it starts nothing and waits
 * for nobody. */
export const readyRead = <A>(
  name: string,
  input: unknown,
  options: Pick<SharedOptions, 'scope' | 'perViewer'>,
) =>
  Effect.gen(function* () {
    const key = yield* sharedKey(name, input, options)
    const now = yield* Clock.currentTimeMillis
    return (yield* ResultCache).get(key, { now }) as
      | { readonly value: A }
      | undefined
  })

/** Waits for a computation of another request, which is told of it. */
const waitFor = ({ done, joined }: Running) =>
  openingStage(
    'waiting',
    Effect.suspend(() => {
      joined?.()
      return Deferred.await(done)
    }),
  )

/** The key of `sharedRead`: the operation, its input, the database's
 * scoped version, Hoje and (when `perViewer`) who asks. */
export const sharedKey = (
  name: string,
  input: unknown,
  options: Pick<SharedOptions, 'scope' | 'perViewer'>,
) =>
  Effect.gen(function* () {
    const run = yield* Run
    const owner = yield* Owner
    const version = yield* (yield* Sqlite).versionFor(
      resolveScope(options.scope ?? { all: true }, owner),
    )
    const perViewer = options.perViewer ?? true
    const access = yield* AccountAccess
    const viewer = perViewer ? viewerKey(owner, access) : null
    return JSON.stringify([name, input, version, run.today, viewer])
  })

/** Ends the computation of `key` with `exit`: the askers waiting on
 * `deferred` get a copy (or read-only ref) of the value, or a failure that
 * sends them to compute. */
const settle = <A, E>(
  cache: ResultCache['Service'],
  key: string,
  deferred: Deferred.Deferred<unknown, 'failed'>,
  exit: Exit.Exit<A, E>,
  clone: boolean,
) =>
  Effect.suspend(() => {
    if (cache.running.get(key)?.done === deferred) cache.running.delete(key)
    return Deferred.done(
      deferred,
      Exit.isSuccess(exit)
        ? Exit.succeed(
            (clone ? structuredClone(exit.value) : exit.value) as unknown,
          )
        : Exit.fail('failed' as const),
    )
  })

/** The request's warnings and the questions no source answered, as one count
 * that only grows. */
const degradation = (run: Run['Service']) =>
  Effect.gen(function* () {
    return (yield* run.warnings).length + (yield* run.missed)
  })
