import {
  CONTINUE_TITLE,
  cardLabel,
  type CardProgress,
} from '@filmes/finder/home'
import type { ToWatchCard, ToWatchFields } from '@filmes/finder/to-watch'
import { siteFetch } from '@filmes/finder/web-profile'
import { titlePath } from './paths'

type Started = Pick<CardProgress, 'episode'> & {
  id: string
  kind?: 'film' | 'show'
}

/** The page of a title she started: a series' at the episode to watch. */
export const continueHref = (film: Started) =>
  titlePath(film.id, film.kind ?? 'film') +
  (film.kind === 'show' && film.episode?.episode
    ? '#' + film.episode.episode
    : '')

/** Where pressing it resumes. */
export const resumeHref = (film: Started) =>
  continueHref(film) + (film.kind === 'show' ? '' : '#continuar')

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

// Remover de Continuar assistindo from her own browser (#2030): the same removal the APK makes (`/api/tv/remover`,
// `dismissPlayback`), so the TV's row drops the title too, until a new position report brings it back.

/** Takes `film` out of her Continuar assistindo in Casa `household`; true
 * once the server did. It outlives the page that asked (`keepalive`). */
export async function removeFromContinue({
  household,
  film,
}: {
  household?: string
  film: string
}) {
  if (!household) return false
  const response = await siteFetch('/api/tv/remover', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ household, film }),
    keepalive: true,
  }).catch(() => null)
  return Boolean(response?.ok)
}
