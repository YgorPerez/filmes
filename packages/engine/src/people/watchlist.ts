// The Lista do filmes [watchlist] (#564): the Watchlist a Pessoa keeps in
// filmes, `watchlist:` in her file's frontmatter, one entry per film:
//
//     watchlist:
//     - {film: tt9000301, label: Jardim Suspenso, date: '2026-11-20', added_by: teo}
//
// `added_by` is the slug of who put it there: herself, or someone else (a
// Dono for a guest). It loads into the `watchlist` table with the imports'
// entries, its fato_id starting with `filmes:` and its Fonte "filmes" (or
// "filmes, por <slug>" when someone else added it), so no import replaces
// it and the Watchlist signal reads it like the others.

import { Effect } from 'effect'
import { factId } from '../compat/fact-id.ts'
import { isIsoDate } from '../compat/parse.ts'
import {
  isMapping,
  pyReprValue,
  pyStrValue,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import type { Person } from './Person.ts'

/** A film on the Lista do filmes. */
export interface WatchlistEntry {
  /** A film (tt...). */
  readonly film: string
  /** Its title, as it was. */
  readonly label: string
  readonly date: string
  /** The slug of who added it. */
  readonly addedBy: string
}

/** The start of a Lista do filmes fato_id, and its Fonte. */
export const FILMES_SOURCE = 'filmes'

/** The services whose watchlist an import brings, by the start of the
 * fato_id of its entries. */
export const WATCHLIST_SERVICES: Readonly<Record<string, string>> = {
  letterboxd: 'Letterboxd',
  trakt: 'Trakt',
  simkl: 'Simkl',
  tvtime: 'TV Time',
  imdb: 'IMDb',
}

const KEYS = ['film', 'label', 'date', 'added_by'] as const

const text = (item: YamlMapping, key: string) =>
  pyStrValue(item.get(key) ?? null)

/** The entries of `watchlist:`; one out of format is `invalid_data`. */
export const decodeWatchlist = (
  file: string,
  list: readonly YamlValue[],
): Effect.Effect<WatchlistEntry[], EngineError> =>
  Effect.suspend(() => {
    const entries: WatchlistEntry[] = []
    for (const item of list) {
      if (
        !isMapping(item) ||
        KEYS.some((key) => item.get(key) === undefined) ||
        !text(item, 'film').startsWith('tt') ||
        !isIsoDate(text(item, 'date'))
      )
        return Effect.fail(
          engineError(
            'invalid_data',
            `${file}: entrada da lista precisa de filme (tt...), rótulo, data e quem pôs: ${pyReprValue(item)}`,
          ),
        )
      entries.push({
        film: text(item, 'film'),
        label: text(item, 'label'),
        date: text(item, 'date'),
        addedBy: text(item, 'added_by'),
      })
    }
    return Effect.succeed(entries)
  })

/** `watchlist:` as the file keeps it. */
export const encodeWatchlist = (
  entries: readonly WatchlistEntry[],
): YamlValue[] =>
  entries.map(
    (e) =>
      new Map<string, YamlValue>([
        ['film', e.film],
        ['label', e.label],
        ['date', e.date],
        ['added_by', e.addedBy],
      ]),
  )

export const watchlistId = (slug: string, entry: WatchlistEntry): string =>
  factId(FILMES_SOURCE, slug, entry.film, entry.date, entry.addedBy)

/** The Fonte of her entry: "filmes", or "filmes, por <slug>" when someone
 * else added it. */
const sourceOf = (slug: string, entry: WatchlistEntry) =>
  entry.addedBy === slug
    ? FILMES_SOURCE
    : `${FILMES_SOURCE}, por ${entry.addedBy}`

/** Inserts her Lista do filmes into `watchlist`. */
export const insertWatchlist = (
  db: Connection,
  person: Person,
): Effect.Effect<void, SqliteError> =>
  Effect.forEach(
    person.watchlist,
    (entry) =>
      db.run(
        'INSERT OR IGNORE INTO watchlist (fato_id, pessoa, filme_id, data, fonte) VALUES (?, ?, ?, ?, ?)',
        watchlistId(person.slug, entry),
        person.slug,
        entry.film,
        entry.date,
        sourceOf(person.slug, entry),
      ),
    { discard: true },
  )

/** Deletes the rows of the Lista do filmes: one Pessoa's, or everyone's. */
export const DELETE_WATCHLIST = (one: boolean): string =>
  `DELETE FROM watchlist WHERE ${one ? 'pessoa = ? AND ' : ''}fato_id LIKE '${FILMES_SOURCE}:%'`
