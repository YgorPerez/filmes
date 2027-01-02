// Gathers one playback start at a time (#4326), whatever file, element or
// retry it goes through: the player says what she did and what it waits for,
// and `watchFilm` what the `<video>` shows. It judges nothing
// (`playback-start.ts`) and sends by `playback-start-report.ts`. Nothing of it
// throws at the player: what breaks ends that start as unmeasured. The site, the
// page of a TV and the receiver of a Cast each make one with their own
// `open`: a receiver opens its half.
import { SLOW_START_MS } from './playback-outcome.ts'
import {
  START_CONTROLS,
  startOutcome,
  STEADY_MS,
  type StartEvent,
  type PlayRoute,
  type StartFailure,
  type StartOutcome,
  type StartReport,
  type StartSample,
  type StartStage,
  type StartTrigger,
} from './playback-start.ts'
import { measure, measuring, notMeasured } from './playback-start-guard.ts'
import {
  type SendStart,
  type StartTeller,
  tellStart,
} from './playback-start-report.ts'
import {
  type Heard,
  LOOK_MS,
  staysPut,
  UNTOLD_MS,
  watchFilm,
} from './playback-start-watch.ts'
import { followPlay } from './playback-timeline.ts'
import { startClock } from './start-intent.ts'

export type Intent = {
  trigger: StartTrigger
  /** When she did it, by `startClock`; now, without one. */
  at?: number
  sample?: StartSample
}

/** As often as a paused film is summed up, and well within the five minutes
 * after which the server calls a play silent. */
const ASKED_MS = 60_000

const isOver = (teller: StartTeller) => {
  const { verdict, waiting, observingLateStart } = teller.outcome()
  return verdict !== 'undecided' && !waiting && !observingLateStart
}

export function playbackStarts(
  /** A start with nothing told yet. */
  open: (sample: StartSample) => StartReport,
  send: SendStart,
  observe?: (event: StartEvent, outcome: StartOutcome) => void,
) {
  let play:
    | {
        teller: StartTeller
        follow: ReturnType<typeof followPlay>
        closes?: (() => void) | undefined
        asked?: boolean
      }
    | undefined
  /** Runs while her answer is awaited: no `<video>` is there to report. */
  let asking: ReturnType<typeof setInterval> | undefined
  function exit() {
    const current = play
    play = undefined
    clearInterval(asking)
    try {
      current?.follow.detach()
      current?.teller.flush()
    } finally {
      current?.closes?.()
    }
  }
  let start:
    | {
        teller: StartTeller
        at: number
        sample: StartSample
        /** All that may begin the film, each at the earliest it may have
         * happened. */
        soonest: StartEvent[]
      }
    | undefined
  let film: ReturnType<typeof watchFilm> | undefined
  /** What the film showed in the element that left, for the one that takes
   * its place. */
  let shown: ReturnType<NonNullable<typeof film>['shown']>
  let element: HTMLVideoElement | undefined
  let timer: ReturnType<typeof setInterval> | undefined
  const heard: Heard = { counts: false }

  function stop() {
    const watched = film
    film = start = shown = undefined
    clearInterval(timer)
    measure(() => document.removeEventListener('visibilitychange', heardHidden))
    measure(() => watched?.end())
  }
  /** The measuring broke. What was told until then stays, with nobody to tell
   * the rest: each step may be the one that breaks. */
  function breaks(error: unknown) {
    notMeasured(error)
    const { teller } = start ?? {}
    measure(() => teller?.tell({ type: 'lost', at: startClock() }))
    measure(() => teller?.flush())
    measure(exit)
    stop()
  }
  const guarded = <Asked extends unknown[]>(what: (...asked: Asked) => void) =>
    measuring(what, breaks)
  /** Whether nobody can say on which side of the eight seconds the film
   * began, which `event` tells. */
  function straddles({ at }: StartEvent) {
    if (!start || !waits() || at - start.at <= SLOW_START_MS) return false
    const { startMs = Infinity } = startOutcome(start.soonest)
    return startMs <= SLOW_START_MS
  }
  // Resource Timing may become visible after the last media event. Read it
  // before a verdict can flush the report, without calling back into tell.
  function collectFirstByte() {
    const byte = film?.takeFirstByte()
    if (byte) record(byte)
  }
  function tell(event: StartEvent, earliest = event.at) {
    if (event.type !== 'firstByte') collectFirstByte()
    record(event, earliest)
  }
  function record(event: StartEvent, earliest = event.at) {
    if (!start) {
      play?.teller.record(event)
      return
    }
    const begins = event.type === 'started' || waits()
    if (begins && event.type !== 'seen' && event.type !== 'stage')
      start.soonest.push({ ...event, at: earliest })
    const told: StartEvent = straddles(event)
      ? { type: 'lost', at: earliest }
      : event
    start.teller.tell(told)
    if (observe) observe(told, start.teller.outcome())
    if (isOver(start.teller)) {
      start.teller.flush()
      stop()
    }
  }
  const now = (type: 'retry' | 'change' | 'left' | 'lost') =>
    tell({ type, at: startClock() })
  const waits = () => start?.teller.outcome().waiting === true

  /** What nobody can say of the film before she or the player leaves it: it
   * may have begun, and a wait or a stop would be a guess. A film with no
   * sound counted is left by the player itself for being silent, which the
   * next one may prove while she still waits. */
  function admits(retries = false) {
    const unsure = film?.unsure()
    if (!unsure || (retries && waits() === (unsure.of === 'sound'))) return
    if (retries || waits()) tell({ type: 'lost', at: unsure.at })
  }
  /** Out of sight, neither the wait nor the film is hers to see. A wait that
   * was too long by then stays a miss. */
  function hides() {
    if (document.hidden && waits()) now('lost')
  }
  const heardHidden = guarded(hides)
  function look() {
    film?.look()
    if (!start) return
    const { startMs, verdict } = start.teller.outcome()
    const at = startClock()
    if (startMs === undefined) {
      const unsure = film?.unsure()
      const ran = film?.ran() ?? 0
      if (unsure?.of === 'picture' && ran >= UNTOLD_MS)
        tell({ type: 'lost', at: unsure.at })
      // The wait is judged, and what plays will never say that it began.
      else if (verdict !== 'undecided' && ran >= STEADY_MS) now('lost')
      else if (at - start.at > SLOW_START_MS && !unsure)
        tell({ type: 'seen', at })
      return
    }
    const sure = film?.sure() ?? 0
    if (sure - start.at - startMs >= STEADY_MS) tell({ type: 'seen', at: sure })
  }
  function begins(sample: StartSample, at: number) {
    // Whatever was still under way is left for this one.
    if (play) left()
    if (element) staysPut(element)
    const report = open(sample)
    const labeled = START_CONTROLS.some((kind) => kind === sample)
    const teller = tellStart(
      labeled ? { ...report, sample } : report,
      send,
      () => follow.drain(),
    )
    const follow = followPlay((event) => {
      if (play?.teller !== teller) return
      if (event.type !== 'ended') return teller.record(event)
      collectFirstByte()
      teller.record(event)
      if (start) record(event)
      exit()
      stop()
    })
    play = { teller, follow, closes: send.open?.(report.id) }
    measureStart(teller, sample, at)
  }
  function measureStart(teller: StartTeller, sample: StartSample, at: number) {
    start = { teller, at, sample, soonest: [] }
    timer = setInterval(guarded(look), LOOK_MS)
    document.addEventListener('visibilitychange', heardHidden)
  }
  function left() {
    play?.follow.finish()
    admits()
    if (play?.asked || waits())
      play?.teller.record({ type: 'cancelled', at: startClock() })
    now('left')
    exit()
    stop()
  }

  function endFilm() {
    collectFirstByte()
    film?.end()
    film = undefined
  }
  function retry(continuing?: HTMLVideoElement) {
    // The same file can resume before the player ever reloads it.
    if (continuing) play?.follow.attach(continuing)
    else play?.follow.detach()
    admits(true)
    const moving = waits() ? undefined : film?.moving()
    endFilm()
    shown = undefined
    if (!start || moving === undefined) return now('retry')
    // Replay sorts by time. Count the retry at the same boundary as the
    // interruption, before the stopped picture closes the report.
    const at = Math.max(
      moving,
      start.at + (start.teller.outcome().startMs ?? 0),
    )
    tell({ type: 'retry', at })
    tell({ type: 'picture', moving: false, at })
  }
  /** One more file of the same start, and no stop: it only stops if the new
   * picture does not come in time. */
  function replace() {
    play?.follow.detach()
    const before = film?.shown()
    if (waits() || !before) return retry()
    endFilm()
    shown = before
    now('retry')
  }
  /** Tried again, with what is on the screen until something takes its place. */
  function again() {
    const video = film && element
    retry()
    if (video) watch(video)
  }
  function watch(video: HTMLVideoElement) {
    play?.follow.attach(video)
    if (!start || (film && element === video)) return
    endFilm()
    element = video
    film = watchFilm(video, tell, heard, breaks, shown)
    shown = undefined
  }

  return {
    /** What she did to have a film. While she waits for one it is the same
     * start, tried again. */
    begin: guarded(
      ({ trigger, at = startClock(), sample = 'real' }: Intent) => {
        if (waits() && start?.sample === sample) return again()
        if (play?.asked) {
          // Retain the file references, clock and code, including the sender's Cast code.
          play = { ...play, asked: false }
          clearInterval(asking)
          play.teller.answered(sample)
          measureStart(play.teller, sample, at)
        } else begins(sample, at)
        tell({ type: 'started', trigger, at })
        hides()
      },
    ),
    /** A film that opens with nobody knowing when she asked for it. */
    unknown: guarded(() => {
      begins('real', startClock())
      now('lost')
      stop()
    }),
    /** The player goes on to another file, or to this one again, by itself or
     * because she asked while she waited. */
    retry: guarded(retry),
    /** Another file, ready at the same point, takes the place of the one that
     * plays: the player's own change, and not hers. */
    replace: guarded(replace),
    /** She picked another file, voice or quality of the film that plays. */
    change: guarded(() => {
      play?.follow.detail()
      if (waits()) again()
      else now('change')
    }),
    /** `video` shows the file of this start, or is about to. */
    watch: guarded(watch),
    candidate: guarded((key: string | number, route: PlayRoute) =>
      play?.follow.candidate(key, route),
    ),
    attempt: guarded(
      (key: string | number, route: PlayRoute, via?: PlayRoute) =>
        play?.follow.attempt(key, route, via),
    ),
    decision: guarded((type: 'pickCancelled' | 'recovering') => {
      if (type === 'recovering') play?.follow.detail()
      play?.teller.record({ type, at: startClock() })
    }),
    /** `stage` is under way; gives how to say that it ended. One that outlives
     * its start says nothing. */
    stage(stage: StartStage, from = startClock()) {
      const mine = play
      return guarded(() => {
        if (mine && mine === play)
          tell({ type: 'stage', stage, from, at: startClock() })
      })
    },
    /** The player asks her something before it goes on: the wait is hers, and
     * her answer is another start. */
    asks: guarded(() => {
      if (!play || play.asked) return
      play.asked = true
      play.follow.detach()
      play.teller.record({ type: 'question', at: startClock() })
      now('lost')
      const { teller } = play
      teller.flush()
      // The same report again: nothing happened but that the page is there.
      asking = setInterval(
        guarded(() => teller.flush(true)),
        ASKED_MS,
      )
      stop()
    }),
    fails: guarded((why: StartFailure) => {
      play?.follow.detail()
      tell({ type: 'failed', why, at: startClock() })
      exit()
    }),
    /** She left, or the page closes. */
    left: guarded(left),
    waits: () => measure(waits, breaks) ?? false,
  }
}
export type PlaybackStarts = ReturnType<typeof playbackStarts>
