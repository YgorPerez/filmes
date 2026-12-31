import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import type { Outcome } from '../runtime/outcome.ts'
import type { Vars } from '../runtime/EngineError.ts'
import type { ComputedPredictions } from '../catalog/predicted.ts'
import type { Evaluation, EvaluationProgress } from './evaluate.ts'
import type {
  HomeJobRequest,
  HomeJobResult,
} from '../recommendation/shelves.ts'
import type {
  GroupJobResult,
  GroupRecommendationRequest,
} from '../households/group-recommendation.ts'
import type { KeptValues } from '../sqlite/Sqlite.ts'
import type { SessionsReplay } from './replay-sessions.ts'

// The heavy admin reads off the caller's event loop (#1032): `evaluate` (with its grid or not) and the replay of
// the Sessions (#553) each run in a worker thread (`admin-worker.ts`) with its own engine, so the app and the MCP
// keep answering while one measures for minutes. One job at a time per process: a second request for the job that
// is running (or waiting) joins it, and a different job waits for the running one to end. A Pessoa's stored Notas
// previstas (#1703) are computed here too, so a Galeria sorted by them never holds a request for the whole
// Catálogo.
//
// The home's Prateleiras (#2795) run here as well, one at a time but in a line of their own: a home never waits
// for an `evaluate` of minutes. Two are never joined here, as a setting may change between them; the engine shares
// the same home's (`sharedRead`). A group's Explorar (Falha 134) takes its turn in that line. What the Galeria reads first (#5546) waits for nothing: the app's start asks for it
// before anything else. Every worker has less CPU priority than the app's thread, and a home's heap has
// a bound of its own, for the container's memory.

/** A heavy read. */
export type AdminJob =
  | { readonly kind: 'home'; readonly request: HomeJobRequest }
  | { readonly kind: 'group'; readonly request: GroupRecommendationRequest }
  | { readonly kind: 'gallery' }
  | { readonly kind: 'evaluate'; readonly grid: boolean }
  | { readonly kind: 'replay' }
  | { readonly kind: 'predictions'; readonly person: string }

/** What the worker is given. */
export interface WorkerData {
  readonly vars: Vars
  readonly job: AdminJob
}

/** What the worker posts: progress events, then the outcome, once. */
export type WorkerMessage =
  | { readonly progress: EvaluationProgress }
  | { readonly outcome: Outcome<unknown> }

export interface AdminJobs {
  /** `evaluate` in the worker; `listen` hears its progress (also when it
   * joins a run that had started). */
  readonly evaluate: (
    grid: boolean,
    listen?: (event: EvaluationProgress) => void,
  ) => Promise<Outcome<Evaluation>>
  /** The replay of the Sessions in the worker. */
  readonly replaySessions: () => Promise<Outcome<SessionsReplay>>
  /** Computes and stores the Pessoa's Notas previstas in the worker. */
  readonly predictions: (
    person: string,
  ) => Promise<Outcome<ComputedPredictions>>
  /** The home's rows in the worker, for `makeEngine`'s `home`. */
  readonly home: (request: HomeJobRequest) => Promise<Outcome<HomeJobResult>>
  /** A group's Explorar in the worker, for `makeEngine`'s `group`. */
  readonly group: (
    request: GroupRecommendationRequest,
  ) => Promise<Outcome<GroupJobResult>>
  /** What the Galeria reads first in the worker, for `makeEngine`'s
   * `gallery`. */
  readonly gallery: () => Promise<Outcome<KeptValues>>
  /** Stops the running workers. */
  readonly dispose: () => Promise<void>
}

/** The worker's entry as the source has it: Node runs the `.ts` itself.
 * A bundled app passes its own (`worker`). */
const SOURCE_WORKER = join(
  dirname(fileURLToPath(import.meta.url)),
  'admin-worker.ts',
)

const internal = (message: string): Outcome<never> => ({
  exitCode: 1,
  output: { error: { code: 'internal', message } },
})

type Entry = {
  readonly listeners: Set<(event: EvaluationProgress) => void>
  readonly outcome: Promise<Outcome<unknown>>
}

/** The old-space bound of a home's worker, in MB. */
const HOME_HEAP_MB = 512

const keyOf = (
  job: Exclude<AdminJob, { kind: 'home' | 'group' | 'gallery' }>,
) =>
  job.kind === 'replay'
    ? 'replay'
    : job.kind === 'predictions'
      ? `predictions:${job.person}`
      : `evaluate:${job.grid}`

/** Runs one job in a new worker thread, which `running` holds while it
 * lives; resolves to its outcome, or to an internal error if it died. */
const spawnWorker = (
  thread: {
    readonly worker: string | URL
    readonly vars: Vars
    readonly running: Set<Worker>
  },
  job: AdminJob,
  listeners: Entry['listeners'],
) =>
  new Promise<Outcome<unknown>>((resolve) => {
    const { worker, vars, running } = thread
    const spawned = new Worker(worker, {
      workerData: { vars, job } satisfies WorkerData,
      ...((job.kind === 'home' || job.kind === 'group') && {
        resourceLimits: { maxOldGenerationSizeMb: HOME_HEAP_MB },
      }),
    })
    running.add(spawned)
    let outcome: Outcome<unknown> | undefined
    spawned.on('message', (message: WorkerMessage) => {
      if ('outcome' in message) outcome = message.outcome
      else for (const listen of listeners) listen(message.progress)
    })
    spawned.on('error', (error) => {
      outcome ??= internal(`${error.name}: ${error.message}`)
    })
    spawned.on('exit', (code) => {
      running.delete(spawned)
      resolve(outcome ?? internal(`admin worker exited with code ${code}`))
    })
  })

/** The process's admin jobs on the engine of `vars`. `worker` is the
 * worker's entry file; the source's by default. */
export function makeAdminJobs(
  vars: Vars,
  options: { readonly worker?: string | URL } = {},
): AdminJobs {
  const worker = options.worker ?? SOURCE_WORKER
  const entries = new Map<string, Entry>()
  const running = new Set<Worker>()
  // The jobs run one after another: each waits for the one before.
  let queue: Promise<unknown> = Promise.resolve()
  let homes: Promise<unknown> = Promise.resolve()

  const spawn = (job: AdminJob, entry: Pick<Entry, 'listeners'>) =>
    spawnWorker({ worker, vars, running }, job, entry.listeners)

  // A catalog swap invalidates stored predictions. Each home can ask for
  // their refresh just as the next home starts. Both workers build the same
  // taste neighbourhoods in separate heaps. Give them one turn between them,
  // but only once a refresh reaches the front of the admin queue: a home
  // must never wait for evaluate or replay (#5242).
  const withHome = (job: AdminJob, listeners: Entry['listeners']) => {
    const outcome = homes.then(() => spawn(job, { listeners }))
    homes = outcome
    return outcome
  }

  const run = (
    job: Parameters<typeof keyOf>[0],
    listen?: (event: EvaluationProgress) => void,
  ): Promise<Outcome<unknown>> => {
    const key = keyOf(job)
    const joined = entries.get(key)
    if (joined) {
      if (listen) joined.listeners.add(listen)
      return joined.outcome
    }
    const listeners = new Set(listen ? [listen] : [])
    const outcome = queue
      .then(() =>
        job.kind === 'predictions'
          ? withHome(job, listeners)
          : spawn(job, { listeners }),
      )
      .finally(() => entries.delete(key))
    queue = outcome
    entries.set(key, { listeners, outcome })
    return outcome
  }

  return {
    evaluate: (grid, listen) =>
      run({ kind: 'evaluate', grid }, listen) as Promise<Outcome<Evaluation>>,
    replaySessions: () =>
      run({ kind: 'replay' }) as Promise<Outcome<SessionsReplay>>,
    predictions: (person) =>
      run({ kind: 'predictions', person }) as Promise<
        Outcome<ComputedPredictions>
      >,
    home: (request) =>
      withHome({ kind: 'home', request }, new Set()) as Promise<
        Outcome<HomeJobResult>
      >,
    group: (request) =>
      withHome({ kind: 'group', request }, new Set()) as Promise<
        Outcome<GroupJobResult>
      >,
    gallery: () =>
      spawn({ kind: 'gallery' }, { listeners: new Set() }) as Promise<
        Outcome<KeptValues>
      >,
    dispose: async () => {
      await Promise.all([...running].map((thread) => thread.terminate()))
    },
  }
}
