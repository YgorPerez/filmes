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

/** No answer, or one that may be another later: a 200 comes here only with
 * nothing in it to read. */
export const passing = (status = 0) =>
  status === 0 || status === 200 || status === 429 || status >= 500
const same = (a: Sample, b?: Sample) =>
  b && a.position === b.position && a.completed === b.completed

function retryable(action: string, status?: number) {
  console.warn('TV page: ' + action, status ?? 'no answer')
  return passing(status)
}

export class Place {
  private readonly _ask: Asking
  private readonly _who: Who
  private readonly _title: Title
  private _saved: Saved | undefined
  private _last: Sample | undefined
  private _waiting: Sample | undefined
  private _writing: Promise<void> | undefined
  private _given = false
  private _recording: Promise<boolean> | undefined

  constructor(ask: Asking, who: Who, title: Title) {
    this._ask = ask
    this._who = who
    this._title = title
  }

  private _position(more?: object) {
    const [chooser] = this._who.attendees
    const body = { ...this._who, ...this._title, chooser, ...more }
    return this._ask('posicao', body)
  }

  /** In ms, or the refusal; `status` 0 when no answer came. */
  async read(): Promise<number | Refusal> {
    const answer = await this._position()
    if (!answer) return { status: 0 }
    if (answer.status === 200 && answer.body) {
      this._saved = answer.body as Saved
      return this._saved.position
    }
    const said = answer.body as { error?: string } | null
    return { status: answer.status, error: said?.error }
  }

  private async _write({ position, duration, completed }: Sample) {
    const answer = await this._position({
      position: completed ? 0 : position,
      revisions: this._saved!.revisions,
      ...(duration > 0 && { duration }),
      ...(this._title.episodeId !== undefined && { completed }),
    })
    if (answer?.status === 200 && answer.body) {
      this._saved = answer.body as Saved
      return true
    }
    this._given = !retryable('place not saved', answer?.status)
    return false
  }
  private async _drain() {
    while (this._waiting && !this._given) {
      const sample = this._waiting
      this._waiting = undefined
      if (await this._write(sample)) this._last = sample
      // One that came meanwhile is tried now, and this goes with the next.
      else if (!this._waiting) {
        this._waiting = sample
        return
      }
    }
  }
  /** What waits is older than this one. */
  private _take(sample: Sample) {
    if (this._writing || this._waiting || !same(sample, this._last))
      this._waiting = sample
  }
  private async _kept() {
    if (!this._saved || this._given) return true
    if (this._waiting || this._writing) {
      this._writing ??= this._drain().finally(() => {
        this._writing = undefined
      })
      await this._writing
    }
    return this._given || !this._waiting
  }

  /** Whether nothing is left to say of a film that ended. */
  private async _recorded() {
    this._recording ??= this._record()
    const said = await this._recording
    if (!said) this._recording = undefined
    return said
  }
  private async _record() {
    const answer = await this._ask('assistida', {
      ...this._who,
      film: this._title.film,
      viewers: this._who.attendees.map((person) => ({ person })),
    })
    if (answer?.status === 200) return true
    return !retryable('not recorded', answer?.status)
  }

  /** Whether nothing of this viewing is left to save. With no `sample`, only
   * what waits. */
  async save(sample?: Sample): Promise<boolean> {
    if (sample && this._saved) this._take(sample)
    const ends = sample?.completed && this._title.episodeId === undefined
    const [kept, recorded] = await Promise.all([
      this._kept(),
      ends ? this._recorded() : true,
    ])
    return kept && recorded
  }
}
