// The heavy admin reads off the caller's event loop (#1032): `evaluate`
// (with its grid or not) and the replay of the Sessions (#553) each run in
// a worker thread (`admin-worker.ts`) with its own engine, so the app and
// the MCP keep answering while one measures for minutes. One job at a time
// per process: a second request for the job that is running (or waiting)
// joins it, and a different job waits for the running one to end. A
// Pessoa's stored Notas previstas (#1703) are computed here too, so a
// Galeria sorted by them never holds a request for the whole Catálogo.

import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import type { Outcome } from '../runtime/Engine.ts'
import type { Vars } from '../runtime/Environment.ts'
import type { ComputedPredictions } from '../catalog/stored-predictions.ts'
import type { Evaluation, EvaluationProgress } from './evaluate.ts'
import type { SessionsReplay } from './replay-sessions.ts'

/** A heavy admin read. */
export type AdminJob =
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
  /** Stops the running worker, if any. */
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

const keyOf = (job: AdminJob) =>
  job.kind === 'replay'
    ? 'replay'
    : job.kind === 'predictions'
      ? `predictions:${job.person}`
      : `evaluate:${job.grid}`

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

  const spawn = (job: AdminJob, entry: Pick<Entry, 'listeners'>) =>
    new Promise<Outcome<unknown>>((resolve) => {
      const thread = new Worker(worker, {
        workerData: { vars, job } satisfies WorkerData,
      })
      running.add(thread)
      let outcome: Outcome<unknown> | undefined
      thread.on('message', (message: WorkerMessage) => {
        if ('outcome' in message) outcome = message.outcome
        else for (const listen of entry.listeners) listen(message.progress)
      })
      thread.on('error', (error) => {
        outcome ??= internal(`${error.name}: ${error.message}`)
      })
      thread.on('exit', (code) => {
        running.delete(thread)
        resolve(outcome ?? internal(`admin worker exited with code ${code}`))
      })
    })

  const run = (
    job: AdminJob,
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
      .then(() => spawn(job, { listeners }))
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
    dispose: async () => {
      await Promise.all([...running].map((thread) => thread.terminate()))
    },
  }
}
