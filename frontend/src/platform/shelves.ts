// The home's Prateleiras (#654): the engine's `shelves` (#653) for the
// logged-in Dono, each film with its cover (`filmCovers`). A Dono with
// fewer Notas than `[rating_percentile] min_ratings` gets none: her
// Recomendação still reads her on the population's scale, and the home
// leaves the rows out. Each film carries her Nota prevista, when the
// taste neighbours give one (#1228). Each shelf keeps up to 100 films, and
// `shelfPageView` reads them a page at a time, for the row that loads more
// and the shelf's own page (#1479). Server only.

import {
  fewRatings,
  filmCovers,
  shelfPage,
  shelves,
  type Engine,
  type RecommendedFilm,
  type ShelfKey,
} from '@filmes/engine'
import { appEngine, logEngineError } from './engine'
import { valueOf } from './sessions'

/** A film on a shelf, as the home draws it. */
export type ShelfFilm = {
  readonly id: string
  readonly title: string
  readonly year: number | null
  /** The TMDB poster, or null: the tape shows the title instead. */
  readonly poster: string | null
  /** Her Nota prevista, 1 to 10, or null when none. */
  readonly predicted: number | null
  /** How sure it is, 0 to 1 (#1702), or null with no Nota prevista. */
  readonly confidence: number | null
}

/** One row of the home. */
export type ShelfView = {
  readonly key: ShelfKey
  readonly title: string
  /** Its name in the address: `/prateleiras/<slug>`. */
  readonly slug: string
  /** How many films it keeps, past the ones the row shows. */
  readonly total: number
  readonly films: ReadonlyArray<ShelfFilm>
}

/** A page of one shelf, and the cursor of the next (null on the last). */
export type ShelfPageView = {
  readonly key: ShelfKey
  readonly title: string
  readonly slug: string
  readonly total: number
  readonly films: ReadonlyArray<ShelfFilm>
  readonly next: number | null
}

export type HomeShelves = {
  /** She has fewer Notas than the minimum: the home shows no row. */
  readonly hidden: boolean
  readonly shelves: ReadonlyArray<ShelfView>
}

const NONE: HomeShelves = { hidden: false, shelves: [] }

/** Her shelves; none when the engine refused them (the log says why). */
export async function homeShelves(
  engine: Engine,
  person: string,
): Promise<HomeShelves> {
  const options = { owner: person }
  const few = valueOf(await engine.run(fewRatings({ person }), options))
  if (few === null) return NONE
  if (few) return { hidden: true, shelves: [] }
  const out = valueOf(await engine.run(shelves({ person }), options))
  if (out === null) return NONE
  const draw = await drawing(
    engine,
    out.person,
    out.shelves.flatMap((s) => s.films),
  )
  return {
    hidden: false,
    shelves: out.shelves.map((s) => ({
      key: s.key,
      title: s.title,
      slug: s.slug,
      total: s.total,
      films: s.films.map(draw),
    })),
  }
}

/** How each film of `films` is drawn for `person`: covers never fail, a
 * film with none shows its title on the tape. */
async function drawing(
  engine: Engine,
  person: string,
  films: ReadonlyArray<RecommendedFilm>,
) {
  const ids = [...new Set(films.map((f) => f.id))]
  const covers = valueOf(await engine.run(filmCovers({ films: ids }))) ?? {}
  return (f: RecommendedFilm): ShelfFilm => ({
    id: f.id,
    title: f.title,
    year: f.year,
    poster: covers[f.id] ?? null,
    predicted: f.predictedRating?.[person]?.value ?? null,
    confidence: f.predictedRating?.[person]?.confidence ?? null,
  })
}

/** A page of her shelf `slug` from `cursor`; 'unknown' for a shelf she
 * has none of today, null when the engine refused (the log says why). */
export async function shelfPageView(
  engine: Engine,
  person: string,
  request: { slug: string; cursor: number; size: number },
): Promise<ShelfPageView | 'unknown' | null> {
  const outcome = await engine.run(
    shelfPage({
      person,
      shelf: request.slug,
      cursor: request.cursor,
      size: request.size,
    }),
    { owner: person },
  )
  if (outcome.exitCode !== 0) {
    if (outcome.output.error.code === 'not_found') return 'unknown'
    logEngineError(outcome)
    return null
  }
  const page = outcome.output
  const draw = await drawing(engine, page.person, page.films)
  return {
    key: page.shelf.key,
    title: page.shelf.title,
    slug: page.shelf.slug,
    total: page.shelf.total,
    films: page.films.map(draw),
    next: page.next,
  }
}

export const appHomeShelves = (person: string) =>
  homeShelves(appEngine(), person)

export const appShelfPage = (
  person: string,
  request: { slug: string; cursor: number; size: number },
) => shelfPageView(appEngine(), person, request)
