// One scheduler host. The private report itself claims the UTC date, including
// when the timer catches up after a reboot or two invocations overlap.
import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { prepareDaily, worldHere, withDailyFolder } from './daily-world.ts'
import {
  dailyExitCode,
  runDaily,
  type DailyBuilds,
  type DailyWorld,
  type CancelledPreviousRun,
} from './daily.ts'
import { failureKind } from './failure-kind.ts'

export async function runScheduled(
  folder: string,
  world: DailyWorld,
  prepare: () => Promise<DailyBuilds>,
) {
  const now = world.now()
  const date = now.toISOString().slice(0, 10)
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const path = join(folder, date + '.json')
  const cancelledPrevious: CancelledPreviousRun[] = []
  const incomplete = (outcome: string, reason: string) => ({
    date,
    cancelledPrevious,
    runs: ['tv', 'phone'].map((kind) => ({ kind, outcome, reason })),
  })
  try {
    writeFileSync(
      path,
      JSON.stringify(incomplete('interrupted', 'no_final_report')),
      { flag: 'wx', mode: 0o600 },
    )
  } catch (error) {
    if (failureKind(error) === 'EEXIST') return 0
    throw error
  }
  const save = (report: object) => {
    writeFileSync(path + '.tmp', JSON.stringify(report, null, 2) + '\n', {
      mode: 0o600,
    })
    renameSync(path + '.tmp', path)
  }
  let phase = 'cancel_previous'
  try {
    for (const target of ['tv', 'redmi'] as const)
      if (world.cancelPrevious)
        cancelledPrevious.push(...(await world.cancelPrevious(target, date)))
    phase = 'prepare'
    const builds = await prepare()
    phase = 'measure'
    // A requester cannot probe a keeper's device. Both reservations wait for
    // idle time. Only the separate keeper request uses the signed-in Finder.
    const report = await runDaily(
      {
        now: () => now,
        unavailable: world.unavailable,
        measure: world.measure,
        realSources: world.realSources,
        commits: world.commits,
        issues: world.issues,
      },
      builds,
      'idle',
    )
    save({ ...report, cancelledPrevious })
    return dailyExitCode(report)
  } catch (error) {
    const reason = phase + '_' + failureKind(error)
    save(incomplete(phase === 'measure' ? 'interrupted' : 'not_run', reason))
    console.error('device-suite daily: ' + reason)
    return 2
  }
}

if (import.meta.main) {
  const folder = process.argv[2]
  if (!folder) throw new Error('expected a private report directory')
  process.exitCode = await withDailyFolder(async (work) => {
    const apks = {
      base: join(work, 'release.apk'),
      candidate: join(work, 'master.apk'),
    }
    const world = worldHere({
      apks,
      clipUrl: 'http://127.0.0.1:5181/sustained.mkv',
    })
    return runScheduled(folder, world, () => prepareDaily(apks))
  })
}
