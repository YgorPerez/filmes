import { restartStoreLayer } from './RestartStore.ts'
import {
  Context,
  Duration,
  Effect,
  Cause,
  Exit,
  Layer,
  ManagedRuntime,
} from 'effect'
import { AniList } from '../sources/AniList.ts'
import { AnimeMapStore } from '../catalog/anime-map.ts'
import { NameReader } from '../catalog/title-names.ts'
import { PredictionJobs, PredictionStore } from '../catalog/predicted.ts'
import { DataStore, sqliteDataStore } from '../data/DataStore.ts'
import { limitWrites } from '../data/yaml.ts'
import { nightlyLayer } from '../data/transfer.ts'
import { dailyReleasesLayer } from '../catalog/daily-releases.ts'
import { reportExpiryLayer } from '../failures/store.ts'
import { speedExpiryLayer } from '../speed/speed.ts'
import {
  lacksEpisodes,
  refreshAddedEpisodes,
  settleOrLog,
} from '../catalog/added-episodes.ts'
import { keepMissingExtras, restoreAddedTitles } from '../catalog/additions.ts'
import {
  HomeJobs,
  type HomeJobRequest,
  type HomeJobResult,
  ShelfCache,
} from '../recommendation/shelves.ts'
import {
  DoesTheDogDie,
  Omdb,
  Transport,
  TraktAccess,
  type TraktConnection,
} from '../sources/Source.ts'
import { LiveServices, type LiveService } from '../sources/connected-service.ts'
import { traktService } from '../sources/trakt-service.ts'
import { Guardian, guardianExpiryLayer } from '../sources/Guardian.ts'
import { SourceCache } from '../sources/SourceCache.ts'
import { Tmdb } from '../sources/Tmdb.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { accessFor } from '../people/people.ts'
import { BackgroundReads } from './BackgroundReads.ts'
import { OpeningReport, type OpeningTimes } from './OpeningClock.ts'
import { AccountAccess, Owner, ResultCache, Run } from './Run.ts'
import { ServiceWake, tellWrites, type WakeReason } from './ServiceWake.ts'
import { undoExpiryLayer } from '../imports/service-undo.ts'
import {
  EngineError,
  type ErrorCode,
  type ErrorReason,
  Environment,
  type Vars,
  Today,
} from './EngineError.ts'

// How long the parts of one engine call took (#1085, map #1070): the app times each `engine.run` whole
// (`Server-Timing`, #888), and a call that does several heavy things, as the Estatísticas' sections, names each
// part with `timedPart`. The edge that wants them passes `onTiming` to `engine.run(op, { onTiming })`; without it,
// nothing is measured.

/** Where a request's part timings go: the name of the part and its
 * milliseconds; `null` when nobody listens. */
export const Timing = Context.Reference<
  ((name: string, ms: number) => void) | null
>('@filmes/engine/runtime/Timing', {
  defaultValue: () => null,
})

/** `effect`, its time reported as the part `name` when the request
 * listens. */
export const timedPart = <A, E, R>(
  name: string,
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
  Effect.gen(function* () {
    const report = yield* Timing
    if (report === null) return yield* effect
    const [took, value] = yield* Effect.timed(effect)
    report(name, Duration.toMillis(took))
    return value
  })

// The edge: how the web app, the MCP and the CLI run the engine (ADR 0003). Each process builds one `Engine` from
// its environment variables and runs every request through `engine.run`, which gives the request a fresh `Run` and
// turns the result into the CLI contract: exit code 0 and the value, or exit code 1 (2 for `invalid_usage`) and
// `{"error": {"code", "message"}}`. Nothing above `packages/engine` writes Effect code to call it.

/** What every engine operation may require. */
export type EngineServices =
  | Environment
  | Today
  | Sqlite
  | DataStore
  | SourceCache
  | Omdb
  | DoesTheDogDie
  | Guardian
  | Tmdb
  | Transport
  | ShelfCache
  | ResultCache
  | BackgroundReads
  | PredictionStore
  | AnimeMapStore
  | AniList

/** The on-demand sources, sharing one cache connection and one transport
 * (the network, or `FILMES_GRAVACOES`). */
const sourcesLayer = Layer.mergeAll(
  Omdb.layer,
  DoesTheDogDie.layer,
  Guardian.layer,
  Tmdb.layer,
).pipe(
  Layer.provideMerge(Transport.layer),
  Layer.provideMerge(SourceCache.layer),
)

/** The store `FILMES_DATA_STORE` names: filmes-dados in git, or
 * users.sqlite (#465); either with each Conta's write limit (#527), and
 * telling who syncs her connected services of what was written (#4232). */
const dataStoreLayer = tellWrites.pipe(
  Layer.provide(limitWrites),
  Layer.provide(
    Layer.unwrap(
      Effect.map(Environment, (env) =>
        env.dataStore === 'sqlite' ? sqliteDataStore : DataStore.git,
      ),
    ),
  ),
)

/** When the engine starts, the films on the list of the Títulos acrescentados
 * that the served database lacks go back in (ADR 0018): a deploy swaps in a
 * snapshot taken before its last minutes of additions. With `ask`, what TMDB
 * says of those that joined before the list kept it (#3808) is asked for in
 * the background: nobody waits for TMDB when the engine starts. Before any
 * request, the marks on an Episódio that a rebuild gave an IMDb id move to it
 * (#4083). */
const restoreLayer = (ask: boolean) =>
  Layer.effectDiscard(
    restoreAddedTitles.pipe(
      Effect.tap((listed) =>
        ask
          ? Effect.andThen(
              settleOrLog(),
              Effect.forkScoped(
                Effect.all(
                  [
                    keepMissingExtras(listed),
                    listed.some(lacksEpisodes)
                      ? refreshAddedEpisodes({ missing: true })
                      : Effect.void,
                  ],
                  { discard: true },
                ),
              ),
            )
          : Effect.void,
      ),
      Effect.provide(Run.layer),
    ),
  )

/** The process-wide services, from the environment variables. The store
 * shares the one `Sqlite` (and so its write lock). With the sqlite store
 * and a backup folder, the nightly backup runs for as long as the engine
 * (`nightly.ts`), and so do the daily read of the Lançamentos, the deletion of expired failure reports and
 * page speeds and what the older Títulos acrescentados lack, unless `nightly` is false (the admin worker's engine, which lives beside
 * the app's). */
export const engineLayer = (
  vars: Vars,
  {
    nightly = true,
    trakt = null,
  }: {
    readonly nightly?: boolean
    /** For what the engine sends by itself (#4083). */
    readonly trakt?: TraktConnection | null
  } = {},
): Layer.Layer<EngineServices, EngineError> =>
  Layer.mergeAll(
    nightly
      ? Layer.mergeAll(
          nightlyLayer,
          dailyReleasesLayer,
          reportExpiryLayer,
          speedExpiryLayer,
          guardianExpiryLayer,
          undoExpiryLayer,
        )
      : Layer.empty,
    restoreLayer(nightly),
  ).pipe(
    Layer.provideMerge(AniList.layer(vars['FILMES_CONNECTIONS_OFF'])),
    Layer.provide(Layer.succeed(TraktAccess, trakt)),
    Layer.provideMerge(
      Layer.mergeAll(
        Today.layer,
        dataStoreLayer.pipe(Layer.provideMerge(Sqlite.layer)),
        sourcesLayer,
        ShelfCache.layer,
        ResultCache.layer,
        BackgroundReads.layer,
        PredictionStore.layer,
        AnimeMapStore.layer,
        restartStoreLayer,
      ),
    ),
    Layer.provideMerge(Environment.layerFrom(vars)),
  )

export interface ErrorOutput {
  readonly error: {
    readonly code: ErrorCode
    readonly message: string
    /** Only on the errors that have one (`ERROR_REASONS`). */
    readonly reason?: ErrorReason
    /** The seconds until another try is taken: only on a PIN (#3675). */
    readonly retryAfter?: number
  }
}

export type Outcome<A> =
  | { readonly exitCode: 0; readonly output: A }
  | { readonly exitCode: 1 | 2; readonly output: ErrorOutput }

/** A failure as the contract shows it. An `EngineError` keeps its code;
 * anything else (a `SqliteError`, a defect, an interruption) is `internal`
 * with the name and message, as Python's `f"{type(erro).__name__}: {erro}"`. */
export const errorOutcome = (cause: Cause.Cause<unknown>): Outcome<never> => {
  const error = Cause.squash(cause)
  if (error instanceof EngineError)
    return {
      exitCode: error.code === 'invalid_usage' ? 2 : 1,
      output: {
        error: {
          code: error.code,
          message: error.message,
          ...(error.reason !== undefined && { reason: error.reason }),
          ...(error.retryAfter !== undefined && {
            retryAfter: error.retryAfter,
          }),
        },
      },
    }
  const message =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : `Error: ${String(error)}`
  return { exitCode: 1, output: { error: { code: 'internal', message } } }
}

export interface RunOptions {
  /** The logged-in Pessoa's slug: the request's Dono (`Owner`). */
  readonly owner?: string
  /** The logged-in Conta (#516): it sees only the Pessoas it has Acesso to
   * and their Sessions. Without it, the Conta that is `owner`; `null`, or
   * neither, sees everything (a script, the Session link). */
  readonly account?: string | null
  /** The slug of the profile someone else opened (#3676): the run is hers,
   * with no more Acesso than she has and none of what takes her own sign-in
   * (`ownSignIn`). It says who the run is alone: an `account`, or another
   * `owner`, is refused. */
  readonly borrowed?: string
  /** With `borrowed`: the slug of who opened it (#3677). The settings of a
   * Casa she is not in stay closed, and of every Casa without it. */
  readonly openedBy?: string
  /** Whose choice of names a title is said by (#4187), when it is not who
   * asks: the profile a device of the Casa has open. */
  readonly reader?: string
  /** Hears how long each named part of the call took (`timedPart`, #1085),
   * for the app's `Server-Timing`. */
  readonly onTiming?: (name: string, ms: number) => void
  /** Hears how long each stage of opening a new Session took, or of preparing
   * its Recomendação (#4541), however it ended, and never whose it was. */
  readonly onOpening?: (times: OpeningTimes) => void
  /** Hears the error itself of a run that ends as `internal` (#2929), for
   * the app's Relatório de falha: the outcome has only its message. */
  readonly onInternal?: (error: unknown) => void
  /** Whoever asked went away: the run stops where it is, and ends as
   * `internal` that `onInternal` does not hear (#4542). */
  readonly signal?: AbortSignal
}

export interface Engine {
  /** Runs one request with its own `Run`. Never rejects: every failure is
   * an `Outcome` with an error. */
  readonly run: <A, E>(
    effect: Effect.Effect<A, E, EngineServices | Run>,
    options?: RunOptions,
  ) => Promise<Outcome<A>>
  /** Closes the process-wide services. */
  readonly dispose: () => Promise<void>
}

/** The engine of a process. The services are built on the first `run`; when
 * the environment is broken (no `FILMES_CONFIG`, a bad `weights.toml`), every
 * `run` returns that error. */
export const makeEngine = (
  vars: Vars,
  options: {
    /** Her Trakt; without it, or with it off, the engine has no Trakt. */
    readonly trakt?: TraktConnection
    /** The other connected services that are on (#4193), after Trakt. */
    readonly services?: readonly LiveService[]
    /** Hears whose documents were written, or read before a Sessão, to sync
     * her connected services a little later (#4232). */
    readonly wake?: (people: readonly string[], why: WakeReason) => void
    /** Whether this engine runs the nightly backup; false for a second
     * engine in the same process, as the admin worker's. */
    readonly nightly?: boolean
    /** Who computes a Pessoa's stored Notas previstas (#1703): the app's
     * admin worker. Without it, the call that needs them computes them. */
    readonly predictions?: (person: string) => void
    /** Who computes the home's Prateleiras (#2795): the app's worker
     * thread. Without it, the call that needs them computes them. */
    readonly home?: (request: HomeJobRequest) => Promise<Outcome<HomeJobResult>>
  } = {},
): Engine => {
  const services = [
    ...(options.trakt === undefined ? [] : [traktService(options.trakt)]),
    ...(options.services ?? []),
  ]
  const runtime = ManagedRuntime.make(
    engineLayer(vars, {
      nightly: options.nightly ?? true,
      trakt: options.trakt ?? null,
    }),
  )
  return {
    run: async (effect, runOptions = {}) => {
      const exit = await runtime.runPromiseExit(
        Effect.flatMap(accessFor(runOptions), (access) =>
          effect.pipe(
            Effect.provide(Run.layer),
            Effect.provideService(
              Owner,
              runOptions.borrowed ?? runOptions.owner ?? null,
            ),
            Effect.provideService(NameReader, runOptions.reader ?? null),
            Effect.provideService(Timing, runOptions.onTiming ?? null),
            Effect.provideService(OpeningReport, runOptions.onOpening ?? null),
            Effect.provideService(AccountAccess, access),
            Effect.provideService(TraktAccess, options.trakt ?? null),
            Effect.provideService(LiveServices, services),
            Effect.provideService(ServiceWake, options.wake ?? null),
            Effect.provideService(PredictionJobs, options.predictions ?? null),
            Effect.provideService(HomeJobs, options.home ?? null),
          ),
        ),
        { signal: runOptions.signal },
      )
      if (Exit.isSuccess(exit)) return { exitCode: 0, output: exit.value }
      const outcome = errorOutcome(exit.cause)
      if (
        outcome.exitCode !== 0 &&
        outcome.output.error.code === 'internal' &&
        !Cause.hasInterruptsOnly(exit.cause)
      )
        runOptions.onInternal?.(Cause.squash(exit.cause))
      return outcome
    },
    dispose: () => runtime.dispose(),
  }
}
