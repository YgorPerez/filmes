// One playback start, from her intent to ten steady seconds of film, and
// whether it passed (#4324, spec #4323: 95 of the last 100 in each mode). A
// player tells what happened as `StartEvent`s; it never judges. The rules are
// the examples of `playback-start-golden.json`, which PlaybackStart.kt answers
// to as well.
//
// `playback-attempt.ts` is something else: the race between the files tried
// within one start.
//
// How to tell a start:
// - Times are milliseconds of one clock that outlives what the start goes
//   through: a remount, a screen handing over to the player, a reload. The
//   origin of that clock does not matter.
// - `at` is when it happened, not when it was noticed. A freeze found after
//   two seconds is told with the moment the picture stood still.
// - `seen` vouches that everything up to `at` was told. A stall still being
//   judged holds it back. Without `seen` nothing passes.
// - A tap on Play, another file or another try while she waits belongs to the
//   same start, and so does the tap a browser asks for before it plays. Once
//   the film began, failed or was left, the next intent is a new one: a tap to
//   try again after a terminal error too. Going on after a pause is no intent.
// - A question before playback ("where you stopped", which file) is not waited
//   for: the start is her answer.
// - The Termos or a debrid that refuses her after Play is a `failed`.
// - A start nobody closed (the app was killed) gets a `lost`, with the last
//   moment known.
import { SLOW_START_MS } from './playback-outcome.ts'

/** The player that plays the film. A Cast is `cast` whatever sent it; a tablet
 * is a `phone`, in the app or in a browser; a Fire TV with Vega OS plays in the
 * TV's page, a `tv-browser`. */
export const PLAYBACK_MODES = [
  'cast',
  'fire-tv',
  'android-tv',
  'tv-browser',
  'phone',
  'computer',
] as const
export type PlaybackMode = (typeof PLAYBACK_MODES)[number]

/** What she did, or the automatic transition: `countdown-ended`, and
 * `wait-skipped` for the tap that does not wait for it. `tv-selected` is the
 * choice of a TV not connected yet; connected already, it is `play`. `reopen`
 * asks again, in the same player, for a title that failed there. */
export const START_TRIGGERS = [
  'tv-selected',
  'play',
  'resume',
  'file-confirmed',
  'countdown-ended',
  'wait-skipped',
  'reopen',
] as const
export type StartTrigger = (typeof START_TRIGGERS)[number]

/** What the totals tell apart of the triggers: every other one is a `start`. */
export const PLAY_OPENINGS = ['start', 'resume', 'reopen'] as const
export type PlayOpening = (typeof PLAY_OPENINGS)[number]

/** What a start can be waiting for. They overlap. */
export const START_STAGES = [
  'connection',
  'receiver',
  'player',
  'progress',
  'list',
  'preparation',
  'conversion',
  'buffering',
] as const
export type StartStage = (typeof START_STAGES)[number]

/** Why nothing else is tried: no file is left, the Termos or the debrid refused
 * her, no answer came, the TV did not connect or open its player, or the last
 * file did not play. */
export const START_FAILURES = [
  'no-source',
  'refused',
  'network',
  'connection',
  'media',
] as const
export type StartFailure = (typeof START_FAILURES)[number]

/** Only `real` starts are counted among the last 100. `own-copy`, a Download or
 * a file of her own, waits for no server and would lift the score;
 * `controlled` is a test run. */
export const START_CONTROLS = ['cold', 'warm', 'resumed'] as const
export const START_SAMPLES = [
  'real',
  'own-copy',
  'controlled',
  ...START_CONTROLS,
] as const
export type StartSample = (typeof START_SAMPLES)[number]

/** How long the film must go on without a stop once it began. */
export const STEADY_MS = 10_000

export type StartEvent = { readonly at: number } & (
  | { readonly type: 'started'; readonly trigger: StartTrigger }
  /** A stage that ended at `at`, told whole. */
  | {
      readonly type: 'stage'
      readonly stage: StartStage
      readonly from: number
    }
  | { readonly type: 'firstByte' | 'decoderReady' }
  /** The same file again, or another one. */
  | { readonly type: 'retry' }
  /** Moving is two frames of different moments of the film on the screen, not
   * a first frame, a poster nor `canplay`. */
  | { readonly type: 'picture'; readonly moving: boolean }
  /** Muted by her is `playing`. `none`: the file has no sound track.
   * `unknown`: this player cannot tell, so the start never counts as a
   * pass. */
  | {
      readonly type: 'sound'
      readonly state: 'playing' | 'stopped' | 'none' | 'unknown'
    }
  /** What she did to the film, told before what it does to the picture.
   * `change` is another file, voice or quality. */
  | { readonly type: 'pause' | 'seek' | 'change' }
  /** She cancelled the wait or left the film. */
  | { readonly type: 'left' }
  /** The video came to its end. */
  | { readonly type: 'ended' }
  /** An error nothing else is tried after. */
  | { readonly type: 'failed'; readonly why: StartFailure }
  /** Nobody will tell the rest. */
  | { readonly type: 'lost' }
  | { readonly type: 'seen' }
)

export type StartReason =
  | StartFailure
  | 'slow'
  | 'cancelled'
  | 'stalled'
  | 'paused'
  | 'sought'
  | 'changed'
  | 'left'
  | 'ended'
  | 'unmeasured'

export const START_ELAPSED = [
  'firstByte',
  'decoderReady',
  'motion',
  'audio',
  'wait',
  'stable',
] as const

export type StartOutcome = {
  /** A slow start has missed already but its stability is still unknown. */
  observingLateStart?: true
  /** First observations since intent, including attempts that gave way.
   * Cast times are lower bounds. Only a vouched window proves stability. */
  elapsed?: Partial<Record<(typeof START_ELAPSED)[number], number>>
  verdict: 'undecided' | 'passed' | 'missed' | 'inconclusive'
  /** Of a miss or an inconclusive: the first one, and the only one. */
  reason?: StartReason
  /** What she waited, once the film began, even when it was too long. */
  startMs?: number
  /** No film yet and still trying, whatever the verdict. */
  waiting: boolean
  /** She gave up the wait, whatever the reason of the miss. */
  cancelled: boolean
  retries: number
  /** How long each stage was under way during the wait. Never add them up:
   * they overlap. */
  stages: Partial<Record<StartStage, number>>
}

const INTERRUPTED = {
  pause: 'paused',
  seek: 'sought',
  change: 'changed',
  ended: 'ended',
} as const

/** By time, and as told within one. Not by `sort` alone: the TV page runs
 * where it does not keep the order of equals. */
const inOrder = (events: readonly StartEvent[]) =>
  events
    .map((event, told) => ({ event, told }))
    .sort((a, b) =>
      a.event.at === b.event.at
        ? a.told - b.told
        : a.event.at < b.event.at
          ? -1
          : 1,
    )
    .map(({ event }) => event)

const unmeasured = (): StartOutcome => ({
  verdict: 'inconclusive',
  reason: 'unmeasured',
  waiting: false,
  cancelled: false,
  retries: 0,
  stages: {},
})

/** Follows one start, its events in order and counted from the intent. */
function follow() {
  const outcome: StartOutcome = {
    ...unmeasured(),
    verdict: 'undecided',
    waiting: true,
  }
  delete outcome.reason
  const elapsed: NonNullable<StartOutcome['elapsed']> = {}
  outcome.elapsed = elapsed
  let moving = false
  let sound: 'playing' | 'stopped' | 'none' | 'unknown' = 'stopped'
  let unsure = false

  /** The first verdict stays. */
  function decide(verdict: StartOutcome['verdict'], reason?: StartReason) {
    delete outcome.observingLateStart
    if (outcome.verdict !== 'undecided') return
    outcome.verdict = verdict
    if (reason) outcome.reason = reason
  }

  function shown(at: number) {
    const playing = moving && sound !== 'stopped'
    if (playing && outcome.waiting) {
      elapsed.wait = at
      outcome.startMs = at
      outcome.waiting = false
      unsure = sound === 'unknown'
      if (outcome.reason === 'slow') outcome.observingLateStart = true
    } else if (!playing && !outcome.waiting) decide('missed', 'stalled')
  }

  function retry() {
    if (
      outcome.waiting ||
      outcome.verdict === 'undecided' ||
      outcome.observingLateStart
    )
      outcome.retries++
    if (!outcome.waiting) return
    // What the dropped file had is not of the next one.
    moving = false
    sound = 'stopped'
  }

  function left() {
    if (outcome.waiting) {
      outcome.cancelled = true
      decide('missed', 'cancelled')
    } else decide('inconclusive', 'left')
    outcome.waiting = false
  }

  /** Whether the ten seconds are behind; only `seen` says how they went. */
  function steady({ type, at }: StartEvent) {
    const { startMs } = outcome
    if (startMs === undefined || !(at - startMs >= STEADY_MS)) return false
    if (type === 'seen') {
      if (unsure) decide('inconclusive', 'unmeasured')
      else if (outcome.verdict === 'undecided' || outcome.observingLateStart) {
        elapsed.stable = startMs + STEADY_MS
        decide('passed')
      }
    }
    return type !== 'lost'
  }

  function tell(event: StartEvent) {
    const over = !outcome.waiting && outcome.startMs === undefined
    if (over) return
    if (event.type === 'firstByte' || event.type === 'decoderReady') {
      elapsed[event.type] ??= event.at
      return
    }
    if (outcome.waiting && event.at > SLOW_START_MS) decide('missed', 'slow')
    if (steady(event)) return
    switch (event.type) {
      case 'picture':
        if (event.moving) elapsed.motion ??= event.at
        moving = event.moving
        return shown(event.at)
      case 'sound':
        if (event.state === 'playing') elapsed.audio ??= event.at
        sound = event.state
        return shown(event.at)
      case 'retry':
        return retry()
      case 'left':
        elapsed.wait ??= event.at
        return left()
      case 'failed':
        elapsed.wait ??= event.at
        decide('missed', event.why)
        outcome.waiting = false
        return
      case 'lost':
        decide('inconclusive', 'unmeasured')
        outcome.waiting = false
        return
      case 'pause':
      case 'seek':
      case 'change':
      case 'ended':
        if (!outcome.waiting) decide('inconclusive', INTERRUPTED[event.type])
    }
  }
  return { outcome, tell }
}

type Stage = Extract<StartEvent, { type: 'stage' }>

/** How long each stage was under way within the wait: two files prepared side
 * by side are one preparation. */
function stageTimes(stages: readonly Stage[], until = Infinity) {
  const times: StartOutcome['stages'] = {}
  const told: Partial<Record<StartStage, number>> = {}
  for (const { stage, from, at } of [...stages].sort(
    (a, b) => a.from - b.from,
  )) {
    const began = Math.max(from, told[stage] ?? 0)
    const ended = Math.min(at, until)
    if (at === from && from >= 0 && at <= until) times[stage] ??= 0
    if (ended <= began) continue
    times[stage] = (times[stage] ?? 0) + ended - began
    told[stage] = ended
  }
  return times
}

// A prompt ends the previous measurement as lost. The answer begins a
// fresh measurement on the same play. Keep the full prefix on the wire so
// out-of-order reports cannot replace a newer answer with an older one.
function answerIndex(events: readonly StartEvent[]) {
  for (let i = events.length - 1; i > 0; i--)
    if (events[i]?.type === 'started' && events[i - 1]?.type === 'lost')
      return i
  return 0
}

/** What the events of one start say of it so far, whatever the order they were
 * told in. What happens later changes nothing decided; only an earlier moment
 * told late can. Without the intent there is no wait to judge. */
export function startOutcome(events: readonly StartEvent[]): StartOutcome {
  const answer = answerIndex(events)
  const ordered = inOrder(answer ? events.slice(answer) : events)
  const intent = ordered.find(({ type }) => type === 'started')
  if (!intent) return unmeasured()
  const { outcome, tell } = follow()
  const stages: Stage[] = []
  for (const event of ordered) {
    const at = event.at - intent.at
    if (event.type === 'stage')
      stages.push({ ...event, at, from: event.from - intent.at })
    else if (at >= 0) tell({ ...event, at })
  }
  outcome.stages = stageTimes(stages, outcome.elapsed?.wait)
  return outcome
}

/** A message that arrived, each end by the clock of its own device: a message
 * carries when it was sent. */
export type StartMessage = {
  readonly sent: number
  readonly received: number
}

/** What one device tells of a start on a Chromecast, all by its own clock but
 * the `sent` of what it got. */
export type CastHalf = {
  readonly events: readonly StartEvent[]
  readonly got?: readonly StartMessage[]
}

/** The two halves of a start on a Chromecast, which share no clock. */
export type CastStart = {
  readonly sender: CastHalf & {
    /** How much earlier than its `started` she may have chosen the TV: the
     * browser's own picker does not always say when. `null` when nobody can
     * bound it. */
    readonly doubtMs?: number | null
  }
  /** None while the TV never told anything. */
  readonly receiver?: CastHalf
}

export const PLAY_ROUTES = [
  'debrid',
  'torrent',
  'link',
  'relay',
  'local',
  'conversion',
  'unknown',
] as const
export type PlayRoute = (typeof PLAY_ROUTES)[number]
export const PLAY_SIGNALS = [
  'stall',
  'recovered',
  'resumed',
  'switch',
  'cancelled',
  'gap',
  'mediaError',
  'playing',
  'question',
  'pickCancelled',
  'recovering',
] as const
/** Movement compares consecutive one-second observations. A reset or a
 * missing counter gives no evidence. Subtitles means selection, never speech. */
export type Conditions = {
  type: 'conditions'
  at: number
  bytesPerSecond: number | null
  reserveMs: number | null
  audioAdvancing: boolean | null
  videoAdvancing: boolean | null
  subtitles: boolean | null
}
export type PlayEvent =
  | Conditions
  | StartEvent
  | { at: number; type: (typeof PLAY_SIGNALS)[number] }
  | {
      at: number
      type: 'requested' | 'effective' | 'candidate'
      file: number
      route: PlayRoute
    }
export type PlaybackTimeline = {
  day: string
  entries: readonly (PlayEvent & { order: number })[]
}

/** The random play code joins snapshots and Cast halves until detail expires.
 * The outcome row never contains it. Older players omit the timeline. */
export type StartReport = {
  readonly timeline?: PlaybackTimeline
  readonly id: string
  /** The `code` of app-version.json this player was built with. Older players
   * omit it. */
  readonly version?: number
  readonly sample: StartSample
} & (
  | {
      readonly mode: Exclude<PlaybackMode, 'cast'>
      readonly events: readonly StartEvent[]
    }
  | {
      readonly mode: 'cast'
      readonly half: CastStart['sender'] | CastHalf
      readonly from: keyof CastStart
    }
)

export type CastStartOutcome = StartOutcome & {
  /** `startMs` is the least she waited and this the most; none when nothing
   * bounds it. */
  startByMs?: number
}

type Place = (at: number) => number

const moved = (events: readonly StartEvent[], place: Place) =>
  events.map((event) =>
    event.type === 'stage'
      ? { ...event, from: place(event.from), at: place(event.at) }
      : { ...event, at: place(event.at) },
  )

/** What is true wherever between the two bounds the TV's half fell. */
function between(
  early: StartOutcome,
  late: StartOutcome,
  mayHaveBegun: boolean,
): CastStartOutcome {
  const { reason, ...facts } = early
  const sure: CastStartOutcome = facts
  if (late.startMs !== undefined && late.startMs !== Infinity)
    sure.startByMs = late.startMs
  if (early.verdict === late.verdict && reason === late.reason)
    return reason ? { ...sure, reason } : sure
  if (early.verdict === 'undecided' || late.verdict === 'undecided')
    return { ...sure, verdict: 'undecided' }
  // Late one way and stalled the other is a miss all the same.
  const missed = early.verdict === 'missed' && late.verdict === 'missed'
  if (missed && reason && !mayHaveBegun) return { ...sure, reason }
  return { ...sure, verdict: 'inconclusive', reason: 'unmeasured' }
}

/** One start told by two devices. The clocks are never compared: a message
 * cannot arrive before it was sent, so what the TV did a while after it got one
 * happened, for the sender, at least that while after sending it, and what the
 * TV did a while before it answered, at least that while before the answer
 * came. Each while is of one clock. The verdict is the one both bounds give,
 * and `unmeasured` when they differ. The ten seconds are the TV's alone. */
export function castStartOutcome(start: CastStart): CastStartOutcome {
  const { events, got: toSender = [], doubtMs = 0 } = start.sender
  // An explicit replacement answer is exact even after Chrome's TV picker.
  const replacement = answerIndex(events)
  const sender = events.slice(replacement)
  const { events: receiver, got: toReceiver = [] } = start.receiver ?? {
    events: [],
  }
  // Once she answers on the receiver, both the answer and the film are on its clock.
  const answer = answerIndex(receiver)
  if (answer) {
    const local = startOutcome(receiver.slice(answer))
    return between(local, local, false)
  }
  const doubt = replacement ? 0 : (doubtMs ?? Infinity)
  const told = sender.filter(({ type }) => type === 'started')
  const rest = sender.filter(({ type }) => type !== 'started')
  const later: Place = (at) => at + doubt
  if (receiver.length === 0)
    return between(
      startOutcome(sender),
      startOutcome([...told, ...moved(rest, later)]),
      false,
    )
  // The closest message of each way tells how far apart the clocks may be.
  const ahead = Math.max(...toReceiver.map((m) => m.sent - m.received))
  const behind = Math.min(...toSender.map((m) => m.received - m.sent))
  const earliest: Place = (at) => at + ahead
  const latest: Place = (at) => at + behind
  const { at } = receiver[0]!
  if (toReceiver.length === 0 || earliest(at) > latest(at)) return unmeasured()
  // Once the TV tells its half, only it knows whether the film goes on: a
  // session that the sender lost stops nothing there.
  const own = rest.filter(
    (event) =>
      event.type !== 'seen' &&
      event.type !== 'lost' &&
      !(event.type === 'failed' && event.why === 'connection'),
  )
  const theirs = receiver.filter(({ type }) => type !== 'started')
  return between(
    startOutcome([...told, ...own, ...moved(theirs, earliest)]),
    startOutcome([
      ...told,
      ...moved(own, later),
      ...moved(theirs, (when) => later(latest(when))),
    ]),
    // She left on the sender: in between, the film may have begun before that.
    own.some(({ type }) => type === 'left'),
  )
}
