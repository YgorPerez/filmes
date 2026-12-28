// What a command on the tabs or on a menu did (#4431, spec #4418), from what
// the page had drawn at each frame. `e2e/page-transitions.e2e.ts` gives the
// samples; `docs/research/2026-12-27-web-menu-transitions.md` says how to run
// it.

/** What the page showed when a frame began: what the one before it drew. */
export interface Sample {
  readonly at: number
  /** The tab with the look of the current one, and the one a screen reader
   * hears as current. */
  readonly tab: string | null
  readonly current: string | null
  /** The heading of the page, and whether it is still a skeleton. */
  readonly page: string | null
  readonly busy: boolean
  /** Whether a tap in the middle of the window reaches that page. */
  readonly hit: boolean
  /** How far down the page is. */
  readonly y: number
  /** How many choices the open menu holds; null with none open. */
  readonly menu: number | null
  /** Where the open menu stands and how solid it is: it moves in and out. */
  readonly look: string
}

export type Wanted =
  /** The page of `tab`, `y` down when it is one she comes back to. */
  | { kind: 'page'; tab: string; page: string; y?: number }
  | { kind: 'menu' }
  | { kind: 'closed' }

/** The marks, the page and what a tap reaches are all of what is `wanted`. */
const isPage = (now: Sample, wanted: Extract<Wanted, { kind: 'page' }>) =>
  now.current === wanted.tab &&
  now.page === wanted.page &&
  !now.busy &&
  now.hit &&
  Math.abs(now.y - (wanted.y ?? now.y)) <= 1

/** When the page acknowledged the command given at `pressed`, and when what
 * it asked for was there to stay; null for what never came. `strayed`: the
 * acknowledgement was taken back meanwhile. `agree`: at the end the marks,
 * the page and what a tap reaches are all of what was asked for. */
export function transitionAnswer(
  samples: readonly Sample[],
  pressed: number,
  wanted: Wanted,
) {
  const before = samples.findLast(({ at }) => at <= pressed)
  const after = samples.filter(({ at }) => at > pressed)
  const last = after.at(-1)
  const answers = (now: Sample) => {
    if (wanted.kind === 'page') return now.tab === wanted.tab
    if (wanted.kind === 'menu') return now.menu !== null
    // It starts to leave: that is what she sees of her press.
    return now.menu === null || now.look !== before?.look
  }
  const inPlace = (now: Sample) => {
    if (!answers(now)) return false
    if (wanted.kind === 'closed') return now.menu === null
    if (wanted.kind === 'menu') return now.menu! > 0 && now.look === last!.look
    return isPage(now, wanted)
  }
  const first = after.findIndex(answers)
  const ready = after[after.findLastIndex((now) => !inPlace(now)) + 1]
  return {
    answered: first < 0 ? null : after[first]!.at - pressed,
    ready: ready ? ready.at - pressed : null,
    strayed: first >= 0 && after.slice(first).some((now) => !answers(now)),
    agree: last !== undefined && inPlace(last),
  }
}
