import { Effect } from 'effect'
import {
  GENOME_MIN_RELEVANCE,
  MOVIELENS_TAG_MIN_USERS,
} from '../evidence/ruler.ts'
import type { Weights } from '../runtime/EngineError.ts'
import { text } from '../sqlite/row.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import { searchKey } from './search-key.ts'

// The titles each tag backs, read from the Catálogo once per database file: Tags populares (#588) and the groups of
// tags in Filtros count from it. The read goes over every tag row of the Catálogo, so both share it (#3371). A tag
// backs a title as the tag filter's clause has it (`tagMembership`, `constraints/filters.ts`). A title goes by its
// `rowid`, which holds while the file does.

/** The titles a tag backs, by source, its genome's and MovieLens's apart. */
interface TagFilms {
  readonly genome: ReadonlyMap<string, Uint32Array>
  readonly movielens: ReadonlyMap<string, Uint32Array>
  /** The Tags do modelo and the TMDB keywords. */
  readonly others: ReadonlyMap<string, Uint32Array>
}

// SQL guards of the similarity data of map #1401 for a film's Tag Genome rows: a TMDB keyword and the plot vector's
// heavier weight count only on a film with none (#1404, #1414).

/** SQL, 1 when `film` (a column or a parameter) has a Tag Genome row. */
export const hasGenomeSql = (film: string): string =>
  `EXISTS (SELECT 1 FROM genoma g WHERE g.filme_id = ${film})`

/** SQL: `film` has no Tag Genome row. */
export const noGenomeSql = (film: string): string => `NOT ${hasGenomeSql(film)}`

const rowids = (list: string) =>
  Uint32Array.from(list === '' ? [] : list.split(','), Number)

/** The titles of each tag of `sql`'s rows, by the tag's search key. */
const byKey = (
  db: Connection,
  sql: string,
  ...params: ReadonlyArray<number>
): Effect.Effect<Map<string, Uint32Array>, SqliteError> =>
  Effect.map(db.all(sql, ...params), (rows) => {
    const films = new Map<string, Uint32Array>()
    for (const row of rows) {
      const key = searchKey(text(row, 'tag'))
      const own = rowids(text(row, 'films'))
      const had = films.get(key)
      films.set(
        key,
        had === undefined ? own : Uint32Array.from(new Set([...had, ...own])),
      )
    }
    return films
  })

const FILMS = 'group_concat(f.rowid) AS films'

export const tagFilms = (db: Connection, { mood, model_tags }: Weights) =>
  db.memo(
    'tag-films',
    Effect.gen(function* () {
      const genome = yield* byKey(
        db,
        `SELECT p.tag, ${FILMS} FROM posicoes_das_tags p
           JOIN filmes f ON f.id = p.filme_id
           JOIN genoma g ON g.filme_id = p.filme_id AND g.tag = p.tag AND g.relevancia >= ?
           WHERE p.fonte = 'genoma' AND p.posicao <= ? GROUP BY p.tag`,
        GENOME_MIN_RELEVANCE,
        mood.genome_own_tags,
      )
      const movielens = yield* byKey(
        db,
        `SELECT p.tag, ${FILMS} FROM posicoes_das_tags p
           JOIN filmes f ON f.id = p.filme_id
           JOIN tags_movielens t ON t.filme_id = p.filme_id AND t.tag = p.tag AND t.usuarios >= ?
           WHERE p.fonte = 'tags_movielens' AND p.posicao <= ? GROUP BY p.tag`,
        MOVIELENS_TAG_MIN_USERS,
        mood.movielens_own_tags,
      )
      const others = yield* byKey(
        db,
        `SELECT tag, ${FILMS} FROM (
           SELECT tag, filme_id FROM tags_do_modelo WHERE confianca >= ?
           UNION SELECT k.palavra, k.filme_id FROM palavras_chave_tmdb k
             WHERE ${noGenomeSql('k.filme_id')}
         ) t JOIN filmes f ON f.id = t.filme_id GROUP BY tag`,
        model_tags.min_removal,
      )
      return { genome, movielens, others } satisfies TagFilms
    }),
  )

/** The Tags próprias of each of `films`, the ones that most set it apart
 * first: the Tag Genome's, then MovieLens's, then the TMDB keywords of a
 * title with no genome, the rarest first; a genome tag from `minRelevance`,
 * or from an own tag's when that is more. Never a Tag do modelo. */
export const ownTags = (
  db: Connection,
  films: ReadonlyArray<string>,
  { mood }: Weights,
  minRelevance: number,
): Effect.Effect<
  ReadonlyMap<string, ReadonlyMap<string, string>>,
  SqliteError
> =>
  Effect.gen(function* () {
    const ids = JSON.stringify(films)
    const among = 'IN (SELECT value FROM json_each(?))'
    const rows = yield* db.all(
      `SELECT p.filme_id AS film, p.tag AS tag, 0 AS source, p.posicao AS place
         FROM posicoes_das_tags p
         JOIN genoma g ON g.filme_id = p.filme_id AND g.tag = p.tag
         WHERE p.fonte = 'genoma' AND p.filme_id ${among}
           AND p.posicao <= ? AND g.relevancia >= ?
       UNION ALL
       SELECT p.filme_id, p.tag, 1, p.posicao FROM posicoes_das_tags p
         JOIN tags_movielens t ON t.filme_id = p.filme_id AND t.tag = p.tag
         WHERE p.fonte = 'tags_movielens' AND p.filme_id ${among}
           AND p.posicao <= ? AND t.usuarios >= ?
       UNION ALL
       SELECT k.filme_id, k.palavra, 2, -r.raridade FROM palavras_chave_tmdb k
         JOIN palavras_tmdb_no_catalogo r ON r.palavra = k.palavra
         WHERE k.filme_id ${among} AND ${noGenomeSql('k.filme_id')}
       ORDER BY source, place, tag`,
      ids,
      mood.genome_own_tags,
      Math.max(GENOME_MIN_RELEVANCE, minRelevance),
      ids,
      mood.movielens_own_tags,
      MOVIELENS_TAG_MIN_USERS,
      ids,
    )
    const own = new Map<string, Map<string, string>>()
    for (const row of rows) {
      const film = text(row, 'film')
      const tag = text(row, 'tag')
      const tags = own.get(film) ?? new Map<string, string>()
      if (!tags.has(searchKey(tag))) tags.set(searchKey(tag), tag)
      own.set(film, tags)
    }
    return own
  })

/** The tags people gave each of `films`, with how many gave each: MovieLens's,
 * and the TMDB keywords of a title with no genome, which one person wrote for
 * all and so count as its most used tag, and as no fewer than `enough`. */
export const saidTags = (
  db: Connection,
  films: ReadonlyArray<string>,
  enough: number,
): Effect.Effect<
  ReadonlyMap<string, ReadonlyMap<string, number>>,
  SqliteError
> =>
  Effect.gen(function* () {
    const ids = JSON.stringify(films)
    const among = 'IN (SELECT value FROM json_each(?))'
    const rows = yield* db.all(
      `SELECT filme_id AS film, tag, usuarios AS users FROM tags_movielens
         WHERE filme_id ${among}
       UNION ALL
       SELECT k.filme_id, k.palavra, NULL FROM palavras_chave_tmdb k
         WHERE k.filme_id ${among} AND ${noGenomeSql('k.filme_id')}
       ORDER BY users DESC`,
      ids,
      ids,
    )
    const said = new Map<string, Map<string, number>>()
    for (const row of rows) {
      const film = text(row, 'film')
      const tag = text(row, 'tag')
      const tags = said.get(film) ?? new Map<string, number>()
      const most = Math.max(enough, tags.values().next().value ?? 0)
      const users = row['users'] === null ? most : Number(row['users'])
      tags.set(tag, Math.max(tags.get(tag) ?? 0, users))
      said.set(film, tags)
    }
    return said
  })

/** The titles of each genre a tag can name: Wikidata's by its id, and the
 * IMDb's by its name. */
export const genreFilms = (db: Connection) =>
  db.memo(
    'genre-films',
    Effect.map(
      db.all(
        `SELECT 'w' || a.entidade_id AS genre, ${FILMS} FROM arestas a
           JOIN filmes f ON f.id = a.filme_id
           WHERE a.predicado = 'genero' GROUP BY a.entidade_id
         UNION ALL
         SELECT 'i' || g.genero, ${FILMS} FROM generos_imdb g
           JOIN filmes f ON f.id = g.filme_id GROUP BY g.genero`,
      ),
      (rows) =>
        new Map(
          rows.map((row) => [text(row, 'genre'), rowids(text(row, 'films'))]),
        ),
    ),
  )

/** The `rowid` of each title that passes `where`, as a set to look in. */
export const passing = (
  db: Connection,
  where: ReadonlyArray<string>,
  params: ReadonlyArray<string | number>,
): Effect.Effect<Uint8Array, SqliteError> =>
  Effect.map(
    db.all(
      `SELECT coalesce(group_concat(f.rowid), '') AS films, coalesce(max(f.rowid), 0) AS last
       FROM filmes f${where.length === 0 ? '' : ` WHERE ${where.join(' AND ')}`}`,
      ...params,
    ),
    ([row]) => {
      const films = rowids(row === undefined ? '' : text(row, 'films'))
      const passes = new Uint8Array(Number(row?.['last'] ?? 0) + 1)
      for (const film of films) passes[film] = 1
      return passes
    },
  )

/** How many of `films` are in the set. */
export function among(films: Uint32Array, set: Uint8Array): number {
  let count = 0
  for (const film of films) count += set[film] ?? 0
  return count
}
