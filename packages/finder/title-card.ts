// The title card's view model (#2151, ADR 0017): what a poster of a
// title says on the web, the phone and the TV. The server builds it once
// (frontend/src/platform/title-cards.ts) and every host reads the same
// fields, so a field added here reaches the three together.

/** Her Já vi on a title: her Nota, 1 to 10, or `seen` for a Já visto
 * without one. */
export type SeenMark = number | 'seen'

/** Her Nota prevista for a title, 1 to 10, and how sure it is, 0 to 1. */
export type CardPrediction = { value: number; confidence: number }

/** One poster of a title, as she sees it. A fact the title lacks is left
 * out rather than sent empty, so the cards of a page stay light. */
export type TitleCard = {
  id: string
  /** `show` for a series; a film has none. */
  kind?: 'show'
  /** The Portuguese title when there is one, else the Catálogo's. */
  title: string
  originalTitle?: string
  year?: number
  runtimeMinutes?: number
  seasonCount?: number
  /** The TMDB poster; without one the card shows the title. */
  poster?: string
  /** The IMDb rating, 0 to 10. */
  imdbRating?: number
  /** Her Já vi; none for a title she has not seen, and never for a
   * visitor. */
  seen?: SeenMark
  /** The list of hers it is on (#2841): `filmes` for her Lista do Finder,
   * the service's name for one only an import has; never for a visitor. */
  watchlist?: string
  /** Her Nota prevista, where the page computed one. */
  predicted?: CardPrediction
  /** How much of it she played, strictly between 0 and 1. */
  progress?: number
}

/** The Já vi stamp of a card: "Já vi", or "Já vi · 8,5 de 10" with her
 * Nota. */
export const seenStamp = (mark: SeenMark) =>
  mark === 'seen' ? 'Já vi' : 'Já vi · ' + seenRating(mark) + ' de 10'

/** Where the viewing profile stopped a title (#1973): the position and the
 * length of what she played, in ms, and whether she took it out of
 * Continuar assistindo. A series carries the episode to watch. */
export type CardProgress = {
  position?: number
  lengthMs?: number
  dismissed?: boolean
  episode?: { code: string; episode?: string } | null
  seasonCount?: number | null
  runtimeMinutes?: number | null
  /** The card view model's facts (`TitleCard`, #2151). */
  predicted?: CardPrediction | null
  imdbRating?: number | null
  seen?: SeenMark | null
  watchlist?: string | null
  /** How much of it she played, 0 to 1, where no position came. */
  progress?: number
  year?: number | null
}

/** 104 is "1h44", 120 is "2h", 45 is "45min": as the Cartaz and the film
 * page write a runtime (the engine's `durationText`). */
export function runtimeText(minutes: number) {
  const rest = minutes % 60
  const hours = (minutes - rest) / 60
  if (!hours) return rest + 'min'
  return hours + 'h' + (rest ? String(rest).padStart(2, '0') : '')
}

/** What a title card says: the year, the previsto and the IMDb rating
 * (#2170), how much of it she saw (0 to 100) and whether it belongs in Continuar assistindo, between 3%
 * and 95% for a film (past 95% are the credits) and any episode to watch. */
export function cardInfo(film: CardProgress, fontScale = 1) {
  const duration = film.lengthMs || (film.runtimeMinutes ?? 0) * 60000
  const percent =
    film.position === undefined || !duration
      ? (film.progress ?? 0) * 100
      : Math.min(100, (film.position * 100) / duration)
  const length = film.seasonCount
    ? film.seasonCount + (film.seasonCount === 1 ? ' temporada' : ' temporadas')
    : film.runtimeMinutes
      ? runtimeText(film.runtimeMinutes)
      : ''
  const when = [film.year, length].filter(Boolean).join(' · ')
  const prediction =
    film.predicted && 'previsto ' + decimalText(film.predicted.value)
  const confidence =
    film.predicted && Math.round(film.predicted.confidence * 100) + '%'
  const imdb = film.imdbRating != null && imdbText(film.imdbRating)
  const detail = [
    fontScale < 1.2 && when,
    prediction,
    fontScale < 1.4 && confidence,
    (!prediction || fontScale < 1.75) && imdb,
  ]
    .filter(Boolean)
    .join(' · ')
  const continuing =
    !film.dismissed && (!!film.episode || (percent >= 3 && percent <= 95))
  return {
    detail,
    percent,
    continuing,
    length,
    when,
    prediction,
    confidence,
    imdb,
  }
}

/** "7,4": one decimal with a comma, as pt-BR writes it (#2101). */
export const decimalText = (value: number) => value.toFixed(1).replace('.', ',')

/** What a title card says to a screen reader: "Título (ano)", as the rest
 * of the app names a film, then her Já vi, the episode to watch and how
 * much of it she saw. */
export function cardLabel(film: CardProgress & { title: string }) {
  const { percent, length, prediction, confidence, imdb } = cardInfo(film)
  return [
    film.year ? `${film.title} (${film.year})` : film.title,
    length,
    prediction,
    confidence && 'confiança ' + confidence,
    imdb,
    film.seen != null && seenStamp(film.seen),
    film.episode?.code,
    percent > 0 && 'visto ' + Math.round(percent) + '%',
  ]
    .filter(Boolean)
    .join(', ')
}

export const imdbText = (rating: number) => 'IMDb ' + decimalText(rating)
export const seenRating = (mark: SeenMark) =>
  mark === 'seen' ? '' : String(mark).replace('.', ',')
