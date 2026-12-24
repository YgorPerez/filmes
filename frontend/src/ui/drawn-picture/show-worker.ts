// Shows the frames of a drawn picture at the time of the film (#3159). The
// page's element plays the sound and is the clock: the page says where it is
// (page.ts), and between two words this worker counts by itself, so a page
// that is busy still shows the film. Decoder threads (lane.ts) work on the
// stretches ahead, and only a few decoded frames wait, since one of 1080p
// takes 6 MB. A frame whose time passed is dropped; when none is ready the
// element is held until the next ones are.

import { Lane } from './lane'
import {
  sharedNow,
  type Frame,
  type FromShow,
  type ShowFailure,
  type Packet,
  type PictureFormat,
  type ToShow,
} from './messages'
import { Pace } from './pace'
import { Painter } from './painter'
import { Stretches } from './stretches'

/** The most decoded frames kept, over every thread. */
const FRAMES = 36
/** Frames ready before an element that was held goes on. */
const READY = 4
/** Seconds the screen may stay behind the film before the film is held: one
 * late frame is not worth a gap in the sound. */
const LATE = 0.08
/** How far the element's time may step back when its speed changes. */
const STEP_BACK = 0.1
/** Milliseconds between two looks at the clock while the browser asks for no
 * frame: a hidden page, or one that has no canvas yet. */
const BEAT = 50
/** The most seconds from one look to the next: past it this worker did not run,
 * and neither did the film. The computer slept. */
const LONGEST_BEAT = 1
/** With no graphics card, the least part of its lines a picture keeps. */
const LEAST_DETAIL = 0.5

const tell = (message: FromShow) => self.postMessage(message)

/** A message after the one that opens the show. */
type Word = Exclude<ToShow, { type: 'open' }>
type Answers = {
  [Type in Word['type']]: (message: Extract<Word, { type: Type }>) => void
}

class Show {
  private readonly stretches = new Stretches()
  private readonly frames = new Map<number, Frame>()
  private readonly lanes: Lane[]
  private readonly pace = new Pace()
  private readonly painter?: Painter
  private clock = { time: 0, at: 0, rate: 0, wanted: 0 }
  private seeks = 0
  /** The frame on the screen, since the last seek. */
  private shown?: number
  /** The element stands until a `go`. */
  private held = true
  /** From a seek until its frame is ready, only the thread that has it works:
   * the others would take the processor from it. */
  private catching = true
  /** It ran since the last seek: a start may take a while. */
  private started = false
  private hidden = false
  private stopped = false
  /** When the browser last asked for a frame. */
  private asked = 0
  private beat = sharedNow()
  private size: { width: number; height: number }
  private detail = 1

  private readonly format: PictureFormat

  constructor({ canvas, format, threads }: ToShow & { type: 'open' }) {
    this.format = format
    this.size = { width: canvas.width, height: canvas.height }
    // The decoders load while the shaders are compiled.
    this.lanes = Array.from({ length: threads }, () => this.lane())
    this.painter = Painter.on(canvas, format)
    if (!this.painter) {
      this.fail('graphics')
      return
    }
    canvas.addEventListener('webglcontextlost', () => this.fail('graphics'))
    const paint = () => {
      this.asked = sharedNow()
      this.tick()
      if (!this.stopped) requestAnimationFrame(paint)
    }
    requestAnimationFrame(paint)
    setInterval(() => this.look(), BEAT)
  }

  private lane() {
    return new Lane(this.format, {
      frame: (time, frame) => this.frames.set(time, frame),
      moved: () => {
        // A film that stands shows its frame at once; one that runs, with the
        // screen's next one.
        if (this.held || !this.clock.rate) this.tick()
        else this.decode()
      },
      failed: () => this.fail('format'),
    })
  }

  private fail(reason: ShowFailure) {
    if (this.stopped) return
    this.stopped = true
    for (const lane of this.lanes) lane.close()
    tell({ type: 'failed', reason })
  }

  /** What each message of the page does. */
  private readonly answers: Answers = {
    packet: ({ packet }) => this.add(packet),
    end: () => {
      this.stretches.end()
      this.tick()
    },
    reset: () => {
      this.stretches.clear()
      this.frames.clear()
      // Their stretches are gone, and would never end.
      for (const lane of this.lanes) lane.giveUp()
    },
    evict: ({ before }) => this.stretches.evict(before),
    clock: (clock) => {
      // Said before a seek this worker already knows of: too old.
      if (clock.seek === this.seeks) this.clock = clock
    },
    seek: ({ time, seek }) => {
      this.seek(time, seek)
      this.tick()
    },
    hidden: ({ hidden }) => {
      this.hidden = hidden
      this.tick()
    },
    size: (size) => {
      this.size = size
      this.resize()
    },
  }

  hear(message: Word) {
    if (this.stopped) return
    const answer = this.answers[message.type] as (message: Word) => void
    answer(message)
  }

  private add(packet: Packet) {
    this.stretches.add(packet)
    if (this.shown === undefined) this.tick()
    else this.decode()
  }

  private seek(time: number, seek: number) {
    this.seeks = seek
    this.clock = { time, at: sharedNow(), rate: 0, wanted: 0 }
    this.held = true
    this.catching = true
    this.started = false
    this.shown = undefined
    this.pace.restart()
  }

  /** The film's time now, by the last word of the page. */
  private time() {
    const { time, at, rate } = this.clock
    return time + ((sharedNow() - at) / 1000) * rate
  }

  /** When the frame of now shows; undefined while it is not known. */
  private due() {
    const time = this.time()
    const due = this.stretches.due(time)
    const { shown } = this
    if (shown === undefined) return this.stretches.sure(time) ? due : undefined
    return due !== undefined && due < shown && shown - time < STEP_BACK
      ? shown
      : due
  }

  /** Whether the frame of `time` is on the screen, or waits for it. */
  private has(time: number) {
    return time === this.shown || this.frames.has(time)
  }

  private tick() {
    if (this.stopped) return
    const due = this.due()
    if (due !== undefined) {
      this.drop(due)
      const ready = this.has(due)
      if (ready) this.catching = false
      if (ready && due !== this.shown && !this.hidden) this.show(due)
      this.holdOrGo(due, ready)
    }
    this.decode()
  }

  /** Lets go of the frames before `due`. */
  private drop(due: number) {
    for (const time of this.frames.keys()) {
      if (time >= due) continue
      this.frames.delete(time)
      if (this.clock.rate && !this.hidden && time > (this.shown ?? Infinity))
        this.pace.missed()
    }
  }

  private show(time: number) {
    this.painter!.paint(this.frames.get(time)!)
    this.shown = time
    this.pace.painted()
  }

  private holdOrGo(due: number, ready: boolean) {
    if (this.held) {
      const next = this.stretches.from(due, READY)
      if (!ready || !next.every((time) => this.has(time))) return
      this.held = false
      this.started = true
      tell({ type: 'go', seek: this.seeks })
      return
    }
    const behind = due - (this.shown ?? -Infinity)
    if (ready || this.hidden || !this.clock.rate || behind <= LATE) return
    this.held = true
    tell({ type: 'hold', seek: this.seeks })
  }

  /** Gives the threads what comes next. */
  private decode() {
    if (this.stopped) return
    const time = this.time()
    const due = this.due() ?? this.stretches.due(time)
    if (due === undefined) return
    const missing = this.stretches
      .from(due, READY)
      .filter((next) => !this.has(next))
    this.leavePast(due)
    if (this.gone(due, missing[0])) this.startOver()
    this.assign(due)
    for (const lane of this.working(due)) this.feed(lane, missing)
  }

  /** The threads on a stretch the film is past have nothing left to do. */
  private leavePast(due: number) {
    for (const lane of this.lanes)
      if (lane.stretch && lane.stretch.end <= due) lane.giveUp()
  }

  /** The threads that may go on, the nearest stretch first. */
  private working(due: number) {
    return this.lanes
      .filter((lane) => lane.stretch && (!this.catching || lane.brings(due)))
      .sort((a, b) => a.stretch!.start - b.stretch!.start)
  }

  /** The thread the screen waits for goes on with the queue full: the ones
   * ahead of it may have filled it. */
  private feed(lane: Lane, missing: readonly number[]) {
    const wanted = () => missing.some((next) => lane.brings(next))
    while (lane.hungry && (this.room() || wanted())) lane.feed()
    lane.finish()
  }

  private room() {
    const coming = this.lanes.reduce((sum, { waiting }) => sum + waiting, 0)
    return this.frames.size + coming < FRAMES
  }

  /** Whether a thread has the frame of `due` ahead, or will take it now. */
  private coming(due: number) {
    return (
      this.lanes.some((lane) => lane.brings(due)) ||
      (this.stretches.at(due)?.taken === false &&
        this.lanes.some((lane) => lane.frees))
    )
  }

  /** Whether nobody will bring the first frame that is `missing`. One after
   * the frame of now may still wait for a thread, unless one had it already:
   * then it was let go of, and the film would stand for it for good. */
  private gone(due: number, missing?: number) {
    if (missing === undefined || this.coming(missing)) return false
    return (
      missing === due ||
      (this.held && this.stretches.at(missing)?.taken === true)
    )
  }

  /** Decodes again from the stretch of now: the film went back, or this
   * worker's guess of its time ran ahead while the page said nothing. */
  private startOver() {
    this.frames.clear()
    this.stretches.release()
    for (const [index, lane] of this.lanes.entries()) {
      if (!lane.stretch) continue
      lane.close()
      this.lanes[index] = this.lane()
    }
  }

  private assign(due: number) {
    for (const lane of this.lanes) {
      if (lane.stretch) continue
      const stretch = this.stretches.next(due)
      if (!stretch || (this.catching && stretch.start > due)) return
      lane.take(stretch)
    }
  }

  /** Whether `time` should be on the screen: without its packets the film
   * waits for the network. */
  private showing(time: number) {
    return this.clock.wanted && !this.hidden && this.stretches.sure(time)
  }

  /** Goes on while the browser asks for no frame, and judges the pace. */
  private look() {
    if (this.stopped) return
    const now = sharedNow()
    const seconds = Math.min((now - this.beat) / 1000, LONGEST_BEAT)
    this.beat = now
    if (now - this.asked > 4 * BEAT) this.tick()
    const time = this.time()
    const rate = this.stretches.rate(time)
    if (!rate || !this.showing(time)) return
    // Faster than the film's own speed, a frame less is no slideshow.
    const speed = Math.min(1, this.clock.wanted)
    const behind = this.started ? seconds * (speed - this.clock.rate) : 0
    if (this.pace.ran(seconds * speed, rate, behind) === 'slow')
      this.fail('slow')
    else if (this.pace.paintsLate(rate)) this.simplify()
  }

  /** With no graphics card, fewer lines are painted before the film is given
   * up. */
  private simplify() {
    if (!this.painter?.software || this.detail <= LEAST_DETAIL) return
    this.detail = Math.max(LEAST_DETAIL, this.detail * 0.75)
    this.resize()
  }

  private resize() {
    const { width, height } = this.size
    this.painter?.resize(
      Math.max(1, Math.round(width * this.detail)),
      Math.max(1, Math.round(height * this.detail)),
    )
  }
}

let show: Show | undefined
self.onmessage = ({ data }: MessageEvent<ToShow>) => {
  if (data.type === 'open') show = new Show(data)
  else show?.hear(data)
}
