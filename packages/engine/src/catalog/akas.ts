// IMDb's title.akas (#467): the Brazilian titles of each film in the
// Catálogo, the best source of `filmes.titulo_br` after TMDB's, and the
// original title. The dump is optional in the manifest; without it the
// Brazilian title comes from the Wikidata labels.

import { Effect } from 'effect'
import { compareTuple } from '../compat/compare.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import { text } from '../sqlite/row.ts'
import { int } from './imdb.ts'
import { forEachBatch } from './text-source.ts'
import { tsvColumns } from './tsv.ts'
import { dumpPath, IMDB_AKAS, type Dumps } from './versions.ts'

/** The Fonte of a title.akas row of region BR. */
export const IMDB_BR_TITLE = 'IMDb BR'
/** The Fonte of IMDb's original title (`filmes.titulo_original`). */
export const IMDB_ORIGINAL_TITLE = 'IMDb original'

/** The `types` of a BR aka, best first: the title shown in Brazil before a
 * working, festival, video or alternative one. A type not listed comes
 * after these. */
const TYPE_ORDER: ReadonlyArray<string> = [
  '',
  'imdbDisplay',
  'working',
  'festival',
  'video',
  'alternative',
]

/** An aka's place by its `types` (several are joined by \x02): its worst. */
const typeRank = (types: string): number =>
  Math.max(
    ...(types === '\\N' ? [''] : types.split('\x02')).map((type) => {
      const at = TYPE_ORDER.indexOf(type)
      return at === -1 ? TYPE_ORDER.length : at
    }),
  )

/** A copy of `text` that holds nothing else. A field the TSV reader cut
 * from a chunk is a slice of the whole chunk (about 2 MB), so keeping it
 * keeps the chunk: kept as they came, the akas of every film held most
 * of the decompressed dump and the build ran out of heap (#1067). */
const own = (text: string): string => Buffer.from(text, 'utf8').toString('utf8')

/** One kept aka: its film, its rank, its ordering in the file, the title
 * and the Fonte. */
type Aka = readonly [string, number, number, string, string]

export const loadAkas = (
  db: Connection,
  catalog: string,
  dumps: Dumps,
): Effect.Effect<void, SqliteError> =>
  Effect.gen(function* () {
    const akas = dumps.get(IMDB_AKAS)
    if (akas === undefined) return
    // Each film's id as SQLite gave it: the kept rows take this string, not
    // the slice of the dump.
    const films = new Map(
      (yield* db.all('SELECT id FROM filmes')).map((row) => {
        const id = text(row, 'id')
        return [id, id] as const
      }),
    )
    const kept: Aka[] = []
    yield* forEachBatch(
      tsvColumns(dumpPath(catalog, IMDB_AKAS, akas), [
        'titleId',
        'ordering',
        'title',
        'region',
        'types',
        'isOriginalTitle',
      ]),
      (rows) =>
        Effect.sync(() => {
          for (const [id, ordering, title, region, types, original] of rows) {
            const film = films.get(id!)
            if (film === undefined) continue
            if (region === 'BR')
              kept.push([
                film,
                typeRank(types!),
                int(ordering!),
                own(title!),
                IMDB_BR_TITLE,
              ])
            else if (original === '1')
              kept.push([
                film,
                0,
                int(ordering!),
                own(title!),
                IMDB_ORIGINAL_TITLE,
              ])
          }
        }),
    )
    // The rows of a Fonte in order of preference: the step of the titles
    // takes the first one.
    kept.sort((a, b) => compareTuple(a.slice(0, 3), b.slice(0, 3)))
    yield* db.runMany(
      'INSERT OR IGNORE INTO titulos (filme_id, titulo, fonte) VALUES (?, ?, ?)',
      kept.map(([film, , , title, source]) => [film, title, source]),
    )
  })
