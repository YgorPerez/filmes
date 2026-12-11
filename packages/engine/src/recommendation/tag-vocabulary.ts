// The tag vocabulary (#587): every tag or subgenre a request may name with
// `tags` or `onlyTags`. A Tag is one name over five sources, joined by the
// search key of the name (`searchKey`: no case, no accent, any run of
// punctuation one space): the Tag Genome's tags, the MovieLens tags some
// film has from `MOVIELENS_TAG_MIN_USERS` users, the TMDB keywords of the
// Candidatos (#1404), the Wikidata genres (P136, the `genero` edges) and
// the IMDb genres. "feel-good" and "feel good" are one Tag. Its pt-BR label
// comes from `config/tag_labels.toml` (#560) when the file has one; a tag
// the file hides is left out, and so is a TMDB keyword with no label.

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { Effect, Schema } from 'effect'
import { searchKey } from '../catalog/search-key.ts'
import { pyStrip } from '../compat/text.ts'
import { MOVIELENS_TAG_MIN_USERS } from '../evidence/ruler.ts'
import { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { text } from '../sqlite/row.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'

/** Where a Tag was found. */
export type TagSource = 'genome' | 'movielens' | 'tmdb' | 'wikidata' | 'imdb'

export interface Tag {
  /** The name as a source has it: the Tag Genome's, else MovieLens's, the
   * TMDB's, the IMDb's or the Wikidata label. */
  readonly name: string
  /** The pt-BR label of `config/tag_labels.toml`, or null. */
  readonly label: string | null
  /** The tag as each source stores it. */
  readonly genome: ReadonlyArray<string>
  readonly movielens: ReadonlyArray<string>
  /** TMDB keywords (`palavras_chave_tmdb`), in English. */
  readonly tmdb: ReadonlyArray<string>
  /** Wikidata genre QIDs. */
  readonly genres: ReadonlyArray<string>
  readonly imdbGenres: ReadonlyArray<string>
}

/** A Tag as the search gives it. */
export interface TagMatch {
  readonly name: string
  readonly label: string | null
  readonly sources: ReadonlyArray<TagSource>
}

export interface TagSearch {
  readonly query: string
  readonly tags: ReadonlyArray<TagMatch>
}

export interface TagSearchRequest {
  readonly query: string
  /** At most this many; `TAG_SEARCH_LIMIT` when absent. */
  readonly limit?: number
}

export const TAG_SEARCH_LIMIT = 20
export const TAG_SEARCH_LIMIT_MAX = 100
const TAG_SEARCH_MIN_LENGTH = 2

const TagLabels = Schema.Record(
  Schema.String,
  Schema.Struct({
    label: Schema.optionalKey(Schema.String),
    hidden: Schema.optionalKey(Schema.Boolean),
  }),
)

/** The labels of `tag_labels.toml` by the tag's search key, and the keys
 * it hides; both empty without the file. */
const readLabels = Effect.gen(function* () {
  const env = yield* Environment
  const labels = new Map<string, string>()
  const hidden = new Set<string>()
  if (!existsSync(join(env.config, 'tag_labels.toml')))
    return { labels, hidden }
  for (const [tag, entry] of Object.entries(
    yield* env.readConfig('tag_labels', TagLabels),
  )) {
    if (entry.hidden === true) hidden.add(searchKey(tag))
    else if (entry.label !== undefined) labels.set(searchKey(tag), entry.label)
  }
  return { labels, hidden }
})

interface Building {
  name: string
  readonly genome: string[]
  readonly movielens: string[]
  readonly tmdb: string[]
  readonly genres: string[]
  readonly imdbGenres: string[]
}

type Field = 'genome' | 'movielens' | 'tmdb' | 'genres' | 'imdbGenres'

/** Every Tag, in name order, read from the Catálogo once per database
 * file (`Connection.memo`, #888): a search reads it on every keystroke. */
export const vocabulary = (
  db: Connection,
): Effect.Effect<ReadonlyArray<Tag>, EngineError | SqliteError, Environment> =>
  db.memo('tag-vocabulary', readVocabulary(db))

const readVocabulary = (
  db: Connection,
): Effect.Effect<ReadonlyArray<Tag>, EngineError | SqliteError, Environment> =>
  Effect.gen(function* () {
    const { labels, hidden } = yield* readLabels
    const byKey = new Map<string, Building>()
    const add = (name: string, field: Field, value: string) => {
      const key = searchKey(name)
      if (key === '' || hidden.has(key)) return
      // A TMDB keyword never shows without a label (#1404).
      if (field === 'tmdb' && !labels.has(key)) return
      const tag = byKey.get(key) ?? {
        name,
        genome: [],
        movielens: [],
        tmdb: [],
        genres: [],
        imdbGenres: [],
      }
      if (!tag[field].includes(value)) tag[field].push(value)
      byKey.set(key, tag)
    }
    for (const row of yield* db.all(
      "SELECT tag FROM tags_no_catalogo WHERE fonte = 'genoma' ORDER BY tag",
    ))
      add(text(row, 'tag'), 'genome', text(row, 'tag'))
    for (const row of yield* db.all(
      'SELECT tag FROM tags_movielens GROUP BY tag HAVING max(usuarios) >= ? ORDER BY tag',
      MOVIELENS_TAG_MIN_USERS,
    ))
      add(text(row, 'tag'), 'movielens', text(row, 'tag'))
    for (const row of yield* db.all(
      'SELECT DISTINCT palavra FROM palavras_chave_tmdb ORDER BY palavra',
    ))
      add(text(row, 'palavra'), 'tmdb', text(row, 'palavra'))
    for (const row of yield* db.all(
      'SELECT DISTINCT genero FROM generos_imdb ORDER BY genero',
    ))
      add(text(row, 'genero'), 'imdbGenres', text(row, 'genero'))
    for (const row of yield* db.all(
      `SELECT DISTINCT e.id, e.rotulo FROM arestas a JOIN entidades e ON e.id = a.entidade_id
         WHERE a.predicado = 'genero' ORDER BY e.rotulo, e.id`,
    ))
      add(text(row, 'rotulo'), 'genres', text(row, 'id'))
    return [...byKey]
      .map(([key, tag]) => ({ ...tag, label: labels.get(key) ?? null }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  })

const sourcesOf = (tag: Tag): ReadonlyArray<TagSource> => [
  ...(tag.genome.length > 0 ? (['genome'] as const) : []),
  ...(tag.movielens.length > 0 ? (['movielens'] as const) : []),
  ...(tag.tmdb.length > 0 ? (['tmdb'] as const) : []),
  ...(tag.genres.length > 0 ? (['wikidata'] as const) : []),
  ...(tag.imdbGenres.length > 0 ? (['imdb'] as const) : []),
]

/** How well a Tag's name or label answers the query: 0 the whole name, 1
 * its start, 2 any word's start, 3 anywhere; undefined, not at all. */
const rankOf = (tag: Tag, query: string): number | undefined => {
  const ranks = [tag.name, ...(tag.label === null ? [] : [tag.label])].map(
    (name): number | undefined => {
      const key = searchKey(name)
      if (key === query) return 0
      if (key.startsWith(query)) return 1
      if (` ${key}`.includes(` ${query}`)) return 2
      return key.includes(query) ? 3 : undefined
    },
  )
  const found = ranks.filter((r): r is number => r !== undefined)
  return found.length > 0 ? Math.min(...found) : undefined
}

/** `searchTags`: the Tags whose English name or pt-BR label has the query,
 * accent- and case-insensitive; the whole name first, then its start. */
export const searchTags = (
  request: TagSearchRequest,
): Effect.Effect<TagSearch, EngineError | SqliteError, Sqlite | Environment> =>
  Effect.gen(function* () {
    const query = pyStrip(request.query)
    const key = searchKey(query)
    if (key.length < TAG_SEARCH_MIN_LENGTH)
      return yield* engineError(
        'invalid_usage',
        `a busca de tags precisa de pelo menos ${TAG_SEARCH_MIN_LENGTH} letras ou números`,
      )
    const limit = request.limit ?? TAG_SEARCH_LIMIT
    if (!Number.isInteger(limit) || limit < 1 || limit > TAG_SEARCH_LIMIT_MAX)
      return yield* engineError(
        'invalid_usage',
        `o limite da busca de tags vai de 1 a ${TAG_SEARCH_LIMIT_MAX}`,
      )
    const tags = yield* (yield* Sqlite).read(vocabulary)
    const ranked = tags.flatMap((tag) => {
      const rank = rankOf(tag, key)
      return rank === undefined ? [] : [{ tag, rank }]
    })
    ranked.sort((a, b) => a.rank - b.rank)
    return {
      query,
      tags: ranked.slice(0, limit).map(({ tag }) => ({
        name: tag.name,
        label: tag.label,
        sources: sourcesOf(tag),
      })),
    }
  })

/** The Tags asked for, by English name or pt-BR label, each once in the
 * order asked, and a warning for each name outside the vocabulary: as a
 * Clima's, a tag only pulls the order, so it is not an error. */
export const resolveTags = (
  db: Connection,
  asked: ReadonlyArray<string>,
): Effect.Effect<
  { readonly tags: ReadonlyArray<Tag>; readonly warnings: string[] },
  EngineError | SqliteError,
  Environment
> =>
  Effect.gen(function* () {
    if (asked.length === 0) return { tags: [], warnings: [] }
    const byKey = new Map<string, Tag>()
    for (const tag of yield* vocabulary(db)) {
      byKey.set(searchKey(tag.name), tag)
      if (tag.label !== null && !byKey.has(searchKey(tag.label)))
        byKey.set(searchKey(tag.label), tag)
    }
    const tags: Tag[] = []
    const warnings: string[] = []
    for (const name of asked) {
      const tag = byKey.get(searchKey(name))
      if (tag === undefined)
        warnings.push(
          `a tag '${pyStrip(name)}' não está no vocabulário e ficou de fora.`,
        )
      else if (!tags.includes(tag)) tags.push(tag)
    }
    return { tags, warnings }
  })

/** How a Tag reads to the Dono: the pt-BR label, else the name. */
export const tagText = (tag: Pick<Tag, 'name' | 'label'>): string =>
  tag.label ?? tag.name

/** Every name and pt-BR label of the vocabulary as the Leitura do pedido
 * matches it (its words' search keys), with the Tag's name. */
export const tagPhrases = (
  db: Connection,
): Effect.Effect<
  Array<readonly [ReadonlyArray<string>, string]>,
  EngineError | SqliteError,
  Environment
> =>
  Effect.map(vocabulary(db), (tags) =>
    tags.flatMap((tag) =>
      [tag.name, ...(tag.label === null ? [] : [tag.label])].map(
        (name) => [searchKey(name).split(' '), tag.name] as const,
      ),
    ),
  )
