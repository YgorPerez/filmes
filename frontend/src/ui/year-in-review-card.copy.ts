// The words of the Retrospectiva's share image and of its buttons (#628).

import type { PublicYearInReview } from '@filmes/engine'
import { ratingText } from './ds/nota'
import { yearInReviewTitle } from './year-in-review-title'

const count = (n: number) => n.toLocaleString('pt-BR')

const films = (n: number) => (n === 1 ? '1 filme' : `${count(n)} filmes`)

const hours = (n: number) => (n === 1 ? '1 hora' : `${count(n)} horas`)

export const YEAR_IN_REVIEW_CARD = {
  heading: 'RETROSPECTIVA',
  label: (review: PublicYearInReview) =>
    `Retrospectiva de ${review.year} de ${review.name}: ${films(review.totals.films)} e ${hours(Math.round(review.totals.minutes / 60))}.`,
  films: (n: number) => (n === 1 ? 'filme' : 'filmes'),
  hours: (n: number) => (n === 1 ? 'hora' : 'horas'),
  viewings: (n: number) => (n === 1 ? 'vez' : 'vezes'),
  summary: (filmCount: number, hourCount: number) =>
    `${films(filmCount)} · ${hours(hourCount)}`,
  top: 'As maiores Notas',
  firstAndLast: 'O primeiro e o último',
  rating: ratingText,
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
