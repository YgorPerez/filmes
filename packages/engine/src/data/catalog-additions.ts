import { Effect } from 'effect'
import { engineError, type EngineError } from '../runtime/EngineError.ts'

// The list of the Filmes acrescentados (#2459, ADR 0018): the Lançamentos that joined the Catálogo when the list
// was read, under the dumps' vote floor. Each entry keeps the minimal row the film joined with (TMDB's titles, the
// year, the poster), so a rebuild or a database swapped in by a deploy gives the film back its row with no network.
// users.sqlite keeps it in `catalog_additions`; the git store and the export keep it as JSON Lines at
// `CATALOG_ADDITIONS_PATH`, one film per line in tconst order with the keys in one order, so the export of the same
// list is the same bytes. Once on it, a film stays.

/** One Filme acrescentado: its tconst, TMDB's id of it, the day it joined
 * and the minimal row it joined with. */
export interface CatalogAddition {
  readonly tconst: string
  readonly tmdbId: number
  /** `YYYY-MM-DD`, `Today` when it joined. */
  readonly addedOn: string
  /** TMDB's title in pt-BR. */
  readonly title: string
  /** TMDB's original title; the same as `title` when TMDB gives only one. */
  readonly originalTitle: string
  readonly year: number | null
  /** The URL of TMDB's poster, null when its list gave none. */
  readonly poster: string | null
}

/** The folder of the list in filmes-dados, and the cache scope of a write
 * to it (`Sqlite`). */
export const CATALOG_FOLDER = 'catalog'

/** Where the list is in filmes-dados. */
export const CATALOG_ADDITIONS_PATH = `${CATALOG_FOLDER}/additions.jsonl`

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

/** The JSON Lines of the list. */
export const formatAdditions = (
  additions: ReadonlyArray<CatalogAddition>,
): string =>
  sortedAdditions(additions)
    .map((a) =>
      JSON.stringify({
        tconst: a.tconst,
        tmdbId: a.tmdbId,
        addedOn: a.addedOn,
        title: a.title,
        originalTitle: a.originalTitle,
        year: a.year,
        poster: a.poster,
      }),
    )
    .join('\n') + '\n'

const TCONST = /^tt\d+$/
const DAY = /^\d{4}-\d{2}-\d{2}$/

const isText = (value: unknown): value is string =>
  typeof value === 'string' && value !== ''
const orNull =
  (check: (value: unknown) => boolean) =>
  (value: unknown): boolean =>
    value === null || check(value)

/** What each field of an entry must be. */
const FIELDS: Record<keyof CatalogAddition, (value: unknown) => boolean> = {
  tconst: (value) => isText(value) && TCONST.test(value),
  tmdbId: Number.isSafeInteger,
  addedOn: (value) => isText(value) && DAY.test(value),
  title: isText,
  originalTitle: isText,
  year: orNull(Number.isSafeInteger),
  poster: orNull(isText),
}

const additionOf = (value: unknown): CatalogAddition | undefined => {
  if (typeof value !== 'object' || value === null) return undefined
  const entry = value as Record<string, unknown>
  const valid = Object.entries(FIELDS).every(([key, check]) =>
    check(entry[key]),
  )
  return valid ? (entry as unknown as CatalogAddition) : undefined
}

const parsed = (line: string): unknown => {
  try {
    return JSON.parse(line)
  } catch {
    return undefined
  }
}

/** The list from its JSON Lines; a line out of shape is `invalid_data`. */
export const parseAdditions = (
  text: string,
): Effect.Effect<CatalogAddition[], EngineError> =>
  Effect.gen(function* () {
    const additions: CatalogAddition[] = []
    for (const line of text.split('\n')) {
      if (line.trim() === '') continue
      const addition = additionOf(parsed(line))
      if (addition === undefined)
        return yield* engineError(
          'invalid_data',
          `${CATALOG_ADDITIONS_PATH}: linha fora do formato: '${line}'`,
        )
      additions.push(addition)
    }
    return additions
  })
