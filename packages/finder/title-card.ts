// The title card's view model (#2151, ADR 0017): what a poster of a
// title says on the web, the phone and the TV. The server builds it once
// (frontend/src/platform/title-cards.ts) and every host reads the same
// fields, so a field added here reaches the three together.

import { continues } from '@filmes/engine/continuing'
import { titleWord } from '@filmes/engine/title-word'
import { type AirDate, dayAndMonth, futureAirDate, shortDate } from './dates.ts'
import type { ShowState } from './show-state.ts'
import { predictedLabel, starsLabel } from './stars.ts'

/** Her Já vi on a title: her Nota, 1 to 10, or `seen` for a Já visto
 * without one. */
export type SeenMark = number | 'seen'

/** Her Nota prevista for a title, 1 to 10, and how sure it is, 0 to 1. */
export type CardPrediction = { value: number; confidence: number }

/** What a Lançamento's card says of its opening (#4086). */
export type CardRelease = {
  /** "25 dez", where the year goes. */
  date: string
  /** The cinema, the service or the season. */
  place: string
  originalTitle?: string
}

/** A future broadcast never grants a resume action. */
type Airing = {
  date: string
  season: number | null
  number: number
  airsAt: string | null
  simkl?: string
}

export function airingText({ date, season, number, airsAt }: Airing) {
  const code = season === null ? `Episódio ${number}` : `T${season}:E${number}`
  if (!airsAt) return { code, when: dayAndMonth(date) }
  const local = new Date(airsAt)
  const day = dayAndMonth(local.toLocaleDateString('sv-SE'))
  const time = local.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  })
  return { code, when: day + ' · ' + time, source: 'Exibição no Japão' }
}

/** One poster of a title, as she sees it. A fact the title lacks is left
 * out rather than sent empty, so the cards of a page stay light. */
export type TitleCard = {
  airing?: Airing
  id: string
  /** `show` for a series; a film has none. */
  kind?: 'show'
  /** Only on an anime (#3188), a film or a series. */
  anime?: boolean
  /** The main name whoever sees the card chose; the Portuguese title without
   * a choice. */
  title: string
  originalTitle?: string
  /** The second name whoever sees the card chose (#4187); absent when it is
   * the title. */
  secondTitle?: string
  year?: number
  runtimeMinutes?: number
  seasonCount?: number
  /** The season that opens now or soon, on a card that stands for it
   * (#4087): the card says it, and opens the show there. */
  newSeason?: number
  /** The TMDB poster; without one the card shows the title. */
  poster?: string
  /** The IMDb rating, 0 to 10. */
  imdbRating?: number
  /** Her Já vi; none for a title she has not seen, and never for a
   * visitor. */
  seen?: SeenMark
  /** Why Não vi cannot take her Já vi off (#3789): an import or a Sessão
   * gave it. */
  seenElsewhere?: string
  /** The list of hers it is on (#2841): `filmes` for her Lista do Finder,
   * the service's name for one only an import has; never for a visitor. */
  watchlist?: string
  /** A série she paused or left (#4190); a server from before #4230 says it
   * in Para ver alone. */
  state?: ShowState
  /** Her Nota prevista, where the page computed one. */
  predicted?: CardPrediction
  /** How much of it she played, strictly between 0 and 1. */
  progress?: number
  /** Only in the Lançamentos of the app. */
  release?: CardRelease
}

/** Her Já vi in words: "Já vi", or "Já vi · 4,5 de 5 estrelas" with her
 * Nota. */
export const seenStamp = (mark: SeenMark) =>
  mark === 'seen' ? 'Já vi' : 'Já vi · ' + starsLabel(mark)

/** Where the viewing profile stopped a title (#1973): the position and the
 * length of what she played, in ms, and whether she took it out of
 * Continuar assistindo. A series carries the episode to watch. */
export type CardProgress = {
  /** The episode stays on Home even when this Casa has no source for it. */
  unavailable?: boolean
  secondTitle?: string
  airing?: Airing
  position?: number
  lengthMs?: number
  dismissed?: boolean
  episode?:
    | (AirDate & { code: string; episode?: string; title?: string })
    | null
  seasonCount?: number | null
  /** The season its card stands for (`TitleCard`, #4087). */
  newSeason?: number
  runtimeMinutes?: number | null
  /** The card view model's facts (`TitleCard`, #2151). */
  predicted?: CardPrediction | null
  imdbRating?: number | null
  seen?: SeenMark | null
  seenElsewhere?: string
  watchlist?: string | null
  /** Pausado and Larguei are out of Continuar assistindo. */
  state?: ShowState | null
  /** How much of it she played, 0 to 1, where no position came. */
  progress?: number
  year?: number | null
  anime?: boolean
  /** The opening its card stands for (`TitleCard`, #4086). */
  release?: CardRelease
}

/** 104 is "1h44", 120 is "2h", 45 is "45min": as the Cartaz and the film
 * page write a runtime (the engine's `durationText`). */
export function runtimeText(minutes: number) {
  const rest = minutes % 60
  const hours = (minutes - rest) / 60
  if (!hours) return rest + 'min'
  return hours + 'h' + (rest ? String(rest).padStart(2, '0') : '')
}

/** The same calendar line on the poster and the personal and household marking lists. */
export function nextAirDate(episode?: AirDate | null) {
  if (!futureAirDate(episode)) return
  const { airDate, today } = episode
  const date = shortDate(airDate, Number(today.slice(0, 4)))
  return 'Em dia · Próximo em ' + date.replace(' ', '\u00a0')
}

/** What a title card says: the Nota prevista, 1 to 10 for `Stars` to draw
 * (#2964), and the IMDb rating (#2170), of which a poster's caption shows
 * the first there is (#2940), how much of it she saw (0 to 100) and whether it belongs in Continuar assistindo, between 3% and
 * 95% for a film (past 95% are the credits) and any episode to watch. */
export function cardInfo(film: CardProgress) {
  const duration = film.lengthMs || (film.runtimeMinutes ?? 0) * 60000
  const percent = film.airing
    ? 0
    : film.position === undefined || !duration
      ? (film.progress ?? 0) * 100
      : Math.min(100, (film.position * 100) / duration)
  const length = film.seasonCount
    ? film.seasonCount + (film.seasonCount === 1 ? ' temporada' : ' temporadas')
    : film.runtimeMinutes
      ? runtimeText(film.runtimeMinutes)
      : ''
  const prediction = film.predicted?.value
  const imdb = film.imdbRating != null && imdbText(film.imdbRating)
  const continuing = !film.airing && !film.state && continues(film, percent)
  const episodeLabel =
    (film.airing && airingText(film.airing).code) ??
    ((!film.position && nextAirDate(film.episode)) || film.episode?.code)
  return {
    percent,
    episodeLabel,
    continuing,
    length,
    prediction,
    imdb,
  }
}

/** "7,4": one decimal with a comma, as pt-BR writes it (#2101). */
export const decimalText = (value: number) => value.toFixed(1).replace('.', ',')

/** "Temporada 4", which a new season's card says where the year goes. */
export const newSeasonText = (film: Pick<CardProgress, 'newSeason'>) =>
  film.newSeason === undefined ? undefined : `Temporada ${film.newSeason}`

/** What a title card says to a screen reader: "Título (ano)", as the rest
 * of the app names a film, Anime for one (#3188), then her Já vi, the episode to watch and how
 * much of it she saw. */
export function cardLabel(film: CardProgress & { title: string }) {
  const { percent, length, imdb, episodeLabel } = cardInfo(film)
  const airing = film.airing && airingText(film.airing)
  return [
    film.year ? `${film.title} (${film.year})` : film.title,
    film.secondTitle,
    film.anime && titleWord(film),
    // A Lançamento says its season where it says the place, at the end.
    (!film.release && newSeasonText(film)) || length,
    film.predicted && predictedLabel(film.predicted),
    imdb,
    film.seen != null && seenStamp(film.seen),
    episodeLabel?.replace('\u00a0', ' '),
    airing?.when,
    airing?.source,
    percent > 0 && 'visto ' + Math.round(percent) + '%',
    film.release?.date,
    film.release?.place,
  ]
    .filter(Boolean)
    .join(', ')
}

export const imdbText = (rating: number) => 'IMDb ' + decimalText(rating)

/** Both names where the player or a sheet has one line for the title. */
export const titleLine = ({
  title,
  secondTitle,
}: Pick<TitleCard, 'title' | 'secondTitle'>) =>
  secondTitle ? title + ' · ' + secondTitle : title
