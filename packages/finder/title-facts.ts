// The line under a title and the hero's main button (#2101), on the web, the
// phone and the TV. Apart from home.ts so the web home's first chunk, which
// needs only the rows, doesn't carry them.

import { clockText } from './clock.ts'
import { cardInfo, decimalText, type CardProgress } from './home.ts'

/** The IMDb's Nota, "IMDb 7,4", on the web, the phone and the TV. */
export const imdbText = (rating: number) => 'IMDb ' + decimalText(rating)

/** 104 is "1h44", 120 is "2h", 45 is "45min": as the Cartaz and the film
 * page write a runtime (the engine's `durationText`). */
export function runtimeText(minutes: number) {
  const rest = minutes % 60
  const hours = (minutes - rest) / 60
  if (!hours) return rest + 'min'
  return hours + 'h' + (rest ? String(rest).padStart(2, '0') : '')
}

export type TitleFacts = {
  kind?: 'film' | 'show'
  year?: number | null
  seasons?: number
  runtimeMinutes?: number | null
  imdbRating?: number | null
}

/** The line under a title, in one order everywhere (#2101): "Série" for a
 * series, the year, the seasons, the runtime and the IMDb's Nota. */
export function titleFacts(film: TitleFacts) {
  const { seasons, runtimeMinutes, imdbRating } = film
  return [
    film.kind === 'show' && 'Série',
    film.year,
    seasons && seasons + (seasons > 1 ? ' temporadas' : ' temporada'),
    runtimeMinutes && runtimeText(runtimeMinutes),
    imdbRating && imdbText(imdbRating),
  ]
    .filter(Boolean)
    .join(' · ')
}

/** What the hero's main button says (#2101): where she stopped, as the
 * Continuar assistindo card goes on from there, else Assistir. `resume`
 * says the button starts playback instead of opening the page. */
export function heroAction(film: CardProgress & { kind?: string | null }) {
  const resume = cardInfo(film).continuing
  const at = film.position ? clockText(film.position) : ''
  const label = !resume
    ? 'Assistir'
    : film.episode
      ? ['Continuar', film.episode.code, at].filter(Boolean).join(' · ')
      : 'Continuar' + (at && ' de ' + at)
  // Assistir plays at once, as Netflix's Play does (#2103); a series she has
  // not started opens its page, where she picks the episode.
  return { label, resume, playsAtOnce: resume || film.kind !== 'show' }
}
