// The admin worker (#1032): one heavy admin read (`evaluate`, the replay of
// the Sessions, a Pessoa's stored Notas previstas, #1703) in a worker thread, so the app's event loop keeps serving
// while it runs. The thread builds its own engine from the app's variables,
// with its own SQLite connections and no nightly backup, runs the one job,
// posts the progress and the outcome to the parent and ends.
// `admin-jobs.ts` starts it.

import { parentPort, workerData } from 'node:worker_threads'
import { computePredictions } from '../catalog/stored-predictions.ts'
import { makeEngine } from '../runtime/Engine.ts'
import type { AdminJob, WorkerData, WorkerMessage } from './admin-jobs.ts'
import { evaluate, progressTo } from './evaluate.ts'
import { replaySessions } from './replay-sessions.ts'

const post = (message: WorkerMessage) => parentPort?.postMessage(message)

const { vars, job } = workerData as WorkerData
const engine = makeEngine(vars, { nightly: false })
const run = (asked: AdminJob) =>
  asked.kind === 'replay'
    ? engine.run(replaySessions)
    : asked.kind === 'predictions'
      ? engine.run(computePredictions({ person: asked.person }))
      : engine.run(
          evaluate({
            grid: asked.grid,
            onProgress: progressTo((event) => post({ progress: event })),
          }),
        )
post({ outcome: await run(job) })
await engine.dispose()
