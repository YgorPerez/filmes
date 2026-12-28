import type { FilmPage } from '@filmes/engine'
import { evidenceInStars } from '@filmes/engine/star-wording'

// What a player tells of the film besides its sources: the pause screen (#2050, #2052) and Detalhes (#2055). The
// web builds it on the film page; the Android player gets it in the resolver's answer (#2057).

type Viewer = NonNullable<FilmPage['viewer']>

/** Her line for the film (#2052), in stars. */
export const topLine = ({ topLine: line }: Viewer) =>
  line && evidenceInStars(line)

/** Her Nota, else her Nota prevista (#2050). */
export function scoreOf({ rating, predicted }: Viewer) {
  if (rating) return { predicted: false, text: rating.text }
  return predicted ? { predicted: true, text: predicted.text } : null
}

const named = (people: readonly { name: string }[]) =>
  people.map(({ name }) => ({ name }))

/** The film as a player tells it, for whoever the page was read for. */
export function playerFilm(page: FilmPage) {
  const { viewer } = page
  const { ageRating, convertedRating } = page.details
  return {
    title: page.title,
    secondTitle: page.secondTitle,
    year: page.year,
    duration: page.duration,
    genres: page.genres,
    synopsis: page.synopsis,
    imdbRating: page.imdbRating,
    ageRating: ageRating ?? convertedRating?.rating ?? null,
    // ClassInd's alone, for the corner of the TV's player as the film starts (#3974).
    brazilianRating: ageRating,
    directors: named(page.directors),
    // Detalhes names the first five.
    cast: named(page.cast.slice(0, 5)),
    score: viewer ? scoreOf(viewer) : null,
    evidence: viewer ? topLine(viewer) : null,
  }
}
