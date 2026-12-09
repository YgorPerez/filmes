import type { ClassIndRating, FilmDetails } from '@filmes/engine'
import { ageRatingLabel } from './film-details.copy'

// The ClassInd badge (#561): L, 10, 12, 14, 16 or 18 on the square of the
// official colour, the same in both themes (The Same Objects Rule). The
// colour never speaks alone: the age is written on it, and the screen
// reader hears it in words. The figure is 19px bold, large text, so each
// ink keeps 3:1 or more on its official colour; the 18's black gets the
// case's edge, which only shows in dark.

const FACES: Readonly<Record<ClassIndRating, string>> = {
  L: 'bg-classind-l text-on-sticker',
  '10': 'bg-classind-10 text-on-classind',
  '12': 'bg-classind-12 text-on-sticker',
  '14': 'bg-classind-14 text-on-sticker',
  '16': 'bg-classind-16 text-on-classind',
  '18': 'bg-classind-18 text-on-classind border border-case-edge',
}

export function AgeRating({ rating }: { rating: ClassIndRating }) {
  return (
    <span
      role="img"
      aria-label={ageRatingLabel(rating)}
      className={`inline-flex size-7 shrink-0 items-center justify-center rounded-cover font-display text-title leading-none tabular-nums ${FACES[rating]}`}
    >
      <span aria-hidden="true">{rating}</span>
    </span>
  )
}

type Rated = Pick<FilmDetails, 'ageRating' | 'convertedRating'>

/** The badge a Ficha shows: ClassInd's, else another country's converted
 * (#1222); null with neither. */
export const fichaRating = (details: Rated): ClassIndRating | null =>
  details.ageRating ?? details.convertedRating?.rating ?? null

/** The Ficha's Classificação: the badge and, for one converted from
 * another country, where it came from ("convertida do FSK 6
 * (Alemanha)"), as the Cartaz says it in a Session with a child. */
export function FichaAgeRating({ details }: { details: Rated }) {
  const rating = fichaRating(details)
  if (rating === null) return null
  const converted = details.ageRating === null ? details.convertedRating : null
  return (
    <span className="inline-flex flex-wrap items-center gap-xs">
      <AgeRating rating={rating} />
      {converted && (
        <span className="text-caption text-fg-2">{converted.from}</span>
      )}
    </span>
  )
}
