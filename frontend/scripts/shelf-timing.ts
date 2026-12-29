// What a command on a shelf of Início did (#4428, spec #4418), from what the
// page had drawn at each frame. `e2e/shelf-navigation.e2e.ts` gives the
// samples; `docs/research/2026-12-27-web-shelf-navigation.md` says how to run
// it.

/** What the page showed when a frame began: what the one before it drew. */
export interface Sample {
  readonly at: number
  /** How far the row and the page are from their start. */
  readonly x: number
  readonly y: number
  /** The card with the focus ring, whole in the row. */
  readonly focus: string | null
  /** The path of the title's page, once it shows its name. */
  readonly title: string | null
  /** The cards whole in the row. */
  readonly whole: readonly string[]
  /** The cards of the row in sight with no picture yet, or another's. */
  readonly blank: readonly string[]
  readonly wrong: readonly string[]
}

export type Wanted =
  /** The row turns a page: `card`, out of it until then, comes whole in.
   * `to` is the place it should stop at, where it is known. */
  | { kind: 'page'; dir: 1 | -1; card: string; to?: number }
  | { kind: 'focus'; card: string }
  | { kind: 'scroll'; dir: 1 | -1 }
  | { kind: 'title'; href: string }

/** Less than this is no movement to see. */
const SEEN_PX = 2

/** When the page answered the command given at `pressed`, when what it asked
 * for was in place to stay, and when every picture there was ready; null for
 * what never came. `blank` and `wrong` count the cards that showed so. */
export function shelfAnswer(
  samples: readonly Sample[],
  pressed: number,
  wanted: Wanted,
  firstPressed = pressed,
) {
  const before = samples.findLast(({ at }) => at <= pressed) ?? samples[0]
  const after = samples.filter(({ at }) => at > pressed)
  const last = after.at(-1)
  const moved = (from: number, to: number, dir: number) =>
    (to - from) * dir >= SEEN_PX
  const answers = (now: Sample) => {
    if (wanted.kind === 'page') return moved(before!.x, now.x, wanted.dir)
    if (wanted.kind === 'scroll') return moved(before!.y, now.y, wanted.dir)
    if (wanted.kind === 'focus') return now.focus === wanted.card
    return now.title === wanted.href
  }
  const inPlace = (now: Sample) => {
    if (wanted.kind !== 'page') return answers(now)
    return (
      now.whole.includes(wanted.card) &&
      Math.abs(now.x - last!.x) <= 1 &&
      Math.abs(now.x - (wanted.to ?? now.x)) <= 1
    )
  }
  /** The start of the stretch at the end where all of `holds` is true. */
  const since = (holds: (now: Sample) => boolean) =>
    after[after.findLastIndex((now) => !holds(now)) + 1]
  const time = (sample: Sample | undefined) =>
    sample ? sample.at - pressed : null
  // A burst answers its last press, but pictures are visible throughout.
  const exposure =
    firstPressed === pressed
      ? after
      : samples.filter(({ at }) => at > firstPressed)
  const shown = (key: 'blank' | 'wrong') =>
    new Set(exposure.flatMap((now) => now[key])).size
  return {
    answered: time(after.find(answers)),
    landed: time(since(inPlace)),
    ready: time(
      since((now) => inPlace(now) && !now.blank.length && !now.wrong.length),
    ),
    blank: shown('blank'),
    // Each blank contributes until the next sample. Nothing is known past
    // the last frame, so a blank still there contributes no further time.
    blankCardMs: exposure.reduce((sum, { blank, at }, index) => {
      const next = exposure[index + 1]
      return next ? sum + blank.length * (next.at - at) : sum
    }, 0),
    wrong: shown('wrong'),
  }
}
