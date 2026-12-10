import type { ClassIndRating, FilmDetails } from '@filmes/engine'
import { Chip } from './kit/chip'
import { ratingCountry } from './ficha-rating'
import {
  ageRatingLabel,
  foreignRating,
  foreignRatingPrefix,
} from './film-details.copy'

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

/** A film's rating, beside its facts (the header, a card's chips) and in
 * the Ficha: the seal only for a Brazilian rating (ClassInd, or TMDB's
 * for Brazil), since the seal says ClassInd; another country's converted
 * one is plain words with its country, "12 (Alemanha)" (#1369, #1422). */
export function FactsAgeRating({ details }: { details: Rated }) {
  if (details.ageRating !== null)
    return <AgeRating rating={details.ageRating} />
  const converted = details.convertedRating
  if (!converted) return null
  return (
    <span className="whitespace-nowrap">
      <span className="sr-only">{foreignRatingPrefix}</span>
      {foreignRating(converted.rating, ratingCountry(converted.from))}
    </span>
  )
}

/** The rating among a film's chips (the Link da Sessão's rows): the seal
 * for a Brazilian rating, another country's in words on a chip of the
 * same size as its neighbours (#1413), where the bare text stood taller
 * than the chips beside it. */
export function ChipAgeRating({ details }: { details: Rated }) {
  if (details.ageRating !== null)
    return <AgeRating rating={details.ageRating} />
  const converted = details.convertedRating
  if (!converted) return null
  return (
    <span className="inline-flex">
      <span className="sr-only">{foreignRatingPrefix}</span>
      <Chip>
        {foreignRating(converted.rating, ratingCountry(converted.from))}
      </Chip>
    </span>
  )
}
