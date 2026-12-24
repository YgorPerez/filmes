// Whether a drawn picture keeps up with its film (#3159).

/** Seconds of film to judge by: a short hiccup is not a slow computer. */
const JUDGED = 20
/** The share of the film's frames below which it is a slideshow. */
const ENOUGH = 2 / 3
/** The most seconds of those the film may stand for its picture, all together:
 * a busy moment is less, and a film that stops every second is more. */
const STOOD = 4
/** Seconds between two looks at the frames that could not be painted. */
const LOOK = 2
/** The share of frames decoded and never painted that asks for less work. */
const SKIPPED = 0.15

export class Pace {
  private expected = 0
  private shown = 0
  private skipped = 0
  private behind = 0
  private look = { expected: 0, shown: 0, skipped: 0 }

  /** A frame came to the screen. */
  painted() {
    this.shown++
  }

  /** The time of a decoded frame passed before it was painted. */
  missed() {
    this.skipped++
  }

  /** The film was to run for `seconds` more, at `rate` frames a second, and
   * fell `behind` that many of them; fewer than none when it runs faster. */
  ran(seconds: number, rate: number, behind: number) {
    this.expected += seconds * rate
    this.behind = Math.max(0, this.behind + behind)
    if (this.behind > STOOD) return 'slow'
    if (this.expected < JUDGED * rate) return 'going'
    const slow = this.shown < this.expected * ENOUGH
    this.restart()
    return slow ? 'slow' : 'going'
  }

  /** Whether painting, not decoding, left frames behind lately. */
  paintsLate(rate: number) {
    const { look, expected, shown, skipped } = this
    if (expected - look.expected < LOOK * rate) return false
    this.look = { expected, shown, skipped }
    const missed = skipped - look.skipped
    return missed > SKIPPED * (missed + shown - look.shown)
  }

  /** Judged again from here: a seek is no slowness. */
  restart() {
    this.expected = 0
    this.shown = 0
    this.skipped = 0
    this.behind = 0
    this.look = { expected: 0, shown: 0, skipped: 0 }
  }
}
