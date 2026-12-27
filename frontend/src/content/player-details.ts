import type { FilmPage } from '@filmes/engine'
import { evidenceInStars } from '@filmes/engine/star-wording'

// What a player tells of the film besides its sources: the pause screen (#2050, #2052) and Detalhes (#2055). The
// web builds it on the film page; the Android player gets it in the resolver's answer (#2057).

type Viewer = NonNullable<FilmPage['viewer']>
type ViewerLine = Viewer['lines'][number]

/** Weak, moderate, strong: the higher, the stronger. */
const rank = (line: ViewerLine) =>
  ['weak', 'moderate', 'strong'].indexOf(line.strength)

/** Her strongest Evidência for the film, the first of the ficha's lines of
 * that Força (#2052), in stars; none that weighs against it. */
export function strongestLine({ lines }: Viewer) {
  let best: ViewerLine | undefined
  for (const line of lines)
    if (!line.against && (!best || rank(line) > rank(best))) best = line
  return best ? evidenceInStars(best.text) : null
}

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
    evidence: viewer ? strongestLine(viewer) : null,
  }
}
