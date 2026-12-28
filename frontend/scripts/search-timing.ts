// What a command on Explorar's title search did (#4434, spec #4418), from
// what the page had drawn at each frame. `e2e/search-results.e2e.ts` gives the
// samples; `docs/research/2026-12-27-web-search.md` says how to run it.

/** What the page showed when a frame began: what the one before it drew. */
export interface SearchSample {
  readonly at: number
  /** The text in the box, and whether the box has the focus. */
  readonly text: string
  readonly focused: boolean
  /** The skeletons of a list on its way. */
  readonly pending: boolean
  /** The words of a list with nothing in it. */
  readonly empty: boolean
  /** The titles in sight, in order. */
  readonly cards: readonly string[]
  /** The name on the open sheet, '' until it has one; null with none open. */
  readonly sheet: string | null
  /** How much of the sheet is on the screen, in px. */
  readonly shown: number
  /** The cards in sight with no picture yet, or another's. */
  readonly blank: readonly string[]
  readonly wrong: readonly string[]
}

export type SearchWanted =
  | { kind: 'focus' }
  /** The box shows the first of `texts`, or what later keys made of it. */
  | { kind: 'text'; texts: readonly string[] }
  /** The list is of `text`: `cards` in sight, or the words of an empty one. */
  | { kind: 'list'; text: string; cards: readonly string[] }
  | { kind: 'sheet'; name: string }
  /** The sheet leaves, and the list of `text` is under it. */
  | { kind: 'closed'; text: string; cards: readonly string[] }

/** Less than this is no movement to see. */
const SEEN_PX = 2

const isListOf = (
  now: SearchSample,
  { text, cards }: { text: string; cards: readonly string[] },
) =>
  now.text === text &&
  !now.pending &&
  now.empty === (cards.length === 0) &&
  now.cards.join() === cards.join()

/** The start of the stretch at the end where all of `holds` is true. */
const since = (
  samples: readonly SearchSample[],
  holds: (now: SearchSample) => boolean,
) => samples[samples.findLastIndex((now) => !holds(now)) + 1]

/** What says that the command was taken, that it was answered, and that its
 * outcome is in place. */
function signs(
  wanted: SearchWanted,
  before: SearchSample,
): Record<
  'acknowledged' | 'answered' | 'landed',
  (now: SearchSample) => boolean
> {
  const same = (holds: (now: SearchSample) => boolean) => ({
    acknowledged: holds,
    answered: holds,
    landed: holds,
  })
  switch (wanted.kind) {
    case 'focus':
      return same((now) => now.focused)
    case 'text':
      return same((now) => wanted.texts.includes(now.text))
    case 'list':
      return {
        ...same((now) => isListOf(now, wanted)),
        acknowledged: (now) =>
          now.text === wanted.text && (now.pending || isListOf(now, wanted)),
      }
    case 'sheet':
      return {
        ...same((now) => now.shown >= SEEN_PX && now.sheet === wanted.name),
        acknowledged: (now) => now.shown >= SEEN_PX,
      }
    case 'closed':
      return {
        ...same((now) => before.shown - now.shown >= SEEN_PX),
        landed: (now) => now.sheet === null && isListOf(now, wanted),
      }
  }
}

/** When the page took the command given at `pressed`, when it answered, when
 * the outcome was in place to stay, and when every picture there was ready;
 * null for what never came. `blank` and `wrong` count the cards that showed
 * so. */
export function searchAnswer(
  samples: readonly SearchSample[],
  pressed: number,
  wanted: SearchWanted,
) {
  const before = samples.findLast(({ at }) => at <= pressed) ?? samples[0]!
  const after = samples.filter(({ at }) => at > pressed)
  const { acknowledged, answered, landed } = signs(wanted, before)
  const time = (sample: SearchSample | undefined) =>
    sample ? sample.at - pressed : null
  const count = (key: 'blank' | 'wrong') =>
    new Set(after.flatMap((now) => now[key])).size
  return {
    acknowledged: time(after.find(acknowledged)),
    answered: time(after.find(answered)),
    landed: time(since(after, landed)),
    ready: time(
      since(
        after,
        (now) => landed(now) && !now.blank.length && !now.wrong.length,
      ),
    ),
    blank: count('blank'),
    wrong: count('wrong'),
  }
}
