// What the last playback starts say of each mode (#4329, spec #4323): 95 of
// the last 100 conclusive real ones must pass. Modes are never put together,
// and neither are real starts, own copies and test runs. Only counts and
// medians leave here, never a row (ADR 0010).
import type { KeptStart } from '@filmes/engine'
import {
  PLAYBACK_MODES,
  START_ELAPSED,
  START_STAGES,
  STEADY_MS,
  type PlaybackMode,
  type StartSample,
} from '@filmes/finder/playback-start'
import { SLOW_START_MS } from '@filmes/finder/playback-outcome'

const WINDOW = 100
const GOAL = 95

/** Of how many starts, and the time half of them took or beat. */
type Median = { count: number; medianMs: number }

type Summary = {
  diagnostics: {
    starts: number
    retried: number
    retries: number
    spans: Record<string, Median>
    elapsed: Record<string, Median>
  }
  conclusive: number
  passed: number
  missed: number
  /** The misses she gave up waiting for, by whether they were late already. */
  cancelled: { before8s: number; after8s: number }
  /** The rest of the misses, by reason. */
  otherMisses: Record<string, number>
  /** Those among the conclusive ones in time, by reason: not of the 100. */
  inconclusive: Record<string, number>
  /** Those of them that nobody measured whole: any may have been a miss. */
  unmeasured: number
  /** How many of the last 100 would have passed had they all been. */
  passedAtWorst: number
  /** Until the film began, late ones included; for a Cast, at the least. */
  start?: Median
  /** For a Cast, at the most, where something bounds it. */
  startAtMost?: Median
  /** Conclusive ones that no median has: the film never began. */
  neverStarted: number
  /** They overlap: never add them up. */
  stages: Record<string, Median>
  /** The days of the oldest and the newest start counted. */
  from?: string
  to?: string
}

type Goal = {
  /** Fewer than 100 conclusive starts in the 30 days kept. */
  partial: boolean
  /** Nobody can say while it is partial, nor while the unmeasured ones could
   * take it back. */
  goalMet: boolean | null
}

function median(times: readonly (number | null | undefined)[]) {
  const known = times
    .filter((ms): ms is number => typeof ms === 'number')
    .sort((a, b) => a - b)
  const medianMs = known[Math.ceil(known.length / 2) - 1]
  return medianMs === undefined ? undefined : { count: known.length, medianMs }
}

function byReason(starts: readonly KeptStart[]) {
  const counts: Record<string, number> = {}
  for (const { reason } of starts) {
    const why = reason ?? 'unknown'
    counts[why] = (counts[why] ?? 0) + 1
  }
  return counts
}

const isPass = ({ verdict }: KeptStart) => verdict === 'passed'
const isMiss = ({ verdict }: KeptStart) => verdict === 'missed'
const isConclusive = (start: KeptStart) => isPass(start) || isMiss(start)
/** Of one that is not conclusive. */
const isUnmeasured = ({ reason }: KeptStart) =>
  reason === null || reason === 'unmeasured'

/** From the oldest of the last 100 conclusive starts on; from the first one
 * when there are fewer. */
function reached(starts: readonly KeptStart[]) {
  const places = starts.flatMap((start, place) =>
    isConclusive(start) ? [place] : [],
  )
  return places.length < WINDOW ? starts : starts.slice(places.at(-WINDOW))
}

/** `starts` are of one mode and one sample, the oldest first. */
function summaryOf(starts: readonly KeptStart[]): Summary {
  const within = reached(starts)
  const conclusive = within.filter(isConclusive)
  const misses = conclusive.filter(isMiss)
  const inconclusive = within.filter((s) => !isConclusive(s))
  const mayCount = within.filter((s) => isConclusive(s) || isUnmeasured(s))
  const gaveUp = misses.filter((s) => s.cancelled)
  const before8s = gaveUp.filter((s) => s.reason === 'cancelled').length
  const start = median(conclusive.map((s) => s.startMs))
  const startAtMost = median(conclusive.map((s) => s.startByMs))
  function timings(rows: readonly KeptStart[], keys: readonly string[]) {
    return Object.fromEntries(
      keys.flatMap((key) => {
        const times = median(rows.map((s) => s.stages[key]))
        return times ? [[key, times] as const] : []
      }),
    )
  }
  return {
    diagnostics: {
      starts: within.length,
      retried: within.filter((s) => s.retries > 0).length,
      retries: within.reduce((sum, s) => sum + s.retries, 0),
      spans: timings(within, START_STAGES),
      elapsed: timings(within, START_ELAPSED),
    },
    conclusive: conclusive.length,
    passed: conclusive.length - misses.length,
    missed: misses.length,
    cancelled: { before8s, after8s: gaveUp.length - before8s },
    otherMisses: byReason(misses.filter((s) => !s.cancelled)),
    inconclusive: byReason(inconclusive),
    unmeasured: mayCount.length - conclusive.length,
    passedAtWorst: mayCount.slice(-WINDOW).filter(isPass).length,
    ...(start && { start }),
    ...(startAtMost && { startAtMost }),
    neverStarted: conclusive.length - (start?.count ?? 0),
    stages: timings(conclusive, START_STAGES),
    from: within[0]?.day,
    to: within.at(-1)?.day,
  }
}

function goalOf({ conclusive, passed, passedAtWorst }: Summary): Goal {
  const partial = conclusive < WINDOW
  const sure = passed < GOAL || passedAtWorst >= GOAL
  return { partial, goalMet: partial || !sure ? null : passed >= GOAL }
}

/** What the starts of the last 30 days, the oldest first, say of each mode. */
export function lastStarts(starts: readonly KeptStart[]) {
  const modesOf = <A>(sample: StartSample, tell: (summary: Summary) => A) =>
    Object.fromEntries(
      PLAYBACK_MODES.flatMap((mode) => {
        const own = starts.filter(
          (start) => start.mode === mode && start.sample === sample,
        )
        return own.length > 0 ? [[mode, tell(summaryOf(own))]] : []
      }),
    ) as Partial<Record<PlaybackMode, A>>
  const real = modesOf('real', (summary) => ({
    ...goalOf(summary),
    ...summary,
  }))
  const asIs = (summary: Summary) => summary
  return {
    goal: {
      passes: GOAL,
      of: WINDOW,
      startMs: SLOW_START_MS,
      steadyMs: STEADY_MS,
    },
    real,
    /** No real start in 30 days: nothing is known of them. */
    withoutStarts: PLAYBACK_MODES.filter((mode) => !real[mode]),
    ownCopy: modesOf('own-copy', asIs),
    controlled: modesOf('controlled', asIs),
    controls: {
      cold: modesOf('cold', asIs),
      warm: modesOf('warm', asIs),
      resumed: modesOf('resumed', asIs),
    },
  }
}
