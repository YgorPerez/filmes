// The reviews from outside on a title's page (#3833), as the site and the app both read them. What is closed is not
// in what `reading` gives, so no screen can draw it or say it.

/** A stretch of a review's text with one look (the engine's `ReviewRun`). */
export type ReviewRunView = {
  readonly text: string
  readonly strong?: true
  readonly em?: true
  readonly href?: string
  /** The spoiler of the text it is in, counted from 1. */
  readonly spoiler?: number
}

export type ReviewBlockView = {
  readonly kind: 'text' | 'heading' | 'quote' | 'item'
  readonly runs: readonly ReviewRunView[]
}

export type OutsideReviewView = {
  readonly id: number
  readonly author: string
  /** Its page on Trakt. */
  readonly url: string
  /** What it is written in, for `lang`. */
  readonly language: string
  readonly day: string
  /** From 1 to 10. */
  readonly rating: number | null
  /** All of it is a spoiler. */
  readonly spoiler: boolean
  readonly blocks: readonly ReviewBlockView[]
  /** Its first lines, when it is longer than they are. */
  readonly start: string | null
}

/** Where a closed spoiler of the text was. */
const CLOSED = '[spoiler]'

/** `blocks` with each spoiler of the text as one `CLOSED`. */
export function withoutSpoilers(
  blocks: readonly ReviewBlockView[],
): ReviewBlockView[] {
  let last: number | undefined
  return blocks.flatMap(({ kind, runs }) => {
    const kept = runs.flatMap((run): ReviewRunView[] => {
      if (run.spoiler === undefined) return [run]
      if (run.spoiler === last) return []
      last = run.spoiler
      return [{ text: CLOSED }]
    })
    return kept.length ? [{ kind, runs: kept }] : []
  })
}

/** The text of `blocks` with its spoilers closed: what its start is cut from. */
export const textInSight = (blocks: readonly ReviewBlockView[]) =>
  withoutSpoilers(blocks)
    .map(({ runs }) => runs.map((run) => run.text).join(''))
    .join('\n\n')

/** A run or a block with where it starts in the text in sight, counted in
 * characters: no two start at the same one. */
export type Placed<T> = T & { readonly at: number }
export type PlacedBlock = Placed<{
  readonly kind: ReviewBlockView['kind']
  readonly runs: readonly Placed<ReviewRunView>[]
}>

function placed(blocks: readonly ReviewBlockView[]): PlacedBlock[] {
  let end = 0
  return blocks.map(({ kind, runs }) => ({
    kind,
    at: end,
    runs: runs.map((run) => {
      const at = end
      end += run.text.length
      return { ...run, at }
    }),
  }))
}

const LEFT_TO_RIGHT = /[a-z\u00c0-\u058f\u0900-\u1fff\u2c00-\ufb1c]/gi
const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/g

/** Which side the text is read from, by most of its letters: a review in
 * Arabic may start with the film's name in English, and Trakt may not say
 * its language. */
function directionOf(blocks: readonly ReviewBlockView[]): 'ltr' | 'rtl' {
  const text = blocks
    .flatMap(({ runs }) => runs.map((run) => run.text))
    .join('')
  const count = (letters: RegExp) => text.match(letters)?.length ?? 0
  return count(RIGHT_TO_LEFT) > count(LEFT_TO_RIGHT) ? 'rtl' : 'ltr'
}

/** What a press on a review's button opens. */
export type ReviewStep = 'spoiler' | 'more' | 'inline'

/** What she reads of a review after `taken` presses, and what the next one
 * opens: all of it when it is a spoiler, then the rest of the text, then the
 * spoilers in it. */
export function reading(review: OutsideReviewView, taken: number) {
  const { blocks, start } = review
  const steps: ReviewStep[] = []
  if (review.spoiler) steps.push('spoiler')
  if (start !== null) steps.push('more')
  if (blocks.some(({ runs }) => runs.some((run) => run.spoiler)))
    steps.push('inline')
  const next = steps[taken]
  const shown: readonly ReviewBlockView[] =
    next === 'spoiler'
      ? []
      : next === 'more'
        ? [{ kind: 'text', runs: [{ text: start ?? '' }] }]
        : next === 'inline'
          ? withoutSpoilers(blocks)
          : blocks
  return { next, dir: directionOf(blocks), blocks: placed(shown) }
}
