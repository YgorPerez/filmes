import { getPriority, setPriority } from 'node:os'
import { parentPort, workerData } from 'node:worker_threads'
import { galleryJob } from '../catalog/browse.ts'
import { computePredictions } from '../catalog/predicted.ts'
import { makeEngine } from '../runtime/Engine.ts'
import type { Outcome } from '../runtime/outcome.ts'
import { groupJob } from '../households/group-recommendation.ts'
import { homeJob } from '../recommendation/shelves.ts'
import type { AdminJob, WorkerData, WorkerMessage } from './admin-jobs.ts'
import { evaluate, progressTo } from './evaluate.ts'
import { replaySessions } from './replay-sessions.ts'

// The admin worker (#1032): one heavy admin read (`evaluate`, the replay of the Sessions, a Pessoa's stored Notas
// previstas, #1703, the home's Prateleiras, #2795, what the Galeria reads first, #5546) in a worker thread, so the app's event loop keeps serving while it runs. The thread builds its
// own engine from the app's variables, with its own SQLite connections and no nightly backup, runs the one job,
// posts the progress and the outcome to the parent and ends. `admin-jobs.ts` starts it.

const post = (message: WorkerMessage) => parentPort?.postMessage(message)

// On Linux the priority is the thread's, so on one vCPU a request on the
// app's thread goes first; elsewhere it would be the whole process's. Counted
// from the app's own: one that already runs below 5 may not go back up to it.
if (process.platform === 'linux') setPriority(Math.min(19, getPriority() + 5))

const { vars, job } = workerData as WorkerData
let stalePredictions = false
const engine = makeEngine(vars, {
  nightly: false,
  // A home does not wait for a new set of Notas previstas: the app asks for it.
  ...((job.kind === 'home' || job.kind === 'group') && {
    predictions: () => {
      stalePredictions = true
    },
  }),
})
type JobOf<Kind extends AdminJob['kind']> = Extract<AdminJob, { kind: Kind }>
const jobs: {
  [Kind in AdminJob['kind']]: (asked: JobOf<Kind>) => Promise<Outcome<unknown>>
} = {
  home: (asked) => engine.run(homeJob(asked.request, () => stalePredictions)),
  group: (asked) => engine.run(groupJob(asked.request)),
  gallery: () => engine.run(galleryJob),
  replay: () => engine.run(replaySessions),
  predictions: (asked) =>
    engine.run(computePredictions({ person: asked.person })),
  evaluate: (asked) =>
    engine.run(
      evaluate({
        grid: asked.grid,
        onProgress: progressTo((event) => post({ progress: event })),
      }),
    ),
}
const run = <Kind extends AdminJob['kind']>(kind: Kind, asked: JobOf<Kind>) =>
  jobs[kind](asked)
post({ outcome: await run(job.kind, job) })
await engine.dispose()
