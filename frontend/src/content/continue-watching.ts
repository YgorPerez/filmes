import { reportFailure } from '@filmes/finder/failure-report'
import type { CardProgress } from '@filmes/finder/home'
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
  const response = await siteFetch('/api/tv/remover', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ household, film }),
    keepalive: true,
  }).catch(() => null)
  if (response?.ok) return true
  reportFailure({
    operation: 'action',
    code: response ? `refused_${response.status}` : 'network_error',
  })
  return false
}
