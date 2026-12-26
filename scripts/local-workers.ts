import { availableParallelism, cpus, freemem, loadavg } from 'node:os'

type CpuTimes = Pick<ReturnType<typeof cpus>[number], 'times'>

/** How many cores worked between two readings of `os.cpus()`. */
export function busyCores(
  before: readonly CpuTimes[],
  after: readonly CpuTimes[],
): number {
  const total = (core: CpuTimes | undefined) =>
    Object.values(core?.times ?? {}).reduce((sum, time) => sum + time, 0)
  return after.reduce((busy, core, index) => {
    const elapsed = total(core) - total(before[index])
    const idle = core.times.idle - (before[index]?.times.idle ?? 0)
    return elapsed > 0 ? busy + 1 - idle / elapsed : busy
  }, 0)
}

/** The load average, or on Windows, which has none (`loadavg` gives 0), the
 * cores busy over a quarter of a second. */
export function machineLoad(): number {
  if (process.platform !== 'win32') return loadavg()[0] ?? 0
  const before = cpus()
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250)
  return busyCores(before, cpus())
}

/** How many workers a local test run gets: what the machine has free as it
 * starts, one at least and `most` at most (#2886), because several
 * checkouts run their suites on one machine. `gigabytes` is what a worker
 * takes at its peak. On CI the runner is the run's alone: `most`, or the
 * test runner's own default. */
export function localWorkers(
  gigabytes: number,
  most?: number,
  machine = {
    ci: Boolean(process.env['CI']),
    cores: availableParallelism(),
    load: machineLoad(),
    freeBytes: freemem(),
  },
): number | undefined {
  if (machine.ci) return most
  const free = Math.min(
    most ?? machine.cores - 1,
    machine.cores - machine.load,
    machine.freeBytes / 2 ** 30 / gigabytes,
  )
  return Math.max(1, Math.floor(free))
}
