// The edge: how the web app, the MCP and the CLI run the engine (ADR 0003).
// Each process builds one `Engine` from its environment variables and runs
// every request through `engine.run`, which gives the request a fresh `Run`
// and turns the result into the CLI contract: exit code 0 and the value, or
// exit code 1 (2 for `invalid_usage`) and `{"error": {"code", "message"}}`.
// Nothing above `packages/engine` writes Effect code to call it.

import { Cause, Effect, Exit, Layer, ManagedRuntime } from 'effect'
import { PredictionJobs, PredictionStore } from '../catalog/PredictionStore.ts'
import { DataStore } from '../data/DataStore.ts'
import { limitWrites } from '../data/limits.ts'
import { nightlyLayer } from '../data/nightly.ts'
import { sqliteDataStore } from '../data/SqliteStore.ts'
import { ShelfCache } from '../recommendation/shelves.ts'
import { DoesTheDogDie } from '../sources/DoesTheDogDie.ts'
import { Omdb } from '../sources/Omdb.ts'
import { Transport } from '../sources/Source.ts'
import { SourceCache } from '../sources/SourceCache.ts'
import { TraktAccess, type TraktConnection } from '../sources/Trakt.ts'
import { Tmdb } from '../sources/Tmdb.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { accessFor } from '../people/visibility.ts'
import { AccountAccess } from './AccountAccess.ts'
import { EngineError, type ErrorCode, type ErrorReason } from './EngineError.ts'
import { Environment, type Vars } from './Environment.ts'
import { Owner } from './Owner.ts'
import { Timing } from './Timing.ts'
import { ResultCache } from './ResultCache.ts'
import { Run } from './Run.ts'
import { Today } from './Today.ts'

/** What every engine operation may require. */
export type EngineServices =
  | Environment
  | Today
  | Sqlite
  | DataStore
  | SourceCache
  | Omdb
  | DoesTheDogDie
  | Tmdb
  | Transport
  | ShelfCache
  | ResultCache
  | PredictionStore

/** The on-demand sources, sharing one cache connection and one transport
 * (the network, or `FILMES_GRAVACOES`). */
const sourcesLayer = Layer.mergeAll(
  Omdb.layer,
  DoesTheDogDie.layer,
  Tmdb.layer,
).pipe(
  Layer.provideMerge(Transport.layer),
  Layer.provideMerge(SourceCache.layer),
)

/** The store `FILMES_DATA_STORE` names: filmes-dados in git, or
 * users.sqlite (#465); either with each Conta's write limit (#527). */
const dataStoreLayer = limitWrites.pipe(
  Layer.provide(
    Layer.unwrap(
      Effect.map(Environment, (env) =>
        env.dataStore === 'sqlite' ? sqliteDataStore : DataStore.git,
      ),
    ),
  ),
)

/** The process-wide services, from the environment variables. The store
 * shares the one `Sqlite` (and so its write lock). With the sqlite store
 * and a backup folder, the nightly backup runs for as long as the engine
 * (`nightly.ts`), unless `nightly` is false (the admin worker's engine,
 * which lives beside the app's). */
export const engineLayer = (
  vars: Vars,
  { nightly = true }: { readonly nightly?: boolean } = {},
): Layer.Layer<EngineServices, EngineError> =>
  (nightly ? nightlyLayer : Layer.empty).pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        Today.layer,
        dataStoreLayer.pipe(Layer.provideMerge(Sqlite.layer)),
        sourcesLayer,
        ShelfCache.layer,
        ResultCache.layer,
        PredictionStore.layer,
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
  /** Hears how long each named part of the call took (`timedPart`, #1085),
   * for the app's `Server-Timing`. */
  readonly onTiming?: (name: string, ms: number) => void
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
    readonly trakt?: TraktConnection
    /** Whether this engine runs the nightly backup; false for a second
     * engine in the same process, as the admin worker's. */
    readonly nightly?: boolean
    /** Who computes a Pessoa's stored Notas previstas (#1703): the app's
     * admin worker. Without it, the call that needs them computes them. */
    readonly predictions?: (person: string) => void
  } = {},
): Engine => {
  const runtime = ManagedRuntime.make(
    engineLayer(vars, { nightly: options.nightly ?? true }),
  )
  return {
    run: async (effect, runOptions = {}) => {
      const exit = await runtime.runPromiseExit(
        Effect.flatMap(accessFor(runOptions), (access) =>
          effect.pipe(
            Effect.provide(Run.layer),
            Effect.provideService(Owner, runOptions.owner ?? null),
            Effect.provideService(Timing, runOptions.onTiming ?? null),
            Effect.provideService(AccountAccess, access),
            Effect.provideService(TraktAccess, options.trakt ?? null),
            Effect.provideService(PredictionJobs, options.predictions ?? null),
          ),
        ),
      )
      return Exit.isSuccess(exit)
        ? { exitCode: 0, output: exit.value }
        : errorOutcome(exit.cause)
    },
    dispose: () => runtime.dispose(),
  }
}
