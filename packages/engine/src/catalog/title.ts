// The title a film shows (#470, map #451): the Brazilian one first, the
// original as the secondary line. Every output that names a film takes it
// from here, so the rule lives in one place.

import type { Row } from '../sqlite/Sqlite.ts'
import { textOrNull } from '../sqlite/row.ts'
import { searchKey } from './search-key.ts'

/** A film's titles in the Catálogo: the chosen Brazilian one
 * (`titulo_br`) and IMDb's original. */
export interface CatalogTitles {
  readonly brTitle: string | null
  readonly originalTitle: string
}

/** What a screen shows. */
export interface FilmTitles {
  /** The Brazilian title, else TMDB's pt-BR one, else the original. */
  readonly title: string
  /** The original title when its search key differs from `title`'s. */
  readonly originalTitle: string | null
}

/** The display rule: `titulo_br`, else the pt-BR title TMDB gave where the
 * screen already asked it, else the original. */
export const filmTitles = (
  names: CatalogTitles,
  tmdbTitle: string | null = null,
): FilmTitles => {
  const title = names.brTitle ?? (tmdbTitle || names.originalTitle)
  return {
    title,
    originalTitle:
      searchKey(names.originalTitle) === searchKey(title)
        ? null
        : names.originalTitle,
  }
}

/** The display title of `filmes` under `alias`, in SQL, with no TMDB. */
export const displayTitleSql = (alias: string): string =>
  `COALESCE(${alias}.titulo_br, ${alias}.titulo_original, ${alias}.titulo)`

/** The columns `titlesOfRow` reads, of `filmes` under `alias`. */
export const titleColumnsSql = (alias: string): string =>
  `${alias}.titulo_br, COALESCE(${alias}.titulo_original, ${alias}.titulo) AS titulo_original`

/** The titles of a row that selected `titleColumnsSql`. */
export const titlesOfRow = (row: Row): FilmTitles =>
  filmTitles({
    brTitle: textOrNull(row, 'titulo_br'),
    originalTitle:
      textOrNull(row, 'titulo_original') ?? textOrNull(row, 'titulo') ?? '',
  })
