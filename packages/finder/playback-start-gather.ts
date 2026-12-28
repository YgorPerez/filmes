// Gathers one playback start at a time (#4326), whatever file, element or
// retry it goes through: the player says what she did and what it waits for,
// and `watchFilm` what the `<video>` shows. It judges nothing
// (`playback-start.ts`) and sends by `playback-start-report.ts`. The site, the
// page of a TV and the receiver of a Cast each make one with their own
// `open`: a receiver opens its half.
import { SLOW_START_MS } from './playback-outcome.ts'
import {
  STEADY_MS,
  type StartEvent,
  type StartFailure,
  type StartReport,
  type StartSample,
  type StartStage,
  type StartTrigger,
} from './playback-start.ts'
import {
  type SendStart,
  type StartTeller,
  tellStart,
} from './playback-start-report.ts'
import { LOOK_MS, watchFilm, type Heard } from './playback-start-watch.ts'
import { startClock } from './start-intent.ts'

export type Intent = {
  trigger: StartTrigger
  /** When she did it, by `startClock`; now, without one. */
  at?: number
  sample?: StartSample
}

const isOver = (teller: StartTeller) => {
  const { verdict, waiting } = teller.outcome()
  return verdict !== 'undecided' && !waiting
}

export function playbackStarts(
  /** A start with nothing told yet. */
  open: (sample: StartSample) => StartReport,
  send: SendStart,
) {
  let start:
    | { teller: StartTeller; at: number; sample: StartSample }
    | undefined
  let film: ReturnType<typeof watchFilm> | undefined
  let element: HTMLVideoElement | undefined
  let timer: ReturnType<typeof setInterval> | undefined
  const heard: Heard = { counts: false }

  function stop() {
    clearInterval(timer)
    film?.end()
    film = start = undefined
  }
  function tell(event: StartEvent) {
    if (!start) return
    start.teller.tell(event)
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
   * next one may prove. */
  function admits(retries = false) {
    const unsure = waits() ? film?.unsure() : undefined
    if (unsure && !(retries && unsure.of === 'sound'))
      tell({ type: 'lost', at: unsure.at })
  }
  function look() {
    film?.look()
    if (!start) return
    const { startMs } = start.teller.outcome()
    const at = startClock()
    if (startMs === undefined) {
      if (at - start.at > SLOW_START_MS && !film?.unsure())
        tell({ type: 'seen', at })
      return
    }
    const sure = film?.sure() ?? 0
    if (sure - start.at - startMs >= STEADY_MS) tell({ type: 'seen', at: sure })
  }
  function begins(sample: StartSample, at: number) {
    // Whatever was still under way is left for this one.
    if (start) left()
    start = { teller: tellStart(open(sample), send), at, sample }
    timer = setInterval(look, LOOK_MS)
  }
  function left() {
    admits()
    now('left')
    start?.teller.flush()
    stop()
  }

  function retry() {
    admits(true)
    const moving = waits() ? undefined : film?.moving()
    if (moving !== undefined)
      tell({ type: 'picture', moving: false, at: moving })
    film?.end()
    film = undefined
    now('retry')
  }
  /** Tried again, with what is on the screen until something takes its place. */
  function again() {
    const video = film && element
    retry()
    if (video) watch(video)
  }
  function watch(video: HTMLVideoElement) {
    if (!start || (film && element === video)) return
    film?.end()
    element = video
    film = watchFilm(video, tell, heard)
  }

  return {
    /** What she did to have a film. While she waits for one it is the same
     * start, tried again. */
    begin({ trigger, at = startClock(), sample = 'real' }: Intent) {
      if (waits() && start?.sample === sample) return again()
      begins(sample, at)
      tell({ type: 'started', trigger, at })
    },
    /** A film that opens with nobody knowing when she asked for it. */
    unknown() {
      begins('real', startClock())
      now('lost')
      stop()
    },
    /** The player goes on to another file, or to this one again, by itself or
     * because she asked while she waited. */
    retry,
    /** She picked another file, voice or quality of the film that plays. */
    change: () => (waits() ? again() : now('change')),
    /** `video` shows the file of this start, or is about to. */
    watch,
    /** `stage` is under way; gives how to say that it ended. One that outlives
     * its start says nothing. */
    stage(stage: StartStage, from = startClock()) {
      const mine = start
      return () => {
        if (mine && mine === start)
          tell({ type: 'stage', stage, from, at: startClock() })
      }
    },
    /** The player asks her something before it goes on: the wait is hers, and
     * her answer is another start. */
    asks() {
      now('lost')
    },
    fails: (why: StartFailure) =>
      tell({ type: 'failed', why, at: startClock() }),
    /** She left, or the page closes. */
    left,
    waits,
  }
}
export type PlaybackStarts = ReturnType<typeof playbackStarts>
