import type { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { Run } from '../runtime/Run.ts'
import type { ClosedStart } from './starts.ts'
import { withSpeeds } from './speed.ts'

// The totals of the playback starts by mode, version, route and opening (#6270, spec #6262), for whoever compares them.
// They are safe by their shape, with no record of who asked what (ADR 0010, "Playback cohorts"):
//
// - Only whole UTC weeks count, and only once nothing can change them. Their first reader splits them for good: a week is
//   the same in every answer until it leaves whole, as its first day expires.
// - A week is split into parts of at least `MINIMUM` plays. The plays of small groups are in parts of their own, which
//   have no value for what tells them apart, or in none. So nothing that is told depends on a small group: neither a
//   count, nor which filters were dropped.
// - Every answer adds up whole parts, already rounded, so adding and subtracting answers only gives whole parts again.

/** The fewest plays a part has. They are plays and not people: nothing kept says whose they were. */
const MINIMUM = 20
/** Counts are told in multiples of it, rounded down. */
const STEP = 5
const DAY_MS = 86_400_000
/** For how long a start can change after its day, which is for as long as its
 * detail lives (`cast_links`), and how long a count is kept. */
const SETTLING_DAYS = 7
const KEPT_DAYS = 30

/** In the order a week is split by, and the last is the first dropped. Few
 * plays share a version, so it splits only what the others already did. */
const DIMENSIONS = ['mode', 'opening', 'route', 'version'] as const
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
  /** In every answer, whatever was asked: there may be plays of `applied` that
   * `totals` leaves out, for being in a small group. */
  readonly mayOmit: true
  readonly minimum: number
  readonly step: number
}

const VERDICTS = ['passed', 'missed', 'inconclusive'] as const
export type CohortTotals = Readonly<
  Record<'plays' | (typeof VERDICTS)[number], number>
>

type Cell = Readonly<Record<Dimension | 'verdict', string>> & {
  readonly count: number
}
/** What its plays have in common. */
type Values = Readonly<Partial<Record<Dimension, string>>>
type Part = Readonly<Record<Dimension, string | null>> &
  Readonly<Record<(typeof VERDICTS)[number], number>>

type Counted = Pick<ClosedStart, 'mode' | 'route' | 'opening' | 'verdict'> & {
  readonly version?: number | string | null
}

const keyOf = (day: string, control: boolean, start: Counted) => [
  day,
  Number(control),
  start.mode,
  String(start.version ?? 'unknown'),
  start.route ?? 'unknown',
  start.opening ?? 'unknown',
  start.verdict,
]

function count(
  db: DatabaseSync,
  day: string,
  control: boolean,
  start: Counted,
) {
  db.prepare(
    `INSERT INTO playback_cohorts VALUES (?, ?, ?, ?, ?, ?, ?, 1)
     ON CONFLICT DO UPDATE SET count = count + 1`,
  ).run(...keyOf(day, control, start))
}

/** Counts one closed start. A copy of her own is in no cohort: it waits for no
 * server, as `START_SAMPLES` says. */
export function countCohort(db: DatabaseSync, day: string, start: ClosedStart) {
  if (start.sample !== 'own-copy')
    count(db, day, start.sample !== 'real', start)
}

/** Moves to the controls a start counted with `sample`. Its week is still
 * settling, so no answer had it. */
export function recountAsControl(
  db: DatabaseSync,
  day: string,
  start: Counted & { readonly sample: string },
) {
  if (start.sample === 'real') {
    const key = keyOf(day, false, start)
    const it =
      '(day, control, mode, version, route, opening, verdict) = (?, ?, ?, ?, ?, ?, ?)'
    db.prepare(`UPDATE playback_cohorts SET count = count - 1 WHERE ${it}`).run(
      ...key,
    )
    db.prepare(`DELETE FROM playback_cohorts WHERE count = 0 AND ${it}`).run(
      ...key,
    )
  }
  count(db, day, true, start)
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
    let week = weekOf(dayAfter(today, -SETTLING_DAYS - 6));
    week > dayAfter(today, -KEPT_DAYS);
    week = dayAfter(week, -7)
  )
    weeks.unshift(week)
  return weeks
}

const sizeOf = (cells: readonly Cell[]) =>
  cells.reduce((sum, cell) => sum + cell.count, 0)

const rounded = (count: number) => Math.floor(count / STEP) * STEP
function partOf(cells: readonly Cell[], values: Values): Part {
  const of = (verdict: string) =>
    rounded(sizeOf(cells.filter((cell) => cell.verdict === verdict)))
  return {
    mode: values.mode ?? null,
    opening: values.opening ?? null,
    route: values.route ?? null,
    version: values.version ?? null,
    passed: of('passed'),
    missed: of('missed'),
    inconclusive: of('inconclusive'),
  }
}

/** Splits `cells`, all with `values` and enough for a part, by the other
 * dimensions. The small groups are split no further: together they are a part
 * that says only `values`, or, when still too few, are in none. */
function partsOf(cells: readonly Cell[], values: Values = {}): Part[] {
  const dimension = DIMENSIONS[Object.keys(values).length]
  if (!dimension) return [partOf(cells, values)]
  const groups = [...Map.groupBy(cells, (cell) => cell[dimension])]
  const isSmall = (group: readonly Cell[]) => sizeOf(group) < MINIMUM
  const few = groups.flatMap(([, group]) => (isSmall(group) ? group : []))
  const parts = groups
    .filter(([, group]) => !isSmall(group))
    .flatMap(([value, group]) =>
      partsOf(group, { ...values, [dimension]: value }),
    )
  return isSmall(few) ? parts : [...parts, partOf(few, values)]
}

/** Splits `week` for good, unless it was: the exact counts go, and only what
 * may be told is left. */
function settle(db: DatabaseSync, week: string) {
  const { changes } = db
    .prepare('INSERT OR IGNORE INTO cohort_weeks VALUES (?)')
    .run(week)
  if (changes === 0) return
  const counted = db.prepare(
    `SELECT mode, opening, route, version, verdict, sum(count) AS count
     FROM playback_cohorts WHERE control = ? AND day BETWEEN ? AND ?
     GROUP BY mode, opening, route, version, verdict`,
  )
  const keep = db.prepare(
    'INSERT INTO cohort_parts VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  )
  const last = dayAfter(week, 6)
  for (const control of [0, 1]) {
    const cells = counted.all(control, week, last) as unknown as Cell[]
    const parts = sizeOf(cells) < MINIMUM ? [] : partsOf(cells)
    for (const [place, part] of parts.entries())
      keep.run(
        week,
        control,
        place,
        part.mode,
        part.opening,
        part.route,
        part.version,
        part.passed,
        part.missed,
        part.inconclusive,
      )
  }
  db.prepare('DELETE FROM playback_cohorts WHERE day BETWEEN ? AND ?').run(
    week,
    last,
  )
}

/** Whether every play of `part` is known to be of `filters`. */
const isOf = (part: Part, filters: CohortFilters) =>
  DIMENSIONS.every(
    (name) =>
      filters[name] === undefined || String(filters[name]) === part[name],
  )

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

function totalsOf(parts: readonly Part[]): CohortTotals {
  const of = (verdict: (typeof VERDICTS)[number]) =>
    parts.reduce((sum, part) => sum + part[verdict], 0)
  const [passed, missed, inconclusive] = [
    of('passed'),
    of('missed'),
    of('inconclusive'),
  ]
  // Of the rounded ones, so that it adds nothing to what they tell.
  return { plays: passed + missed + inconclusive, passed, missed, inconclusive }
}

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
    const told = db.prepare(
      'SELECT * FROM cohort_parts WHERE day = ? AND control = ?',
    )
    const weeks = wholeWeeks(today).map((week) => {
      settle(db, week)
      const parts = told.all(week, Number(controls)) as unknown as Part[]
      return { week, parts }
    })
    const fixed = {
      asked: filters,
      minimum: MINIMUM,
      step: STEP,
      mayOmit: true,
    } as const
    for (const { applied, dropped } of broadened(filters)) {
      const counted = weeks
        .map(({ week, parts }) => ({
          week,
          parts: parts.filter((part) => isOf(part, applied)),
        }))
        .filter(({ parts }) => parts.length > 0)
      if (counted.length === 0) continue
      const used = new Set(counted.map(({ week }) => week))
      return {
        ...fixed,
        applied,
        dropped,
        weeks: counted.map(({ week }) => spanOf(week)),
        withheld: weeks
          .filter(({ week }) => !used.has(week))
          .map(({ week }) => spanOf(week)),
        totals: totalsOf(counted.flatMap(({ parts }) => parts)),
      }
    }
    return {
      ...fixed,
      applied: {},
      dropped: [],
      weeks: [],
      withheld: weeks.map(({ week }) => spanOf(week)),
      totals: null,
    }
  })
})
