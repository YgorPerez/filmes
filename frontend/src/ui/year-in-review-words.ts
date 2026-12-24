import type { StatsShows, PublicYearInReview, StatsFilm } from '@filmes/engine'
import { yearInReviewTitle } from './page-pending'

// What the Estatísticas count (#629, map #586): whether a period has a Série de TV. The years its tabs offer come
// from the engine (`tabs`, #1085), whatever the page counts.

/** Whether she has anything to show: a show or an episode in the period. */
export const hasShows = (shows: StatsShows) =>
  shows.shows > 0 || shows.episodes > 0

const yearInReviewCardFilmsCount = (n: number) => n.toLocaleString('pt-BR')

const yearInReviewCardFilmsFilms = (n: number) =>
  n === 1 ? '1 filme' : `${yearInReviewCardFilmsCount(n)} filmes`

const hours = (n: number) =>
  n === 1 ? '1 hora' : `${yearInReviewCardFilmsCount(n)} horas`

export const YEAR_IN_REVIEW_CARD = {
  heading: 'RETROSPECTIVA',
  label: (review: PublicYearInReview) =>
    `Retrospectiva de ${review.year} de ${review.name}: ${yearInReviewCardFilmsFilms(review.totals.films)} e ${hours(Math.round(review.totals.minutes / 60))}.`,
  films: (n: number) => (n === 1 ? 'filme' : 'filmes'),
  hours: (n: number) => (n === 1 ? 'hora' : 'horas'),
  viewings: (n: number) => (n === 1 ? 'vez' : 'vezes'),
  summary: (filmCount: number, hourCount: number) =>
    `${yearInReviewCardFilmsFilms(filmCount)} · ${hours(hourCount)}`,
  top: 'As maiores Notas',
  firstAndLast: 'O primeiro e o último',
  /** TMDB's name where its posters are (the credits' rule). */
  posters: 'Pôsteres: TMDB',
  share: {
    share: 'Compartilhar',
    download: 'Baixar imagem',
    /** The file the phone saves or shares. */
    fileName: (handle: string, year: number) =>
      `retrospectiva-${year}-${handle}.png`,
    title: yearInReviewTitle,
    failed:
      'Não deu para compartilhar a imagem. Tente de novo ou baixe a imagem.',
  },
}

export const YEAR_IN_REVIEW = {
  title: (own: boolean, name: string, year: number) =>
    own
      ? `Sua Retrospectiva de ${year}`
      : `Retrospectiva de ${year} de ${name}`,
  lead: (own: boolean, name: string, year: number) =>
    own
      ? `O seu ${year} no cinema, contado pelos filmes que você viu com data.`
      : `O ${year} de ${name} no cinema, contado pelos filmes que viu com data.`,
  back: 'Estatísticas',
  unavailable:
    'Não deu para ler a Retrospectiva agora. Tente de novo daqui a pouco.',
  empty: (own: boolean, name: string, year: number) =>
    own
      ? `Nenhum filme com data de quando você viu em ${year}. O diário do Letterboxd, o histórico do Trakt e as Sessões contadas dão essa data.`
      : `Nenhum filme com data de quando ${name} viu em ${year}. O diário do Letterboxd, o histórico do Trakt e as Sessões contadas dão essa data.`,
  /** A year not offered yet (#927): the current one before December 1st,
   * or one to come. */
  soon: (own: boolean, name: string, year: number) => ({
    title: `Ainda pouco em ${year}`,
    body: own
      ? `A sua Retrospectiva de ${year} abre em 1º de dezembro de ${year}, com o ano quase inteiro para contar.`
      : `A Retrospectiva de ${year} de ${name} abre em 1º de dezembro de ${year}, com o ano quase inteiro para contar.`,
    link: `Ver as Estatísticas de ${year}`,
  }),
  /** Her Séries de TV of the year (#629). */
  shows: {
    empty: (own: boolean, name: string, year: number) =>
      own
        ? `Nenhum episódio com data de quando você viu em ${year}.`
        : `Nenhum episódio com data de quando ${name} viu em ${year}.`,
  },
  /** The link from a year's tab of the Estatísticas (#621). */
  link: {
    year: (year: number) => `Retrospectiva de ${year}`,
  },
}

// The films on the Retrospectiva's share image (#628, map #586).

export type CardFormat = 'story' | 'og'

/** The films the card shows: her highest Notas, else the first and the
 * last of the year. */
export const cardFilms = (
  review: PublicYearInReview,
  format: CardFormat,
): ReadonlyArray<StatsFilm> => {
  const films =
    review.top.length > 0
      ? review.top
      : [review.first, review.last].filter(
          (film, i, all): film is NonNullable<typeof film> =>
            film !== null &&
            all.findIndex((other) => other?.filmId === film.filmId) === i,
        )
  return films.slice(0, format === 'story' ? 5 : 3)
}
