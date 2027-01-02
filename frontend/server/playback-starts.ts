// The playback starts as the players tell them (#4329, spec #4323): what a
// report may say, and what is kept of one once nobody tells more of it. The
// rules of a start are the contract's (`packages/finder/playback-start.ts`)
// and the rows are the engine's (`speed/starts.ts`; ADR 0010).
//
// A start is told several times, each report with all of it so far, so any of
// them may be lost, repeated or late. After `QUIET_MS` with no news it is
// closed: a half of a Cast that did not come by then is missing, and what a
// killed app never told is `lost`. What is open is in the database, not here,
// so a restart or the other container of a deploy goes on from it.
import {
  closePlaybackStarts,
  keepPlaybackStart,
  type ClosedStart,
  type Engine,
  type ErrorOutput,
  type ToldStart,
} from '@filmes/engine'
import {
  castStartOutcome,
  PLAYBACK_MODES,
  PLAY_ROUTES,
  PLAY_SIGNALS,
  START_CONTROLS,
  START_FAILURES,
  START_SAMPLES,
  START_STAGES,
  START_TRIGGERS,
  startOutcome,
  type CastHalf,
  type CastStart,
  type CastStartOutcome,
  type StartEvent,
  type StartReport,
} from '@filmes/finder/playback-start'
import { MOST_TOLD } from '@filmes/finder/playback-start-report'

/** Longer than a TV takes to open its player, and than a debrid takes to
 * prepare a file. */
export const QUIET_MS = 5 * 60_000
const SWEEP_MS = 60_000

/** What one account or device may have open, and tell. A start is some six
 * reports, and an evening of them does not come near either. */
export const MOST_OPEN_EACH = 30
export const MOST_TOLD_A_MINUTE = 120
const MINUTE = 60_000
/** Of everyone together. */
const MOST_OPEN = 1000
/** Longer than `MOST_TOLD` events take, and what a browser sends as its page
 * closes. */
export const MOST_BYTES = 64 * 1024

/** The latest moment a clock may say: past any date in milliseconds. */
const FURTHEST = 1e15
/** Times are kept in steps, rounded up so that 8,001 is not 8,000. */
const STEP = 100
/** Anything longer counts as this long. */
const LONGEST = 3_600_000

type Fields = Record<string, unknown>
type Check = (value: unknown) => boolean

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isTime: Check = (value) =>
  typeof value === 'number' && Math.abs(value) <= FURTHEST
const isFlag: Check = (value) => typeof value === 'boolean'
const oneOf =
  (list: readonly string[]): Check =>
  (value) =>
    typeof value === 'string' && list.includes(value)

/** Whether `value` has all of `checks`, maybe some of `optional`, and nothing
 * else. */
const has = (
  value: unknown,
  checks: Readonly<Record<string, Check>>,
  optional: Readonly<Record<string, Check>> = {},
): value is Fields =>
  isFields(value) &&
  Object.entries(checks).every(([name, check]) => check(value[name])) &&
  Object.entries(value).every(([name, said]) =>
    Object.hasOwn(checks, name)
      ? true
      : Object.hasOwn(optional, name) && optional[name]!(said),
  )

const listOf =
  (check: Check): Check =>
  (value) =>
    Array.isArray(value) && value.length <= MOST_TOLD && value.every(check)

/** What each event says besides its type and when. */
const EVENTS: Readonly<
  Record<StartEvent['type'], Readonly<Record<string, Check>>>
> = {
  started: { trigger: oneOf(START_TRIGGERS) },
  stage: { stage: oneOf(START_STAGES), from: isTime },
  firstByte: {},
  decoderReady: {},
  retry: {},
  picture: { moving: isFlag },
  sound: { state: oneOf(['playing', 'stopped', 'none', 'unknown']) },
  pause: {},
  seek: {},
  change: {},
  left: {},
  ended: {},
  failed: { why: oneOf(START_FAILURES) },
  lost: {},
  seen: {},
}
const isType = oneOf(Object.keys(EVENTS))
const isEvent: Check = (value) =>
  isFields(value) &&
  isType(value.type) &&
  has(value, {
    type: isType,
    at: isTime,
    ...EVENTS[value.type as StartEvent['type']],
  })

const events = listOf(isEvent)
const got = listOf((value) => has(value, { sent: isTime, received: isTime }))
const doubtMs: Check = (value) =>
  value === null || (isTime(value) && (value as number) >= 0)
const HALVES: Readonly<Record<keyof CastStart, Check>> = {
  sender: (value) => has(value, { events }, { got, doubtMs }),
  receiver: (value) => has(value, { events }, { got }),
}

const integer =
  (min: number, max: number): Check =>
  (value) =>
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
const elapsed = integer(0, 7 * 86400000)
const localFile = integer(1, 65535)
const nullable =
  (check: Check): Check =>
  (value) =>
    value === null || check(value)
const conditions = {
  type: oneOf(['conditions']),
  at: elapsed,
  bytesPerSecond: nullable(integer(0, 10_000_000_000)),
  reserveMs: nullable(elapsed),
  audioAdvancing: nullable(isFlag),
  videoAdvancing: nullable(isFlag),
  subtitles: nullable(isFlag),
}
const isDay: Check = (value) =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value
const isTimeline: Check = (value) =>
  has(value, {
    day: isDay,
    entries: (entries) => {
      if (!Array.isArray(entries) || !entries.length || entries.length > 180)
        return false
      let previous = 0
      for (const entry of entries) {
        if (!isFields(entry)) return false
        const { order, ...event } = entry
        if (
          typeof order !== 'number' ||
          !integer(1, 10000000)(order) ||
          order <= previous ||
          (order !== previous + 1 && event.type !== 'gap') ||
          !elapsed(event.at)
        )
          return false
        previous = order
        if (isEvent(event)) {
          if (
            event.type === 'stage' &&
            (!elapsed(event.from) || Number(event.from) > Number(event.at))
          )
            return false
        } else if (
          !has(event, conditions) &&
          !has(event, { type: oneOf(PLAY_SIGNALS), at: elapsed }) &&
          !has(event, {
            type: oneOf(['requested', 'effective', 'candidate']),
            file: localFile,
            route: oneOf(PLAY_ROUTES),
            at: elapsed,
          })
        )
          return false
      }
      return true
    },
  })

const HEAD = {
  id: (value: unknown) =>
    typeof value === 'string' && /^[\w-]{16,64}$/.test(value),
  sample: oneOf(START_SAMPLES),
}
const isSide = oneOf(Object.keys(HALVES))
const isWhole: Check = (value) =>
  has(
    value,
    {
      ...HEAD,
      mode: (mode) => mode !== 'cast' && oneOf(PLAYBACK_MODES)(mode),
      events,
    },
    { timeline: isTimeline },
  )
const isHalf: Check = (value) =>
  isFields(value) &&
  isSide(value.from) &&
  has(
    value,
    {
      ...HEAD,
      mode: (mode) => mode === 'cast',
      from: isSide,
      half: HALVES[value.from as keyof CastStart],
    },
    { timeline: isTimeline },
  )
export const isPlaybackCode = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^(?:[a-f0-9]{32}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/.test(value)

/** A report with every field it should have and no other: none could say who,
 * what or where. */
const isReport = (value: unknown): value is StartReport =>
  (isWhole(value) || isHalf(value)) &&
  isFields(value) &&
  (!value.timeline || isPlaybackCode(value.id))

const lastOf = ({ events, got = [] }: CastHalf) =>
  [...events.map(({ at }) => at), ...got.map((m) => m.received)].reduce(
    (last, at) => Math.max(last, at),
    -FURTHEST,
  )

const toldBy = (report: StartReport): CastHalf =>
  report.mode === 'cast' ? report.half : report

function toldOf(report: StartReport): ToldStart {
  const told = toldBy(report)
  const { timeline, ...legacy } = report
  const control = report.sample !== 'real' && report.sample !== 'own-copy'
  // A legacy Cast half can still identify a test. Keep the label alone
  // (ordinal zero) so the other device cannot become a production play.
  const labelOnly =
    control && report.mode === 'cast' && /^[a-f0-9]{32}$/.test(report.id)
  return {
    id: report.id,
    part: report.mode === 'cast' ? report.from : 'whole',
    events: told.events.length + (told.got?.length ?? 0),
    last: lastOf(told),
    report: JSON.stringify(legacy),
    ...((timeline || labelOnly) && {
      timeline: {
        day: timeline?.day,
        mode: report.mode,
        sample: report.sample,
        control,
        ordinal: timeline?.entries.at(-1)?.order ?? 0,
        entries: JSON.stringify(timeline?.entries ?? []),
      },
    }),
  }
}

/** With the word that nobody will tell the rest, at the last moment known. */
const closed = <Half extends CastHalf>(half: Half): Half => ({
  ...half,
  events: [...half.events, { type: 'lost', at: lastOf(half) }],
})

function outcomeOf(reports: readonly StartReport[]): CastStartOutcome {
  const sides: { sender?: CastStart['sender']; receiver?: CastHalf } = {}
  for (const report of reports) {
    if (report.mode !== 'cast') return startOutcome(closed(report).events)
    sides[report.from] = closed(report.half)
  }
  const { sender, receiver } = sides
  // Only the sender knows when she chose the TV.
  return sender
    ? castStartOutcome({ sender, ...(receiver && { receiver }) })
    : startOutcome([])
}

const stepped = (ms: number) =>
  Math.ceil(Math.min(Math.max(ms, 0), LONGEST) / STEP) * STEP
const steppedOrNone = (ms: number | undefined) =>
  ms === undefined ? null : stepped(ms)

const UNMEASURED = { verdict: 'inconclusive', reason: 'unmeasured' } as const

// Cache state is supplied by the harness. A missing label never implies cold.
function sampleOf(reports: readonly StartReport[]) {
  const samples = reports.map(({ sample }) => sample)
  const controls = START_CONTROLS.filter((kind) => samples.includes(kind))
  if (controls.length > 1) return 'controlled'
  if (controls[0]) return controls[0]
  if (!samples.includes('controlled'))
    return samples.includes('own-copy') ? 'own-copy' : 'real'
  const resumed = reports.some((report) =>
    toldBy(report).events.some(
      (event) => event.type === 'started' && event.trigger === 'resume',
    ),
  )
  return resumed ? 'resumed' : 'controlled'
}

/** The row of a start, from the last report of each device that told it. A
 * test run on one of them is one on both. */
function rowOf(told: readonly string[]): ClosedStart {
  const reports = told.map((report) => JSON.parse(report) as StartReport)
  const { startMs, startByMs, cancelled, retries, stages, elapsed, ...judged } =
    outcomeOf(reports)
  // Nobody will tell the rest: what is not decided by now never is.
  const { verdict, reason } =
    judged.verdict === 'undecided' ? UNMEASURED : judged
  return {
    mode: reports[0]!.mode,
    sample: sampleOf(reports),
    verdict,
    reason: reason ?? null,
    startMs: steppedOrNone(startMs),
    startByMs: steppedOrNone(startByMs),
    cancelled,
    retries,
    stages: Object.fromEntries(
      Object.entries({ ...stages, ...elapsed }).map(([stage, ms]) => [
        stage,
        stepped(ms),
      ]),
    ),
  }
}

/** What a source, an account or a device, told lately. */
type Telling = {
  /** The starts it has open, and until when. */
  open: Map<string, number>
  told: number
  /** When `told` counts from zero again. */
  until: number
}
/** In memory alone: the database never says whose a start is (ADR 0010). */
const telling = new WeakMap<Engine, Map<string, Telling>>()

function sourcesOf(engine: Engine, now: number) {
  const sources = telling.get(engine) ?? new Map<string, Telling>()
  telling.set(engine, sources)
  for (const [source, { open, until }] of sources) {
    for (const [id, quiet] of open) if (quiet <= now) open.delete(id)
    if (!open.size && until <= now) sources.delete(source)
  }
  return sources
}
/** Whether `source` may tell of the start `id` now, this time counted. */
function mayTell(engine: Engine, source: string, id: string, now: number) {
  const sources = sourcesOf(engine, now)
  const mine = sources.get(source) ?? { open: new Map(), told: 0, until: 0 }
  sources.set(source, mine)
  if (mine.until <= now) Object.assign(mine, { told: 0, until: now + MINUTE })
  if (++mine.told > MOST_TOLD_A_MINUTE) return false
  if (!mine.open.has(id) && mine.open.size >= MOST_OPEN_EACH) return false
  mine.open.set(id, now + QUIET_MS)
  return true
}

/** Keeps the report of a start that `source` tells, by a name that stays in
 * memory. `invalid` when `body` is not one, whole and alone; `busy` when it, or
 * everyone together, told too much. */
export async function keepStart(
  engine: Engine,
  body: unknown,
  source: string,
  now = Date.now(),
) {
  if (!has(body, { start: isReport })) return 'invalid'
  const told = toldOf(body.start as StartReport)
  if (JSON.stringify(body).length > MOST_BYTES) return 'invalid'
  if (!mayTell(engine, source, told.id, now)) return 'busy'
  const kept = await engine.run(
    keepPlaybackStart(told, now + QUIET_MS, MOST_OPEN),
  )
  return kept.exitCode === 0 && !kept.output ? 'busy' : kept
}

/** Lets whatever else the process was asked go first. */
const others = () => new Promise<void>((go) => void setImmediate(go))

/** Closes the starts nobody told more of, a few at a time. */
export async function closeStarts(engine: Engine, now = Date.now()) {
  for (;;) {
    const closed = await engine.run(closePlaybackStarts(rowOf, now))
    if (closed.exitCode !== 0 || closed.output === 0) return closed
    await others()
  }
}

/** Closes them from now on, those a stopped process left open among them. */
export function startClosingStarts(
  engine: () => Engine,
  failed: (outcome: { output: ErrorOutput }) => void,
) {
  const sweep = async () => {
    const outcome = await closeStarts(engine())
    if (outcome.exitCode !== 0) failed(outcome)
    setTimeout(() => void sweep(), SWEEP_MS).unref()
  }
  void sweep()
}
