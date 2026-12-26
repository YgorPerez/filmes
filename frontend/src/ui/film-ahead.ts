// How much of the film a stream the page builds keeps ahead of what plays
// (#3726): `secondsAhead` of the network the device is on, followed during the
// film, or what the browser's buffer takes when that is less.

import { heldUntil } from '@filmes/finder/playback-recovery'

/** Seconds held ahead below which a full buffer is no longer enough film to
 * wait on. */
const LEAST = 10
/** What it holds from then on, of what it held as the buffer filled. */
const KEEP = 0.9

/** An append the browser's buffer had no room for. */
export const isFull = (error: unknown) =>
  error instanceof DOMException && error.name === 'QuotaExceededError'

export class FilmAhead {
  /** Milliseconds spent waiting for the film to go on. */
  waited = 0
  /** Seconds the browser's buffer proved to take. */
  private takes = Infinity

  constructor(
    private readonly element: HTMLVideoElement,
    /** Where the element plays, or is about to. */
    private readonly playhead: () => number,
    private readonly most: () => number,
    private readonly stopped: AbortSignal,
  ) {}

  /** Waits while the second `at` is too far ahead. */
  room(at: number, signal: AbortSignal) {
    const near = () => at <= this.playhead() + Math.min(this.most(), this.takes)
    if (near()) return
    const { element } = this
    const began = performance.now()
    return new Promise<void>((resolve) => {
      const stop = new AbortController()
      const over = () => {
        stop.abort()
        this.waited += performance.now() - began
        resolve()
      }
      const check = () => {
        if (near()) over()
      }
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
