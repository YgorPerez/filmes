import { playbackCodes } from '@filmes/finder/playback-code'
// The sender's half of a playback start on a Chromecast (#4328): when she may
// have chosen the TV, what kept the title from it, and the messages that let
// the server place the TV's half, which has a clock of its own
// (`castStartOutcome`). The TV alone tells of the film.
//
// Chrome never says when a TV was chosen (#4325). The choice falls between her
// tap, when Chrome's window opens, and `SESSION_STARTING`, which comes once the
// TV has answered: the start counts from the second, with all of what lies
// between as its doubt. With a session already there, her tap is exact.
//
// Nothing here waits for a report, nor changes what she sees. What a page calls
// is `castStarts`, which never throws: a start whose measuring breaks is left
// as it was told.
import type { StartFailure, StartTrigger } from '@filmes/finder/playback-start'
import {
  measure,
  measuring,
  notMeasured,
} from '@filmes/finder/playback-start-guard'
import {
  type SendStart,
  sendWebStart,
  startId,
  type StartTeller,
  tellStart,
} from '@filmes/finder/playback-start-report'
import { SLOW_START_MS } from '@filmes/finder/playback-outcome'
import { startClock, tapTime } from '@filmes/finder/start-intent'

/** What the title takes to the receiver, which answers with one of its own. */
export type StartStamp = { id: string; sent: number }

type Start = {
  id: string
  told: StartTeller
  /** Nothing was sent to the server yet: a question may still come before the
   * film, and then the start is her answer. */
  held: boolean
  reported: boolean
  asked?: boolean
  /** The title is on its way, or there. */
  sent: boolean
  /** The TV opens it. */
  taken: boolean
  /** The TV has the title, and tells its half. */
  there: boolean
  /** The receiver was greeted, and did not answer yet. */
  greeting: boolean
  /** When what it waits for now began. */
  since: number
  late?: ReturnType<typeof setTimeout>
}

class CastStarts {
  readonly #send: SendStart
  readonly codes = playbackCodes()
  readonly #person: string
  /** When Chrome's window opened, while nobody knows what came of it. */
  #opened: number | undefined
  #pending: ReturnType<CastStarts['codes']['pendingChoice']> | undefined
  /** She left with that window open. */
  #gone: number | undefined
  #start: Start | undefined

  constructor(send: SendStart = sendWebStart(), person = '') {
    this.#person = person
    this.#send = send
  }

  #begin(at: number, trigger?: StartTrigger, doubtMs?: number) {
    this.#over()
    const id = startId()
    if (this.#pending) this.#pending(id)
    else if (this.#gone === undefined) this.codes.rememberCode(id, this.#person)
    this.#pending = undefined
    const half = { events: [], ...(doubtMs !== undefined && { doubtMs }) }
    const start: Start = {
      id,
      told: tellStart(
        {
          id,
          mode: 'cast',
          // A browser a test drives is no real start.
          sample: navigator.webdriver ? 'controlled' : 'real',
          from: 'sender',
          half,
        },
        (report) => {
          if (start.held) return
          start.reported = true
          return this.#send(report)
        },
      ),
      held: true,
      reported: false,
      sent: false,
      taken: false,
      there: false,
      greeting: false,
      since: at,
    }
    this.#start = start
    this.#arm(start)
    addEventListener('pagehide', this.#hidden)
    if (trigger) start.told.tell({ type: 'started', at, trigger })
    return start
  }
  #arm(start: Start) {
    start.late = setTimeout(
      measuring(() => this.#waits(start), this.breaks),
      SLOW_START_MS + 1,
    )
  }
  /** Sends what is known, held until now. */
  #reveal(start: Start) {
    start.held = false
    start.told.flush(!start.reported)
  }
  /** Eight seconds, and no film for sure while the title did not leave. Once
   * it did, only the TV knows. */
  #waits(start: Start) {
    if (!start.sent) start.told.tell({ type: 'seen', at: startClock() })
    this.#reveal(start)
  }
  /** The measuring broke: what it knows goes, and nothing more is told of
   * it. Each step may be the one that breaks. */
  readonly breaks = (error: unknown) => {
    notMeasured(error)
    this.cancelled()
    const start = this.#start
    if (!start) return
    measure(() => start.told.tell({ type: 'lost', at: startClock() }))
    measure(() => this.#reveal(start))
    measure(() => this.#over())
  }
  readonly #hidden = measuring(
    () => {
      if (!this.#start) return
      if (this.#start.sent) this.#reveal(this.#start)
      else this.left()
    },
    (error) => this.breaks(error),
  )
  /** This page has no more to tell of it. */
  #over() {
    if (!this.#start) return
    clearTimeout(this.#start.late)
    this.#start = undefined
    removeEventListener('pagehide', this.#hidden)
  }
  #stage(stage: 'connection' | 'progress' | 'receiver' | 'preparation') {
    const start = this.#start
    if (!start) return
    const at = startClock()
    if (at > start.since)
      start.told.tell({ type: 'stage', stage, from: start.since, at })
    start.since = at
  }
  /** The start of a choice made by now, or by when she left. Nothing when no
   * choice was asked for. */
  #choice() {
    const opened = this.#opened
    this.#opened = undefined
    if (opened === undefined) return
    const at = this.#gone ?? startClock()
    this.#begin(at, 'tv-selected', at - opened)
    if (this.#gone !== undefined) this.#end({ type: 'left' }, at)
  }

  /** Her tap. `there`: a TV is connected already. */
  tapped(there: boolean) {
    this.#over()
    this.#gone = undefined
    this.#opened = there ? undefined : tapTime()
    this.#pending =
      there || !this.#person
        ? undefined
        : this.codes.pendingChoice(this.#person)
    if (there) this.#begin(tapTime(), 'play')
  }
  /** Chrome says that a TV has answered, so one was chosen. */
  chosen() {
    this.#choice()
  }
  connected() {
    this.#choice()
    this.#stage('connection')
  }
  /** She closed Chrome's window: there was no start. */
  cancelled() {
    this.#pending?.()
    this.#pending = undefined
    this.#opened = undefined
  }
  /** Chrome gave no session. `listed`: it had a TV to choose; with none, it
   * says the same of a window that she closed, and the intent is not told. */
  notConnected(listed: boolean) {
    if (listed) this.#choice()
    else {
      if (this.#opened === undefined) return
      this.#opened = undefined
      this.#begin(startClock())
    }
    this.failed('connection')
  }
  /** Something is on there, and she is asked whether to replace it: the start
   * will be her answer. */
  asked() {
    const start = this.#start
    if (!start || start.asked) return
    clearTimeout(start.late)
    start.asked = true
    start.sent = false
    start.there = false
    const at = startClock()
    start.told.record({ type: 'question', at })
    start.told.tell({ type: 'lost', at })
  }
  /** The receiver is asked what it has on. */
  greets() {
    this.#stage('progress')
    if (this.#start) this.#start.greeting = true
  }
  greeted() {
    if (!this.#start?.greeting) return
    this.#start.greeting = false
    this.#stage('receiver')
  }
  /** A title goes there; `answered`, by her yes to replacing what is on. Gives
   * what makes its stamp as it leaves. */
  title(answered: boolean): () => StartStamp {
    if (answered && this.#start?.asked) {
      const start = this.#start
      start.asked = false
      start.since = tapTime()
      this.#arm(start)
      start.told.tell({ type: 'started', trigger: 'play', at: start.since })
    } else if (answered || !this.#start || this.#start.sent)
      this.#begin(tapTime(), 'play')
    const start = this.#start!
    return () => {
      if (this.#start === start) {
        start.sent = true
        this.#stage('preparation')
      }
      return { id: start.id, sent: startClock() }
    }
  }
  /** The TV got the title, and says so by its own clock. */
  got({ id, sent }: StartStamp) {
    const start = this.#start
    if (start?.id !== id) return
    start.there = true
    start.told.got({ sent, received: startClock() })
    this.#reveal(start)
  }
  taken() {
    if (!this.#start?.sent) return
    this.#start.taken = true
    this.#reveal(this.#start)
  }
  /** The TV shows the film, or another took its place: the rest is its to
   * tell. */
  shown() {
    if (this.#start?.taken) this.#over()
  }
  replaced() {
    this.#over()
  }
  failed(why: StartFailure) {
    this.#end({ type: 'failed', why })
  }
  /** The session is gone. Once the TV has the title it may play it with this
   * browser far away, so its half says what came of it. */
  ended() {
    const start = this.#start
    if (!start?.there && !start?.taken) return this.failed('connection')
    this.#reveal(start)
    this.#over()
  }
  /** She cancelled, or stopped the TV. */
  left() {
    if (this.#opened !== undefined) {
      this.#gone ??= startClock()
      this.#pending?.()
      this.#pending = undefined
    }
    this.#end({ type: 'left' })
  }
  /** What waited here closed. A title the TV took goes on without it. */
  closed() {
    if (this.#start?.taken) this.#over()
    else this.left()
  }
  #end(
    end: { type: 'failed'; why: StartFailure } | { type: 'left' },
    at = startClock(),
  ) {
    const start = this.#start
    if (!start) return
    if (end.type === 'left' && !start.taken)
      start.told.record({ type: 'cancelled', at })
    start.told.tell({ ...end, at })
    this.#reveal(start)
    this.#over()
  }
}

/** What a page calls: `title` alone gives something, and gives nothing when it
 * breaks, as a page from before sends no stamp. */
export function castStarts(send?: SendStart, person?: string) {
  const starts = new CastStarts(send, person)
  const safely = <Asked extends unknown[]>(what: (...asked: Asked) => void) =>
    measuring(what, starts.breaks)
  return {
    advanceCode: starts.codes.advanceCode,
    tapped: safely((there: boolean) => starts.tapped(there)),
    chosen: safely(() => starts.chosen()),
    connected: safely(() => starts.connected()),
    cancelled: safely(() => starts.cancelled()),
    notConnected: safely((listed: boolean) => starts.notConnected(listed)),
    asked: safely(() => starts.asked()),
    greets: safely(() => starts.greets()),
    greeted: safely(() => starts.greeted()),
    title(answered: boolean): () => StartStamp | undefined {
      const stamp = measure(() => starts.title(answered), starts.breaks)
      return () => stamp && measure(stamp, starts.breaks)
    },
    got: safely((stamp: StartStamp) => starts.got(stamp)),
    taken: safely(() => starts.taken()),
    shown: safely(() => starts.shown()),
    replaced: safely(() => starts.replaced()),
    failed: safely((why: StartFailure) => starts.failed(why)),
    ended: safely(() => starts.ended()),
    left: safely(() => starts.left()),
    closed: safely(() => starts.closed()),
  }
}
export type CastStartsHere = ReturnType<typeof castStarts>
