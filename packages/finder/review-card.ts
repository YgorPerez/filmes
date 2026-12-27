import { shortDate } from './dates.ts'
import { excerpt } from './excerpt.ts'
import { FEED_ITEM } from './feed-words.ts'
import {
  directionOf,
  textInSight,
  type OutsideReviewView,
} from './outside-reviews.ts'
import type { SocialCounts } from './social-views.ts'
import { starsLabel } from './stars.ts'
import { TITLE_PAGE, type TitleWriteupView } from './title-page.ts'

// The card of a review on a title's page (#4536, spec #4515), the same for the ones from Trakt and for the Finder's
// Resenhas, on the site, the phone and the TV. The text of one that is a spoiler is not in what the card gets, so no
// screen can draw it or say it: it opens with the card.

export type ReviewCardView = {
  readonly author: string
  /** The author's Avatar, which only she sees (#1951). */
  readonly avatar?: string
  /** From 1 to 10. */
  readonly rating: number | null
  /** The day it was written, or when she watched the title. */
  readonly day: string
  /** Its start; null when it is a spoiler. */
  readonly text: string | null
  /** What the text is written in, when the site it is from says. */
  readonly language?: string
  readonly dir: 'ltr' | 'rtl'
  /** Why only its author and the admins see it. */
  readonly notice?: string
}

/** The start of `text` as one paragraph: a card has few lines. */
const startOf = (text: string) => excerpt(text.replace(/\s+/g, ' ').trim())

export function outsideCard(review: OutsideReviewView): ReviewCardView {
  const { author, rating, day, language, spoiler, start, blocks } = review
  const text = textInSight(blocks)
  return {
    author,
    rating,
    day: shortDate(day),
    text: spoiler ? null : startOf(start ?? text),
    language,
    dir: directionOf(text),
  }
}

export function writeupCard(item: TitleWriteupView): ReviewCardView {
  const { person, rating, text, spoiler, hidden } = item
  return {
    author: person.name,
    ...(person.avatar && { avatar: person.avatar }),
    rating,
    day: TITLE_PAGE.writeups.when(item),
    text: spoiler ? null : startOf(text),
    dir: directionOf(text),
    ...(hidden && {
      notice: FEED_ITEM.hidden(shortDate(hidden.on), hidden.reason),
    }),
  }
}

/** All the card shows, in words. */
export const reviewCardLabel = ({
  author,
  rating,
  text,
  day,
  notice,
}: ReviewCardView) =>
  [
    TITLE_PAGE.writeups.by(author),
    notice,
    rating !== null && starsLabel(rating),
    text ?? TITLE_PAGE.spoiler,
    day,
  ]
    .filter(Boolean)
    .join(', ')

/** `counts` with the heart she gave or took here (`given`), until the page
 * read again brings it. */
export function withHeart(
  counts: SocialCounts,
  given: boolean | undefined,
): SocialCounts {
  const { hearted, hearts } = counts
  if (hearted === undefined || given === undefined) return counts
  return {
    ...counts,
    hearted: given,
    hearts: hearts + Number(given) - Number(hearted),
  }
}
