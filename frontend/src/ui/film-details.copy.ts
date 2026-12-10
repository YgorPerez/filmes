import type { ClassIndRating } from '@filmes/engine'

/** The Ficha técnica's words (#561). A pair is the label for one and for
 * more than one. */
export const FILM_DETAILS = {
  heading: 'Ficha técnica',
  runtime: 'Duração',
  countries: ['País', 'Países'],
  languages: ['Idioma original', 'Idiomas originais'],
  studios: ['Estúdio', 'Estúdios'],
  /** Wikidata's "distributed by" (P750), streaming services too (#1087). */
  distributors: ['Distribuição', 'Distribuição'],
  crew: {
    director: 'Direção',
    writer: 'Roteiro',
    cinematography: 'Fotografia',
    producer: 'Produção',
    music: 'Música',
  },
  cast: 'Elenco',
  tags: 'Tags',
  ageRating: 'Classificação',
} as const

/** What a screen reader says of the ClassInd badge. */
export const ageRatingLabel = (rating: ClassIndRating) =>
  rating === 'L' ? 'Livre' : `Classificação indicativa: ${rating} anos`

/** Another country's rating beside the facts (#1369): the age and the
 * country in words, "12 (Alemanha)", never ClassInd's coloured seal. */
export const foreignRating = (rating: ClassIndRating, country: string | null) =>
  `${rating === 'L' ? 'Livre' : rating} (${country ?? 'outro país'})`

/** What a screen reader says before it. */
export const foreignRatingPrefix = 'Classificação de outro país: '
