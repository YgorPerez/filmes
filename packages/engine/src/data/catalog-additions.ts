import { Effect } from 'effect'
import { engineError, type EngineError } from '../runtime/EngineError.ts'

// The list of the Filmes acrescentados (#2459, ADR 0018): the Lançamentos that joined the Catálogo when the list
// was read, under the dumps' vote floor. users.sqlite keeps it in `catalog_additions`; the git store and the
// export keep it as one CSV at `CATALOG_ADDITIONS_PATH`, one film per line in tconst order, so the export of the
// same list is the same bytes. Once on it, a film stays.

/** One Filme acrescentado: its tconst, TMDB's id of it and the day it
 * joined. */
export interface CatalogAddition {
  readonly tconst: string
  readonly tmdbId: number
  /** `YYYY-MM-DD`, `Today` when it joined. */
  readonly addedOn: string
}

/** Where the list is in filmes-dados. */
export const CATALOG_ADDITIONS_PATH = 'catalog/additions.csv'

const HEADER = 'tconst,tmdb_id,added_on'
const LINE = /^(tt\d+),(\d+),(\d{4}-\d{2}-\d{2})$/

/** The list in tconst order, each tconst once (the first one kept). */
export const sortedAdditions = (
  additions: ReadonlyArray<CatalogAddition>,
): CatalogAddition[] => {
  const byTconst = new Map<string, CatalogAddition>()
  for (const addition of additions)
    if (!byTconst.has(addition.tconst)) byTconst.set(addition.tconst, addition)
  return [...byTconst.values()].sort((a, b) =>
    a.tconst < b.tconst ? -1 : a.tconst > b.tconst ? 1 : 0,
  )
}

/** The CSV of the list. */
export const formatAdditions = (
  additions: ReadonlyArray<CatalogAddition>,
): string =>
  [
    HEADER,
    ...sortedAdditions(additions).map(
      (a) => `${a.tconst},${a.tmdbId},${a.addedOn}`,
    ),
  ].join('\n') + '\n'

/** The list from its CSV; a line out of shape is `invalid_data`. */
export const parseAdditions = (
  text: string,
): Effect.Effect<CatalogAddition[], EngineError> =>
  Effect.gen(function* () {
    const lines = text.split('\n').filter((line) => line.trim() !== '')
    if (lines.length === 0) return []
    if (lines[0]?.trim() !== HEADER)
      return yield* engineError(
        'invalid_data',
        `${CATALOG_ADDITIONS_PATH}: o cabeçalho é '${HEADER}'`,
      )
    const additions: CatalogAddition[] = []
    for (const line of lines.slice(1)) {
      const match = LINE.exec(line.trim())
      if (match === null)
        return yield* engineError(
          'invalid_data',
          `${CATALOG_ADDITIONS_PATH}: linha fora do formato: '${line}'`,
        )
      additions.push({
        tconst: match[1]!,
        tmdbId: Number(match[2]),
        addedOn: match[3]!,
      })
    }
    return additions
  })
