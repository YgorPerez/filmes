// What a command on a title's page did (#4437, spec #4418), from what the page
// had drawn at each frame. `e2e/title-pages.e2e.ts` gives the samples;
// `docs/research/2026-12-27-web-title-pages.md` says how to run it.

/** What the page showed when a frame began: what the one before it drew. */
export interface Sample {
  readonly at: number
  /** The path of the title's page and the name it shows. */
  readonly title: string | null
  /** Whether it is still a skeleton, or its part has room for controls that
   * did not come yet. */
  readonly busy: boolean
  /** The part whose tab has the look of the open one, the part in sight, and
   * how many things it lists. */
  readonly tab: string | null
  readonly part: string | null
  readonly items: number
  /** How far the card she opened is from the top of the window; null when it
   * is not in it. */
  readonly card: number | null
  /** That card is drawn as pressed. */
  readonly held: boolean
  /** The pictures in sight that did not come yet, or are another title's. */
  readonly blank: number
  readonly wrong: number
}

export type Wanted =
  /** The part of one of her tabs, with all it lists. */
  | { kind: 'part'; part: string; items: number }
  /** The page at this path, with this name. */
  | { kind: 'title'; title: string }
  /** The page she came from, with the card she opened where it was. */
  | { kind: 'card'; at: number }

/** When the page acknowledged the command given at `pressed`, when what it
 * asked for was there to stay, and when its pictures were too; null for what
 * never came. `strayed`: the acknowledgement was taken back meanwhile.
 * `stale`: the frames since it that showed something else's content under it.
 * `agree`: what she asked for is there at the end. */
export function titleAnswer(
  samples: readonly Sample[],
  pressed: number,
  wanted: Wanted,
) {
  const before = samples.findLast(({ at }) => at <= pressed)
  const after = samples.filter(({ at }) => at > pressed)
  const answers = (now: Sample) => {
    if (wanted.kind === 'part') return now.tab === wanted.part
    if (wanted.kind === 'title') return now.title === wanted.title
    return now.card !== null
  }
  const isStale = (now: Sample) => {
    if (wanted.kind === 'part') return answers(now) && now.part !== wanted.part
    if (wanted.kind === 'card') return false
    return !answers(now) && now.title !== null && now.title !== before?.title
  }
  const inPlace = (now: Sample) => {
    if (!answers(now)) return false
    if (wanted.kind !== 'card' && now.busy) return false
    if (wanted.kind === 'part')
      return now.part === wanted.part && now.items >= wanted.items
    if (wanted.kind === 'title') return true
    // A window's zoom may round the place by a pixel.
    return Math.abs(now.card! - wanted.at) <= 1
  }
  /** The start of the stretch at the end where all of `holds` is true. */
  const since = (holds: (now: Sample) => boolean) =>
    after[after.findLastIndex((now) => !holds(now)) + 1]
  const time = (sample: Sample | undefined) =>
    sample ? sample.at - pressed : null
  const first = after.findIndex(answers)
  const last = after.at(-1)
  return {
    answered: time(after[first]),
    ready: time(since(inPlace)),
    art: time(since((now) => inPlace(now) && !now.blank && !now.wrong)),
    strayed: first >= 0 && after.slice(first).some((now) => !answers(now)),
    stale: after.filter(isStale).length,
    blank: Math.max(0, ...after.map(({ blank }) => blank)),
    wrong: Math.max(0, ...after.map(({ wrong }) => wrong)),
    agree: last !== undefined && inPlace(last),
  }
}
