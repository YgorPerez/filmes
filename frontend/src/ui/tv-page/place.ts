import type { Asking } from './site'

// Where the person is in the title (ADR 0014, "Film playback position"): read
// as it opens, and saved over the revisions last acknowledged, one write at a
// time. A write the server refuses means another device has the place by now,
// and this viewing writes no more. A film that ended is also recorded, once;
// an episode is, with its place.

export type Sample = { position: number; duration: number; completed: boolean }
type Saved = { position: number; revisions: number[] }
type Who = { household: string; attendees: string[] }
type Title = {
  film: string
  episodeId?: string
  season?: number
  episode?: number
}
type Refusal = { status: number; error?: string }

/** No answer, or one that may be another later. */
const passing = (status = 0) => status === 0 || status === 429 || status >= 500
const same = (a?: Sample, b?: Sample) =>
  a?.position === b?.position && a?.completed === b?.completed

export class Place {
  readonly #ask: Asking
  readonly #who: Who
  readonly #title: Title
  #saved: Saved | undefined
  #last: Sample | undefined
  #waiting: Sample | undefined
  #writing: Promise<void> | undefined
  #given = false
  #recording: Promise<boolean> | undefined

  constructor(ask: Asking, who: Who, title: Title) {
    this.#ask = ask
    this.#who = who
    this.#title = title
  }

  #position(more?: object) {
    const [chooser] = this.#who.attendees
    const body = { ...this.#who, ...this.#title, chooser, ...more }
    return this.#ask('posicao', body)
  }

  /** In ms, or the refusal; `status` 0 when no answer came. */
  async read(): Promise<number | Refusal> {
    const answer = await this.#position()
    if (!answer) return { status: 0 }
    if (answer.status === 200) {
      this.#saved = answer.body as Saved
      return this.#saved.position
    }
    const said = answer.body as { error?: string } | null
    return { status: answer.status, error: said?.error }
  }

  async #write({ position, duration, completed }: Sample) {
    const answer = await this.#position({
      position: completed ? 0 : position,
      revisions: this.#saved!.revisions,
      ...(duration > 0 && { duration }),
      ...(this.#title.episodeId !== undefined && { completed }),
    })
    if (answer?.status === 200) {
      this.#saved = answer.body as Saved
      return true
    }
    this.#given = !passing(answer?.status)
    console.warn('TV page: place not saved', answer?.status ?? 'no answer')
    return false
  }
  async #drain() {
    while (this.#waiting && !this.#given) {
      const sample = this.#waiting
      this.#waiting = undefined
      if (await this.#write(sample)) this.#last = sample
      // One that came meanwhile is tried now, and this goes with the next.
      else if (!this.#waiting) {
        this.#waiting = sample
        return
      }
    }
  }
  /** What waits is older than this one. */
  #take(sample: Sample) {
    if (this.#writing || this.#waiting || !same(sample, this.#last))
      this.#waiting = sample
  }
  async #kept() {
    if (!this.#saved || this.#given) return true
    if (this.#waiting || this.#writing) {
      this.#writing ??= this.#drain().finally(() => {
        this.#writing = undefined
      })
      await this.#writing
    }
    return this.#given || !this.#waiting
  }

  /** Whether nothing is left to say of a film that ended. */
  async #recorded() {
    this.#recording ??= this.#record()
    const said = await this.#recording
    if (!said) this.#recording = undefined
    return said
  }
  async #record() {
    const answer = await this.#ask('assistida', {
      ...this.#who,
      film: this.#title.film,
      viewers: this.#who.attendees.map((person) => ({ person })),
    })
    if (answer?.status === 200) return true
    console.warn('TV page: not recorded', answer?.status ?? 'no answer')
    return !passing(answer?.status)
  }

  /** Whether nothing of this viewing is left to save. With no `sample`, only
   * what waits. */
  async save(sample?: Sample): Promise<boolean> {
    if (sample && this.#saved) this.#take(sample)
    const ends = sample?.completed && this.#title.episodeId === undefined
    const [kept, recorded] = await Promise.all([
      this.#kept(),
      ends ? this.#recorded() : true,
    ])
    return kept && recorded
  }
}
