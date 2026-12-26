import { CONTINUE_TITLE, cardLabel } from '@filmes/finder/home'
import type { ToWatchCard, ToWatchFields } from '@filmes/finder/to-watch'
import { resumeHref } from './continue-watching'
import { titlePath } from './paths'

/** Para ver's address (#3683), with its filters and its order. */
export function toWatchHref(fields: ToWatchFields = {}) {
  const query = new URLSearchParams(fields).toString()
  return '/para-ver' + (query && '?' + query)
}

/** The link of a card of Para ver: a started title resumes, another opens
 * its page. */
export const toWatchLink = (film: ToWatchCard) =>
  film.started
    ? {
        href: resumeHref(film),
        'aria-label': `${cardLabel(film)}, ${CONTINUE_TITLE.toLowerCase()}`,
      }
    : {
        href: titlePath(film.id, film.kind ?? 'film'),
        'aria-label': cardLabel(film),
      }
