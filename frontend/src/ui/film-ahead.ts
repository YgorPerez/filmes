// How much of the film a stream the page builds keeps ahead of what plays
// (#3726): `secondsAhead` of the network the device is on, followed during the
// film, or what the browser's buffer takes when that is less.

import { readBy } from '@filmes/finder/media-reading'
import { heldUntil } from '@filmes/finder/playback-recovery'

/** Seconds held ahead below which a full buffer is no longer enough film to
 * wait on. */
const LEAST = 10
/** What it holds from then on, of what it held as the buffer filled. */
const KEEP = 0.9
/** What is still read while another film reads first. */
const HELD_BACK = 1

/** An append the browser's buffer had no room for. */
export const isFull = (error: unknown) =>
  error instanceof DOMException && error.name === 'QuotaExceededError'

export class FilmAhead {
  /** Milliseconds spent waiting for the film to go on. */
  waited = 0
  /** Seconds the browser's buffer proved to take. */
  private takes = Infinity
  /** Another film reads first. */
  private held = false
  /** Looks again at whoever waits for room. */
  private readonly waiting = new Set<() => void>()

  constructor(
    private readonly element: HTMLVideoElement,
    /** Where the element plays, or is about to. */
    private readonly playhead: () => number,
    private readonly most: () => number,
    private readonly stopped: AbortSignal,
  ) {
    const over = readBy(element, {
      rests: () => this.waiting.size > 0,
      hold: (on) => {
        this.held = on
        if (!on) for (const check of this.waiting) check()
      },
    })
    stopped.addEventListener('abort', over, { once: true })
  }

  private limit() {
    return this.held ? HELD_BACK : Math.min(this.most(), this.takes)
  }

  /** Waits while another film reads first and enough is held. */
  turn(signal: AbortSignal) {
    if (!this.held) return
    const at = this.playhead()
    return this.room(heldUntil(this.element.buffered, at), signal)
  }

  /** Waits while the second `at` is too far ahead. */
  room(at: number, signal: AbortSignal) {
    const near = () => at <= this.playhead() + this.limit()
    if (near()) return
    const { element } = this
    const began = performance.now()
    return new Promise<void>((resolve) => {
      const stop = new AbortController()
      const over = () => {
        stop.abort()
        this.waiting.delete(check)
        this.waited += performance.now() - began
        resolve()
      }
      const check = () => {
        if (near()) over()
      }
      this.waiting.add(check)
      element.addEventListener('timeupdate', check, { signal: stop.signal })
      element.addEventListener('seeking', check, { signal: stop.signal })
      signal.addEventListener('abort', over, { signal: stop.signal })
      this.stopped.addEventListener('abort', over, { signal: stop.signal })
    })
  }

  /** The browser's buffer is full: holds less from now on, and waits until
   * some of it played. False when so little is held that waiting helps
   * nothing. */
  async full(signal: AbortSignal) {
    const at = this.playhead()
    const held = heldUntil(this.element.buffered, at) - at
    if (held < LEAST) return false
    this.takes = held * KEEP
    await this.room(at + held, signal)
    return true
  }
}
