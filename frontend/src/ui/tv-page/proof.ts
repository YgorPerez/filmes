import type { TestedTvKind } from '@filmes/engine/tv-kinds'
import type { Asking } from './site'

/** A title that begins later than this was resumed. */
const BEGINS_MS = 60_000
/** The most of it that may be jumped over for it to count as watched whole. */
const JUMPED = 0.1

/** What takes a kind of TV out of "em teste" (#4028): a title that played
 * whole on it. */
export class Proof {
  private readonly _ask: Asking
  private readonly _kind: TestedTvKind | undefined
  /** How much of the title was not played. */
  private _jumped = 0
  /** Whether it cannot count. */
  private _spoiled = false
  private _told = false

  constructor(ask: Asking, kind?: TestedTvKind) {
    this._ask = ask
    this._kind = kind
  }

  /** Another title, from `position`. */
  begins(position: number) {
    this._jumped = position
    this._spoiled = position > BEGINS_MS
    this._told = false
  }
  jumps(by: number) {
    this._jumped += by
  }
  spoil() {
    this._spoiled = true
  }
  /** The title got to its end: tells the server the kind of TV, and nothing of
   * the title. With no answer, the next time tells it again. */
  async ends(duration: number) {
    if (!this._kind || this._told || this._spoiled) return
    if (this._jumped > duration * JUMPED) return
    this._told = true
    const answer = await this._ask('desfecho', { finished: this._kind })
    if (answer?.status === 204) return
    this._told = false
    console.warn('TV page: kind not told', answer?.status ?? 'no answer')
  }
}
