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
  keepCutPlay,
  keepPlaybackStart,
  type ClosedStart,
  type Engine,
  type ErrorOutput,
  type ToldStart,
} from '@filmes/engine'
import {
  castStartOutcome,
  START_CONTROLS,
  startOutcome,
  type CastHalf,
  type CastStart,
  type CastStartOutcome,
  type PlayOpening,
  type PlayRoute,
  type StartEvent,
  type StartReport,
} from '@filmes/finder/playback-start'
import {
  FURTHEST,
  isCutBody,
  isPlaybackCode,
  isStartBody,
} from '@filmes/finder/playback-start-report'

export { isPlaybackCode }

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

/** Times are kept in steps, rounded up so that 8,001 is not 8,000. */
const STEP = 100
/** Anything longer counts as this long. */
const LONGEST = 3_600_000

const lastOf = ({ events, got = [] }: CastHalf) =>
  [...events.map(({ at }) => at), ...got.map((m) => m.received)].reduce(
    (last, at) => Math.max(last, at),
    -FURTHEST,
  )

const isStarted = (event: StartEvent) => event.type === 'started'
const isSender = (report: StartReport) =>
  report.mode === 'cast' && report.from === 'sender'
const toldBy = (report: StartReport): CastHalf =>
  report.mode === 'cast' ? report.half : report

/** What is kept of a report until its start closes. */
type KeptReport = StartReport & { route?: PlayRoute }

/** Where the film first played from, or where it was last asked for when it
 * never did. */
function routeOf({ timeline }: StartReport) {
  const routes = (type: 'effective' | 'requested') =>
    (timeline?.entries ?? []).flatMap((entry) =>
      entry.type === type ? [entry.route] : [],
    )
  return routes('effective')[0] ?? routes('requested').at(-1)
}

function toldOf(report: StartReport): ToldStart {
  const told = toldBy(report)
  const { timeline, ...legacy } = report
  const control = report.sample !== 'real' && report.sample !== 'own-copy'
  // A legacy Cast half can still identify a test. Keep the label alone
  // (ordinal zero) so the other device cannot become a production play.
  const labelOnly =
    control && report.mode === 'cast' && isPlaybackCode(report.id)
  return {
    id: report.id,
    part: report.mode === 'cast' ? report.from : 'whole',
    events: told.events.length + (told.got?.length ?? 0),
    last: lastOf(told),
    report: JSON.stringify({ ...legacy, route: routeOf(report) }),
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

/** How she opened it: what she did first, whatever she answered later. Of the
 * two devices of a Cast only the sender knows. */
function openingOf(reports: readonly StartReport[]): PlayOpening | null {
  const asked = reports.find(
    (report) => report.mode !== 'cast' || report.from === 'sender',
  )
  const intent = asked && toldBy(asked).events.find(isStarted)
  if (!intent) return null
  const { trigger } = intent
  return trigger === 'resume' || trigger === 'reopen' ? trigger : 'start'
}

/** The row of a start, from the last report of each device that told it. A
 * test run on one of them is one on both. */
function rowOf(told: readonly string[]): ClosedStart {
  const reports = told.map((report) => JSON.parse(report) as KeptReport)
  // On a Cast, the TV is what plays.
  const players = [...reports].sort(
    (a, b) => Number(isSender(a)) - Number(isSender(b)),
  )
  const { startMs, startByMs, cancelled, retries, stages, elapsed, ...judged } =
    outcomeOf(reports)
  // Nobody will tell the rest: what is not decided by now never is.
  const { verdict, reason } =
    judged.verdict === 'undecided' ? UNMEASURED : judged
  return {
    mode: reports[0]!.mode,
    version: players.find(({ version }) => version)?.version ?? null,
    route: players.find(({ route }) => route)?.route ?? null,
    opening: openingOf(reports),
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
/** Whether `source` may tell of the start `id` now, this time counted. None when
 * it opens no start. */
function mayTell(
  engine: Engine,
  source: string,
  id: string | null,
  now: number,
) {
  const sources = sourcesOf(engine, now)
  const mine = sources.get(source) ?? { open: new Map(), told: 0, until: 0 }
  sources.set(source, mine)
  if (mine.until <= now) Object.assign(mine, { told: 0, until: now + MINUTE })
  if (++mine.told > MOST_TOLD_A_MINUTE) return false
  if (id === null) return true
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
  if (!isStartBody(body)) return 'invalid'
  const told = toldOf(body.start)
  if (JSON.stringify(body).length > MOST_BYTES) return 'invalid'
  if (!mayTell(engine, source, told.id, now)) return 'busy'
  const kept = await engine.run(
    keepPlaybackStart(told, now + QUIET_MS, MOST_OPEN, rowOf),
  )
  if (kept.exitCode === 0 && kept.output === 'expired') return 'invalid'
  return kept.exitCode === 0 && !kept.output ? 'busy' : kept
}

/** Keeps that a play of `source` was cut off (#6308). Answers as `keepStart`. */
export async function keepCut(
  engine: Engine,
  body: unknown,
  source: string,
  now = Date.now(),
) {
  if (!isCutBody(body)) return 'invalid'
  if (!mayTell(engine, source, null, now)) return 'busy'
  return engine.run(keepCutPlay(body.cut.id))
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
