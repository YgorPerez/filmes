// The home's Prateleiras (#654): the engine's `shelves` (#653) for the
// logged-in Dono, each film with its cover (`filmCovers`). A Dono with
// fewer Notas than `[rating_percentile] min_ratings` gets none: her
// Recomendação still reads her on the population's scale, and the home
// leaves the rows out. Each film carries her Nota prevista, when the
// taste neighbours give one (#1228). Server only.

import {
  fewRatings,
  filmCovers,
  shelves,
  type Engine,
  type ShelfKey,
} from '@filmes/engine'
import { appEngine } from './engine'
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
}

/** One row of the home. */
export type ShelfView = {
  readonly key: ShelfKey
  readonly title: string
  readonly films: ReadonlyArray<ShelfFilm>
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
  const films = out.shelves.flatMap((s) => s.films.map((f) => f.id))
  // Covers never fail: a film with none shows its title on the tape.
  const covers =
    valueOf(await engine.run(filmCovers({ films: [...new Set(films)] }))) ?? {}
  return {
    hidden: false,
    shelves: out.shelves.map((s) => ({
      key: s.key,
      title: s.title,
      films: s.films.map((f) => ({
        id: f.id,
        title: f.title,
        year: f.year,
        poster: covers[f.id] ?? null,
        predicted: f.predictedRating?.[out.person]?.value ?? null,
      })),
    })),
  }
}

export const appHomeShelves = (person: string) =>
  homeShelves(appEngine(), person)
