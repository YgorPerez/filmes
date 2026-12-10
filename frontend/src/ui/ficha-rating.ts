import type { ClassIndRating, FilmDetails } from '@filmes/engine'

type Rated = Pick<FilmDetails, 'ageRating' | 'convertedRating'>

/** The badge a Ficha shows: ClassInd's, else another country's converted
 * (#1222); null with neither. */
export const fichaRating = (details: Rated): ClassIndRating | null =>
  details.ageRating ?? details.convertedRating?.rating ?? null
