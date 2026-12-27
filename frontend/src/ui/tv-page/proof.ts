import type { TestedTvKind } from '@filmes/engine/tv-kinds'
import type { Asking } from './site'

/** A title that begins later than this was resumed. */
const BEGINS_MS = 60_000
/** The most of it that may be jumped over for it to count as watched whole. */
const JUMPED = 0.1

/** What takes a kind of TV out of "em teste" (#4028): a title that played
 * whole on it. */
export class Proof {
  readonly #ask: Asking
  readonly #kind: TestedTvKind | undefined
  /** How much of the title was not played. */
  #jumped = 0
  /** Whether it cannot count. */
  #spoiled = false
  #told = false

  constructor(ask: Asking, kind?: TestedTvKind) {
    this.#ask = ask
    this.#kind = kind
  }

  /** Another title, from `position`. */
  begins(position: number) {
    this.#jumped = position
    this.#spoiled = position > BEGINS_MS
    this.#told = false
  }
  jumps(by: number) {
    this.#jumped += by
  }
  spoil() {
    this.#spoiled = true
  }
  /** The title got to its end: tells the server the kind of TV, and nothing of
   * the title. With no answer, the next time tells it again. */
  async ends(duration: number) {
    if (!this.#kind || this.#told || this.#spoiled) return
    if (this.#jumped > duration * JUMPED) return
    this.#told = true
    const answer = await this.#ask('desfecho', { finished: this.#kind })
    if (answer?.status === 204) return
    this.#told = false
    console.warn('TV page: kind not told', answer?.status ?? 'no answer')
  }
}
