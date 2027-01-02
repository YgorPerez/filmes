import type { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { Run } from '../runtime/Run.ts'
import type { ClosedStart } from './starts.ts'
import { withSpeeds } from './speed.ts'

// The totals of the playback starts by mode, version, route and opening (#6270, spec #6262), for whoever compares them.
// They are safe by their shape, with no record of who asked what (ADR 0010, "Playback cohorts"):
//
// - Only whole UTC weeks count, and only once nothing can change them: a start is told for up to seven days after it
//   happened. So a week is the same in every answer until it leaves whole, as its first day expires.
// - The plays of a week are split once into parts of at least `MINIMUM`. Every answer adds up whole parts, so adding
//   and subtracting answers only ever gives whole parts again. A filter that would cut a part is dropped, and named.
// - Each part is rounded before anything is added to it.

/** The fewest plays a part has. They are plays and not people: nothing kept says whose they were. */
const MINIMUM = 20
/** Counts are told in multiples of it, rounded down. */
const STEP = 5
const DAY_MS = 86_400_000
/** For how long a start is told after its day, and how long a count is kept. */
const TOLD_DAYS = 7
const KEPT_DAYS = 30

/** In the order a week is split by, and the last is the first dropped. */
const DIMENSIONS = ['mode', 'version', 'opening', 'route'] as const
type Dimension = (typeof DIMENSIONS)[number]

export interface CohortFilters {
  readonly mode?: string
  /** The code of the app's version, which the site is built with too. */
  readonly version?: number
  readonly route?: string
  readonly opening?: string
}

/** A UTC week, both days included. */
export interface CohortWeek {
  readonly from: string
  readonly to: string
}

export interface PlaybackCohort {
  readonly asked: CohortFilters
  /** What `totals` counts: `asked` without the `dropped`. */
  readonly applied: CohortFilters
  readonly dropped: readonly Dimension[]
  readonly weeks: readonly CohortWeek[]
  /** The whole weeks that could not be counted, for few plays or for none. */
  readonly withheld: readonly CohortWeek[]
  /** None when no week can be told of, whatever is dropped. */
  readonly totals: CohortTotals | null
  readonly minimum: number
  readonly step: number
}

const VERDICTS = ['passed', 'missed', 'inconclusive'] as const
export type CohortTotals = Readonly<
  Record<'plays' | (typeof VERDICTS)[number], number>
>

type Cell = Readonly<Record<Dimension | 'day' | 'verdict', string>> & {
  readonly count: number
}
type Part = readonly Cell[]

/** Counts one closed start. A copy of her own is in no cohort: it waits for no
 * server, as `START_SAMPLES` says. */
export function countCohort(db: DatabaseSync, day: string, start: ClosedStart) {
  if (start.sample === 'own-copy') return
  db.prepare(
    `INSERT INTO playback_cohorts VALUES (?, ?, ?, ?, ?, ?, ?, 1)
     ON CONFLICT DO UPDATE SET count = count + 1`,
  ).run(
    day,
    Number(start.sample !== 'real'),
    start.mode,
    String(start.version ?? 'unknown'),
    start.route ?? 'unknown',
    start.opening ?? 'unknown',
    start.verdict,
  )
}

const dayAfter = (day: string, days: number) =>
  new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10)

/** The Monday of `day`. */
function weekOf(day: string) {
  const since = Date.parse(day) / DAY_MS
  // 1970 began on a Thursday.
  return dayAfter(day, -((since + 3) % 7))
}

/** The Mondays of the weeks nothing can change and no day is gone from. */
function wholeWeeks(today: string) {
  const weeks: string[] = []
  for (
    let week = weekOf(dayAfter(today, -TOLD_DAYS - 6));
    week > dayAfter(today, -KEPT_DAYS);
    week = dayAfter(week, -7)
  )
    weeks.unshift(week)
  return weeks
}

const sizeOf = (part: Part) => part.reduce((sum, { count }) => sum + count, 0)

/** Splits `part` by the dimensions from `depth` on. What is left of a split
 * joins the smallest of the others when it is too small to be a part. */
function partsOf(part: Part, depth = 0): readonly Part[] {
  const dimension = DIMENSIONS[depth]
  if (!dimension) return [part]
  const groups = [...Map.groupBy(part, (cell) => cell[dimension])]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([, cells]) => cells)
    .sort((a, b) => sizeOf(b) - sizeOf(a))
  const parts = groups.filter((cells) => sizeOf(cells) >= MINIMUM)
  const rest = groups.slice(parts.length).flat()
  if (rest.length > 0)
    parts.push(
      sizeOf(rest) >= MINIMUM ? rest : [...rest, ...(parts.pop() ?? [])],
    )
  return parts.flatMap((cells) => partsOf(cells, depth + 1))
}

/** The parts that are all of `filters`; none when a part is cut by them, which
 * says the same as nobody there. */
function answering(parts: readonly Part[], filters: CohortFilters) {
  const inside = (cell: Cell) =>
    DIMENSIONS.every(
      (name) =>
        filters[name] === undefined || String(filters[name]) === cell[name],
    )
  const touched = parts.filter((part) => part.some(inside))
  return touched.every((part) => part.every(inside)) ? touched : []
}

/** `filters` and all it can become, those that drop less first. */
function broadened(filters: CohortFilters) {
  const asked = DIMENSIONS.filter((name) => filters[name] !== undefined)
  return Array.from({ length: 2 ** asked.length }, (_, bits) =>
    asked.filter((_name, i) => bits & (2 ** (asked.length - 1 - i))),
  )
    .sort((a, b) => a.length - b.length)
    .map((dropped) => ({
      dropped,
      applied: Object.fromEntries(
        asked
          .filter((name) => !dropped.includes(name))
          .map((name) => [name, filters[name]]),
      ) as CohortFilters,
    }))
}

const rounded = (count: number) => Math.floor(count / STEP) * STEP
const roundedPart = (part: Part): CohortTotals => {
  const of = (verdict: string) =>
    rounded(sizeOf(part.filter((cell) => cell.verdict === verdict)))
  return {
    plays: rounded(sizeOf(part)),
    passed: of('passed'),
    missed: of('missed'),
    inconclusive: of('inconclusive'),
  }
}
const added = (a: CohortTotals, b: CohortTotals): CohortTotals => ({
  plays: a.plays + b.plays,
  passed: a.passed + b.passed,
  missed: a.missed + b.missed,
  inconclusive: a.inconclusive + b.inconclusive,
})

const spanOf = (week: string): CohortWeek => ({
  from: week,
  to: dayAfter(week, 6),
})

/** The totals of the plays of `filters`, or of the closest larger group that
 * can be told of. The caller decides who may ask. */
export const playbackCohort = Effect.fnUntraced(function* (
  filters: CohortFilters,
  controls = false,
) {
  const { today: local } = yield* Run
  return yield* withSpeeds(local, (db, today): PlaybackCohort => {
    const cells = db
      .prepare('SELECT * FROM playback_cohorts WHERE control = ?')
      .all(Number(controls)) as unknown as readonly Cell[]
    const byWeek = Map.groupBy(cells, ({ day }) => weekOf(day))
    const weeks = wholeWeeks(today).map((week) => {
      const all = byWeek.get(week) ?? []
      return { week, parts: sizeOf(all) >= MINIMUM ? partsOf(all) : [] }
    })
    const told = { asked: filters, minimum: MINIMUM, step: STEP }
    for (const { applied, dropped } of broadened(filters)) {
      const counted = weeks
        .map(({ week, parts }) => ({ week, parts: answering(parts, applied) }))
        .filter(({ parts }) => parts.length > 0)
      if (counted.length === 0) continue
      const used = new Set(counted.map(({ week }) => week))
      return {
        ...told,
        applied,
        dropped,
        weeks: counted.map(({ week }) => spanOf(week)),
        withheld: weeks
          .filter(({ week }) => !used.has(week))
          .map(({ week }) => spanOf(week)),
        totals: counted
          .flatMap(({ parts }) => parts.map(roundedPart))
          .reduce(added),
      }
    }
    return {
      ...told,
      applied: {},
      dropped: [],
      weeks: [],
      withheld: weeks.map(({ week }) => spanOf(week)),
      totals: null,
    }
  })
})
