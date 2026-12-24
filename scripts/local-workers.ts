import { availableParallelism, freemem, loadavg } from 'node:os'

/** How many workers a local test run gets: what the machine has free as it
 * starts, one at least and `most` at most (#2886), because several
 * checkouts run their suites on one machine. `gigabytes` is what a worker
 * takes at its peak. On CI the runner is the run's alone: `most`, or the
 * test runner's own default. Windows has no load average; there only the
 * memory counts. */
export function localWorkers(
  gigabytes: number,
  most?: number,
  machine = {
    ci: Boolean(process.env['CI']),
    cores: availableParallelism(),
    load: loadavg()[0] ?? 0,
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
