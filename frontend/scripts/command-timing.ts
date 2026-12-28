// The numbers of a command's timing on the web (#4426, spec #4418): how many
// commands showed the right thing within 100 ms, what each frame cost, and a
// Chrome trace read on the clock of the page. `e2e/first-command.e2e.ts` gives
// the samples; `docs/research/2026-12-27-web-first-command.md` says how to run
// it and what each number covers.

/** At least 95% of the commands, within this. */
const ANSWER_MS = 100
const SHARE = 0.95
/** The mean of the frames' work, and of its slowest 1%. */
const MEAN_MS = 1000 / 165
const LOW_MS = 1000 / 60

/** One command: how long its right picture took, or null when it never came. */
type Time = number | null

/** The value at `share`, by the nearest rank. */
const rank = (sorted: readonly number[], share: number): Time => {
  const value = sorted[Math.max(Math.ceil(sorted.length * share), 1) - 1]
  return value === undefined || value === Infinity ? null : value
}

/** A command that never answered is the slowest of all: a percentile that
 * falls on it is null. */
export function commandTimes(times: readonly Time[]) {
  const sorted = times.map((time) => time ?? Infinity).sort((a, b) => a - b)
  const within = sorted.filter((time) => time <= ANSWER_MS).length
  return {
    samples: sorted.length,
    within,
    failures: times.filter((time) => time === null).length,
    p50: rank(sorted, 0.5),
    p95: rank(sorted, SHARE),
    max: rank(sorted, 1),
    met: sorted.length > 0 && within >= sorted.length * SHARE,
  }
}

const mean = (values: readonly number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length

/** The mean work of the frames and that of their slowest 1%, rounded up. */
export function frameWork(work: readonly number[]) {
  const tail = Math.ceil(work.length * 0.01)
  const slowest = work.toSorted((a, b) => b - a).slice(0, tail)
  const [all, low] = [mean(work), mean(slowest)]
  return {
    frames: work.length,
    mean: all,
    tail,
    low,
    // With no frame both are NaN, which meets nothing.
    meanMet: all <= MEAN_MS,
    lowMet: low <= LOW_MS,
  }
}

/** The longest without a frame, in ms: among the `samples` from `from` on, up
 * to the one that came `within` ms of it. */
export function longestGap(
  samples: readonly { readonly at: number }[],
  from = 0,
  within: number | null = null,
) {
  const seen = samples.filter(
    ({ at }) => at >= from && at - from <= (within ?? Infinity),
  )
  return Math.max(0, ...seen.slice(1).map(({ at }, i) => at - seen[i]!.at))
}

interface TraceEvent {
  readonly name: string
  readonly pid: number
  readonly tid: number
  /** Microseconds, on the trace's own clock. */
  readonly ts: number
  readonly dur?: number
  readonly args?: { readonly name?: string; readonly snapshot?: string }
}

/** A trace on the clock of the page, in ms, by the `performance.mark` named
 * `mark.name`, which the page made at `mark.at`. */
export function readTrace(
  events: readonly TraceEvent[],
  mark: { readonly name: string; readonly at: number },
) {
  const clock = events.find(({ name }) => name === mark.name)
  if (!clock) throw new Error(`the trace has no mark ${mark.name}`)
  const at = (ts: number) => (ts - clock.ts) / 1000 + mark.at
  const named = (name: string) =>
    events.filter((event) => event.name === name).sort((a, b) => a.ts - b.ts)
  const ofPage = (name: string) =>
    named(name)
      .filter(({ pid, tid }) => pid === clock.pid && tid === clock.tid)
      .map(({ ts, dur = 0 }) => ({ from: at(ts), to: at(ts + dur) }))

  // A task may hold another: their union is the time the thread worked.
  const tasks: { from: number; to: number }[] = []
  for (const task of ofPage('RunTask')) {
    const last = tasks.at(-1)
    if (last && task.from <= last.to) last.to = Math.max(last.to, task.to)
    else tasks.push(task)
  }
  let since = -Infinity
  const frames = ofPage('Commit').map(({ to }) => {
    let work = 0
    for (const task of tasks)
      work += Math.max(0, Math.min(task.to, to) - Math.max(task.from, since))
    since = to
    return { at: to, work }
  })
  return {
    /** Each frame the page's main thread gave, and all it worked since the
     * one before, scripts included. */
    frames,
    /** When Chrome drew a frame. */
    drawn: named('DrawFrame').map(({ ts }) => at(ts)),
    pictures: named('Screenshot').flatMap(({ ts, args }) =>
      args?.snapshot ? [{ at: at(ts), jpeg: args.snapshot }] : [],
    ),
  }
}
