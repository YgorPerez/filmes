// Tags populares [popularTags] (#588): the tags the picker suggests under
// its field, the ones that back the most Candidatos. A tag backs a film as
// it does for `tags` (`signals/tags.ts`): one of the film's own tags in the
// Tag Genome (`[mood] genome_own_tags`, from `GENOME_MIN_RELEVANCE`) or among
// MovieLens's (`movielens_own_tags`, from `MOVIELENS_TAG_MIN_USERS` users).
// Genres stay out, and so do the Climas' names and tags: the Clima chips
// already offer them (#1097). A tag that names a list or an award
// (`config/popular_tags.toml`) stays out too: the Galeria's shelves offer
// those. A Tag over both sources counts the larger of the two, not the
// sum, so a film tagged in both counts once.

import { Effect, Schema } from 'effect'
import { cachedRead } from '../runtime/ResultCache.ts'
import { searchKey } from '../catalog/search-key.ts'
import {
  GENOME_MIN_RELEVANCE,
  MOVIELENS_TAG_MIN_USERS,
} from '../evidence/ruler.ts'
import { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { Weights } from '../runtime/Weights.ts'
import { num, text } from '../sqlite/row.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { readMoods } from './moods.ts'
import { vocabulary, type Tag, type TagMatch } from './tag-vocabulary.ts'

export interface PopularTag extends Pick<TagMatch, 'name' | 'label'> {
  /** How many Candidatos the tag backs. */
  readonly films: number
}

export interface PopularTagsRequest {
  /** At most this many; `POPULAR_TAGS_LIMIT` when absent. */
  readonly limit?: number
}

export const POPULAR_TAGS_LIMIT = 8
const POPULAR_TAGS_MAX = 50

const CANDIDATE =
  'JOIN filmes f ON f.id = p.filme_id AND f.votos >= ? AND (f.nota_imdb IS NULL OR f.nota_imdb >= ?)'

const PopularTagsToml = Schema.Struct({
  lists: Schema.Array(Schema.String),
})

/** Whether the picker leaves the tag out of the populares: a genre, a
 * Clima's name or tag, or a list or award. */
const leftOut = Effect.gen(function* () {
  const moods = yield* readMoods
  const { lists } = yield* (yield* Environment).readConfig(
    'popular_tags',
    PopularTagsToml,
  )
  const climas = new Set(
    moods.flatMap((mood) => [mood.name, ...mood.tags]).map(searchKey),
  )
  const prefixes = lists.map(searchKey)
  const named = (key: string) =>
    climas.has(key) ||
    prefixes.some((list) => key === list || key.startsWith(`${list} `))
  return (tag: Tag): boolean =>
    tag.imdbGenres.length > 0 ||
    tag.genres.length > 0 ||
    named(searchKey(tag.name)) ||
    (tag.label !== null && named(searchKey(tag.label)))
})

/** How many Candidatos each tag of a source backs, by its search key. */
const countsOf = (
  db: Connection,
  weights: Weights,
): Effect.Effect<ReadonlyMap<string, number>, SqliteError> =>
  Effect.gen(function* () {
    const { catalog, mood } = weights
    const rows = yield* db.all(
      `SELECT p.tag, count(*) AS n FROM posicoes_das_tags p ${CANDIDATE}
         JOIN genoma g ON g.filme_id = p.filme_id AND g.tag = p.tag AND g.relevancia >= ?
         WHERE p.fonte = 'genoma' AND p.posicao <= ? GROUP BY p.tag
       UNION ALL
       SELECT p.tag, count(*) AS n FROM posicoes_das_tags p ${CANDIDATE}
         JOIN tags_movielens t ON t.filme_id = p.filme_id AND t.tag = p.tag AND t.usuarios >= ?
         WHERE p.fonte = 'tags_movielens' AND p.posicao <= ? GROUP BY p.tag`,
      catalog.min_votes,
      catalog.min_imdb_rating,
      GENOME_MIN_RELEVANCE,
      mood.genome_own_tags,
      catalog.min_votes,
      catalog.min_imdb_rating,
      MOVIELENS_TAG_MIN_USERS,
      mood.movielens_own_tags,
    )
    const counts = new Map<string, number>()
    for (const row of rows) {
      const key = searchKey(text(row, 'tag'))
      counts.set(key, Math.max(counts.get(key) ?? 0, num(row, 'n')))
    }
    return counts
  })

/** Every tag that backs a Candidato, most first; on a tie, by name. Read
 * from the Catálogo once per database file (`Connection.memo`, #888): the
 * count reads millions of rows, and Nova Sessão asks for it on each
 * visit. */
const rankedTags = (
  db: Connection,
  weights: Weights,
): Effect.Effect<
  ReadonlyArray<PopularTag>,
  EngineError | SqliteError,
  Environment
> =>
  db.memo(
    'popular-tags',
    Effect.gen(function* () {
      const counts = yield* countsOf(db, weights)
      const out = yield* leftOut
      const tags = (yield* vocabulary(db)).flatMap((tag) => {
        if (out(tag)) return []
        const films = counts.get(searchKey(tag.name)) ?? 0
        return films > 0 ? [{ name: tag.name, label: tag.label, films }] : []
      })
      tags.sort((a, b) => b.films - a.films)
      return tags
    }),
  )

/** `popularTags`: the tags that back the most Candidatos, most first; on a
 * tie, by name. A tag `tag_labels.toml` hides is left out. */
const computePopularTags = (
  request: PopularTagsRequest = {},
): Effect.Effect<
  { readonly tags: ReadonlyArray<PopularTag> },
  EngineError | SqliteError,
  Sqlite | Environment
> =>
  Effect.gen(function* () {
    const limit = request.limit ?? POPULAR_TAGS_LIMIT
    if (!Number.isInteger(limit) || limit < 1 || limit > POPULAR_TAGS_MAX)
      return yield* engineError(
        'invalid_usage',
        `o limite das tags populares vai de 1 a ${POPULAR_TAGS_MAX}`,
      )
    const { weights } = yield* Environment
    const tags = yield* (yield* Sqlite).read((db) => rankedTags(db, weights))
    return { tags: tags.slice(0, limit) }
  })

/** `popularTags`, from the cache of results when the data did not change
 * (#890). */
export const popularTags = (request: PopularTagsRequest = {}) =>
  cachedRead(
    'popularTags',
    request,
    { perViewer: false },
    computePopularTags(request),
  )
