// How a player tells the server of a playback start (#4329): the whole start so
// far, at the intent, each time what is known of it changes, and as the page
// closes. The server keeps the fullest report of each id and closes the start
// after five minutes with no news, so one report lost or sent twice changes
// nothing (`frontend/server/playback-starts.ts`). The outbox keeps unacknowledged snapshots
// across restarts, independently of the short retry window for judgment.
//
// Any client sends `{ start: report }` and nothing beside it, by the
// `desfecho` it already has:
// - the site and the sender of a Cast, `sendWebStart`;
// - the TV's page and the Cast receiver, `ask('desfecho', { start: report })`;
// - the app, `requests.save("desfecho", device, JSONObject().put("start", …))`.
import app from './app-version.json' with { type: 'json' }
import {
  startOutcome,
  type CastHalf,
  type PlayEvent,
  type StartEvent,
  type StartMessage,
  type StartOutcome,
  type StartReport,
  type StartSample,
} from './playback-start.ts'
import { notMeasured } from './playback-start-guard.ts'
import { playbackTimeline } from './playback-timeline.ts'
import { startOutbox } from './playback-start-outbox.ts'
import { MOST_TOLD } from './playback-start-validation.ts'
import { deviceStorage, pageAccess, tellSiteCuts } from './pending-starts.ts'
import { PAGE_ACCESS, siteFetch } from './web-profile.ts'

export { startOutbox, MOST_TOLD }
export {
  FURTHEST,
  isCutBody,
  isPlaybackCode,
  isStartBody,
  isVersion,
} from './playback-start-validation.ts'

/** Kept for how the start ends. */
const SPARE = 40

/** The waits before what decides a start is sent again, together less than the
 * five minutes the server waits for news. */
const AGAIN_MS = [2000, 10_000, 30_000, 60_000, 120_000]

/** Only an acknowledged write can leave the outbox. */
export const isTold = (status: number | undefined) =>
  status !== undefined && status >= 200 && status < 300

/** A new id. `crypto.randomUUID` came after the browsers of old TVs. */
export const startId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')

/** What `events` say by themselves. The TV's half of a Cast has no intent: it
 * is followed from the first thing it told. */
function outcomeOf(report: StartReport, events: readonly StartEvent[]) {
  const [first] = events
  if (!first || report.mode !== 'cast' || report.from === 'sender')
    return startOutcome(events)
  return startOutcome([
    { type: 'started', at: first.at, trigger: 'play' },
    ...events,
  ])
}

export type StartTeller = {
  /** The answer can change where the film comes from. A test remains a test. */
  answered: (sample: StartSample) => void
  record: (event: PlayEvent) => void
  /** What happened, by the rules of `StartEvent`. A wait that passes eight
   * seconds is told with a `seen` as it does. */
  tell: (event: StartEvent) => void
  /** A message of a Cast that arrived. */
  got: (message: StartMessage) => void
  /** Sends what was not sent: as the page closes, after its `left`, and as the
   * sender of a Cast is done with it. `whole`: even with nothing new. */
  flush: (whole?: boolean) => void
  /** What this device knows of the start so far. For a Cast it is only its
   * half, and the times of the TV's count from the first thing it told. */
  outcome: () => StartOutcome
  /** All of it so far, for another page to go on from. */
  report: () => StartReport
}

/** Gives `false`, or a promise of it, for a report worth sending again. `open`,
 * where the device can keep that a play has no end yet, gives how to say that it
 * has one. */
export type SendStart = ((report: StartReport) => unknown) & {
  open?: (id: string) => () => void
}

/** Tells one start by `send`. `begun` has no events yet, or the ones another
 * page told. */
export function tellStart(
  begun: StartReport,
  send: SendStart,
  drainConditions?: () => void,
): StartTeller {
  const half: CastHalf = begun.mode === 'cast' ? begun.half : begun
  let sample = begun.sample
  const events = [...half.events]
  let timeline = events[0]
    ? playbackTimeline(events[0].at, begun.timeline)
    : undefined
  let batch: ReturnType<typeof setTimeout> | undefined
  function record(event: PlayEvent) {
    if (event.type === 'seen') return
    // Drain earlier samples before assigning this event its ordinal.
    if (event.type !== 'conditions') drainConditions?.()
    batch ??= setTimeout(() => flush(), 10000)
    timeline ??= playbackTimeline(event.at)
    timeline.record(event)
    untold = true
  }
  const got = [...(half.got ?? [])]
  let outcome = outcomeOf(begun, events)
  let untold = false
  /** Of the last report sent, which has all of those before it. */
  let sends = 0
  let again: ReturnType<typeof setTimeout> | undefined

  function report(): StartReport {
    const detail = {
      version: app.code,
      ...(timeline && { timeline: timeline.snapshot() }),
    }
    if (begun.mode !== 'cast')
      return { ...begun, sample, ...detail, events: [...events] }
    const told = {
      ...begun.half,
      events: [...events],
      ...(got.length > 0 && { got: [...got] }),
    }
    return { ...begun, sample, ...detail, half: told }
  }
  /** Nothing waits for this, the film least of all. */
  async function deliver(tries = 0) {
    clearTimeout(batch)
    batch = undefined
    clearTimeout(again)
    untold = false
    const mine = ++sends
    let told: unknown = false
    try {
      told = await send(report())
    } catch (error) {
      notMeasured(error)
    }
    const wait = AGAIN_MS[tries]
    if (told !== false || mine !== sends || wait === undefined) return
    // One that decides nothing yet is told whole by the next. What a Cast got
    // places the other half, and may have no next.
    if (outcome.verdict === 'undecided' && got.length === 0) return
    again = setTimeout(() => void deliver(tries + 1), wait)
  }
  function flush(whole = false) {
    if (untold || whole) void deliver()
  }
  /** Whether the server has no use for `event`. */
  function useless({ type }: StartEvent) {
    const over =
      outcome.verdict !== 'undecided' &&
      !outcome.waiting &&
      !outcome.observingLateStart
    if (events.length > 0 && over && type !== 'started') return true
    const often = type === 'stage' || type === 'retry' || type === 'seen'
    return events.length >= MOST_TOLD - (often ? SPARE : 0)
  }
  function tell(event: StartEvent) {
    // The last `seen` vouches for the ones before it.
    const last = events[events.length - 1]
    if (event.type === 'seen' && last?.type === 'seen') events.pop()
    // The media listener already records these, including after judgment.
    if (!['pause', 'seek', 'ended'].includes(event.type)) record(event)
    if (useless(event)) return
    const first = events.length === 0
    const before = outcome
    events.push(event)
    untold = true
    outcome = outcomeOf(begun, events)
    if (
      first ||
      outcome.verdict !== before.verdict ||
      outcome.waiting !== before.waiting ||
      outcome.observingLateStart !== before.observingLateStart
    )
      flush()
  }
  return {
    answered(next) {
      if (sample === 'real' || sample === 'own-copy') sample = next
    },
    tell,
    record,
    got(message) {
      if (got.length >= MOST_TOLD) return
      got.push(message)
      untold = true
    },
    flush,
    outcome: () => outcome,
    report,
  }
}

/** Sends a report from a page of the site; `shared`, from a browser that
 * entered with the Casa's password. It may be the last thing the page does,
 * and never fails the film. */
export const sendWebStart = ({ shared = false }: { shared?: boolean } = {}) => {
  const access = pageAccess()
  const outbox = startOutbox(
    shared ? 'shared' : 'site',
    async (report: StartReport): Promise<boolean> => {
      const said = await siteFetch(`/api/${shared ? 'casa' : 'tv'}/desfecho`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(access && { [PAGE_ACCESS]: access }),
        },
        body: JSON.stringify({ start: report }),
        keepalive: true,
        redirect: 'error',
      }).then(
        ({ status }) => status,
        (error: Error) => error.name,
      )
      if (typeof said === 'string' || !isTold(said))
        console.warn('playback start: not told:', said)
      return isTold(typeof said === 'number' ? said : undefined)
    },
  )
  // What waited went first.
  void outbox.resumed.then(() => tellSiteCuts(deviceStorage()))
  return outbox
}
