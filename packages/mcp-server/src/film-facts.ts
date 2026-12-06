// What `recommend` and `billboard` carry of the Ficha técnica (#574): the
// ClassInd and the first names of the cast, so the chat can say them
// without a `film_details` call; the rest stays in that tool, to keep the
// context small.

import { filmDetails, type FilmDetails } from '@filmes/engine'
import { Effect } from 'effect'

const CAST_SHOWN = 3

export interface FilmFacts {
  readonly ageRating: FilmDetails['ageRating']
  readonly cast: ReadonlyArray<string>
}

/** The film's facts; none for a film a later rebuild took out of the
 * Catálogo, which a saved Session may still show. */
/** The facts of a Ficha técnica, or none without one. */
export const factsOfDetails = (ficha: FilmDetails | undefined): FilmFacts => ({
  ageRating: ficha?.ageRating ?? null,
  cast: (ficha?.cast ?? []).slice(0, CAST_SHOWN).map((member) => member.name),
})

const factsOf = (film: string) =>
  filmDetails({ films: [film] }).pipe(
    Effect.map(([ficha]) => factsOfDetails(ficha)),
    Effect.catchIf(
      (error) => 'code' in error && error.code === 'unknown_target',
      () => Effect.succeed<FilmFacts>({ ageRating: null, cast: [] }),
    ),
  )

/** Each film with its `ageRating` and top-3 `cast` names. */
export const withFilmFacts = <F extends { readonly id: string }>(
  films: ReadonlyArray<F>,
) =>
  Effect.forEach(films, (film) =>
    Effect.map(factsOf(film.id), (facts): F & FilmFacts => ({
      ...film,
      ...facts,
    })),
  )
