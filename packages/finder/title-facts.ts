// The line under a title and the hero's main button (#2101), on the web, the
// phone and the TV. Apart from home.ts so the web home's first chunk, which
// needs only the rows, doesn't carry them.

import { titleWord } from '@filmes/engine/title-word'
import { clockText } from './clock.ts'
import {
  cardInfo,
  nextPremiere,
  runtimeText,
  imdbText,
  type CardProgress,
} from './title-card.ts'
export { runtimeText, imdbText } from './title-card.ts'

export type TitleFacts = {
  kind?: 'film' | 'show'
  anime?: boolean
  year?: number | null
  seasons?: number
  runtimeMinutes?: number | null
  imdbRating?: number | null
}

/** The line under a title, in one order everywhere (#2101): "Série" for a
 * series, "Anime" for an anime of either kind (#3188), the year, the seasons, the runtime and the IMDb's Nota. */
export function titleFacts(film: TitleFacts) {
  const { seasons, runtimeMinutes, imdbRating } = film
  return [
    (film.anime || film.kind === 'show') && titleWord(film),
    film.year,
    seasons && seasons + (seasons > 1 ? ' temporadas' : ' temporada'),
    runtimeMinutes && runtimeText(runtimeMinutes),
    imdbRating && imdbText(imdbRating),
  ]
    .filter(Boolean)
    .join(' · ')
}

/** "faltam 1h04": how much of what she stopped is left, by the length she
 * played; '' for what she has not started or whose length nobody knows. */
export function timeLeft({ position, lengthMs }: CardProgress) {
  if (!position || !lengthMs || position >= lengthMs) return ''
  const minutes = Math.ceil((lengthMs - position) / 60_000)
  return (minutes === 1 ? 'falta ' : 'faltam ') + runtimeText(minutes)
}

/** The line under a title she resumes, on the TV (#3962): her Episódio and the
 * time left, in place of a series' facts and before a film's. */
export function resumeFacts(film: TitleFacts & CardProgress) {
  const { episode } = film
  const premiere = !film.position && nextPremiere(episode)
  if (premiere) return premiere
  return (
    episode
      ? [
          [episode.code, episode.title].filter(Boolean).join(' '),
          timeLeft(film),
        ]
      : [timeLeft(film), titleFacts(film)]
  )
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

/** The hero's button that keeps the title for later (#2943), pressed while
 * it is on a list of hers. */
export const HERO_LIST = 'Minha lista'
