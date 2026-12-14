import { Effect } from 'effect'
import {
  GENOME_MIN_RELEVANCE,
  MOVIELENS_TAG_MIN_USERS,
} from '../../evidence/ruler.ts'
import { searchKey } from '../../catalog/search-key.ts'
import { noGenomeSql } from '../data-guards.ts'
import { Run } from '../../runtime/Run.ts'
import type { Weights } from '../../runtime/Weights.ts'
import type { Connection, SqliteError } from '../../sqlite/Sqlite.ts'
import { text } from '../../sqlite/row.ts'
import {
  filmsJson,
  pass,
  type Constraint,
  type ConstraintModule,
  tagDrop,
} from '../constraints.ts'
import { resolveMoods, type Mood, readMoods } from '../moods.ts'
import type { Candidate } from '../candidates.ts'
import type { TagMinimums } from '../vetoes.ts'

// Só de um Clima [only_mood]: "só terror", "só comédia" (#444). Only the
// film of one of the Climas asked for this way stays. A Clima with IMDb
// genres (`imdb_genres` in moods.toml) keeps the film with one of them, and
// nothing else: its tags are left out, because "creepy" and "suspense" back
// many a thriller (Seven, The Silence of the Lambs), and its Wikidata genres
// too, which call Seven a horror film. A Clima with no IMDb genre keeps the
// film one of its tags backs as one of the film's own, as the Clima's bonus
// reads it (#439), a TMDB keyword on a film with no genome included (#1404). The Clima asked for pulls the order and never removes a
// film; this one only removes. A name outside `moods.toml` is a warning, as
// for the Clima, and so is a Clima of popularity (#387), which has nothing
// to keep by.

export interface OnlyMoodRequest {
  /** The only Climas the films may be of, by name. */
  readonly onlyMoods?: ReadonlyArray<string>
}

const marks = (items: ReadonlyArray<unknown>) => items.map(() => '?').join(',')

type Query = readonly [string, ReadonlyArray<string | number>]

const own = (alias: string, source: string, limit: number) =>
  `EXISTS (SELECT 1 FROM posicoes_das_tags p WHERE p.fonte = '${source}' AND p.filme_id = ${alias}.filme_id AND p.tag = ${alias}.tag AND p.posicao <= ${limit})`

/** The films whose TMDB keyword has the search key of one of `tags`, on a
 * film with no genome (#1404): a keyword is one of the film's own tags. */
const keywordQuery = (
  tags: ReadonlyArray<string>,
  among: string,
  params: ReadonlyArray<string>,
): Query => {
  const keys = [...new Set(tags.map(searchKey))]
  return [
    `SELECT filme_id FROM palavras_chave_tmdb k WHERE palavra IN (SELECT palavra FROM palavras_tmdb_no_catalogo WHERE chave IN (${marks(keys)}))${among} AND ${noGenomeSql('k.filme_id')}`,
    [...keys, ...params],
  ]
}

/** How a membership query reads `within`: `wide` (the Candidatos, many)
 * keeps the planner off the film's key and reads the Clima's genres and
 * tags; `few` (one Pessoa's films, #1085) looks each film up by its key. */
export type WithinSize = 'wide' | 'few'

/** A query of the ids of the films of one of the Climas (none of
 * popularity), with its parameters: the membership test of "Só de um Clima",
 * which the Galeria's Clima filter shares (#557). With `within`, a JSON array
 * of ids, only among those. */
export const moodMembership = (
  moods: ReadonlyArray<Mood>,
  weights: Weights,
  within?: string,
  size: WithinSize = 'wide',
): {
  readonly sql: string
  readonly params: ReadonlyArray<string | number>
} => {
  const genres = [...new Set(moods.flatMap((mood) => mood.imdbGenres))]
  const tags = [
    ...new Set(
      moods
        .filter((mood) => mood.imdbGenres.length === 0)
        .flatMap((mood) => mood.tags),
    ),
  ]
  const among =
    within === undefined
      ? ''
      : ` AND ${size === 'wide' ? '+' : ''}filme_id IN (SELECT value FROM json_each(?))`
  const withinParams = within === undefined ? [] : [within]
  const queries: Query[] = []
  if (genres.length > 0)
    queries.push([
      `SELECT filme_id FROM generos_imdb WHERE genero IN (${marks(genres)})${among}`,
      [...genres, ...withinParams],
    ])
  if (tags.length > 0)
    queries.push(
      [
        `SELECT filme_id FROM genoma g WHERE relevancia >= ? AND tag IN (${marks(tags)})${among} AND ${own('g', 'genoma', weights.mood.genome_own_tags)}`,
        [GENOME_MIN_RELEVANCE, ...tags, ...withinParams],
      ],
      [
        `SELECT filme_id FROM tags_movielens t WHERE usuarios >= ? AND tag IN (${marks(tags)})${among} AND ${own('t', 'tags_movielens', weights.mood.movielens_own_tags)}`,
        [MOVIELENS_TAG_MIN_USERS, ...tags, ...withinParams],
      ],
      [
        `SELECT filme_id FROM tags_do_modelo WHERE confianca >= ? AND tag IN (${marks(tags)})${among}`,
        [weights.model_tags.min_removal, ...tags, ...withinParams],
      ],
      keywordQuery(tags, among, withinParams),
    )
  if (queries.length === 0)
    return { sql: 'SELECT NULL AS filme_id WHERE 0', params: [] }
  return {
    sql: queries.map(([sql]) => sql).join(' UNION '),
    params: queries.flatMap(([, params]) => params),
  }
}

/** The queries for the films (among `within`, a JSON list, when given)
 * that one of `tags` backs as one of their own (#439), as a Tag do modelo
 * from `min_removal` or as a TMDB keyword on a film with no genome (#1404): what keeps a film in "só de um Clima", in "só
 * de uma tag" (#587) and in the list filters (#988). None without tags. */
export const ownTagQueries = (
  tags: ReadonlyArray<string>,
  within: string | undefined,
  weights: Weights,
): ReadonlyArray<Query> => {
  if (tags.length === 0) return []
  const among =
    within === undefined
      ? ''
      : ' AND +filme_id IN (SELECT value FROM json_each(?))'
  const at = within === undefined ? [] : [within]
  return [
    [
      `SELECT filme_id FROM genoma g WHERE relevancia >= ? AND tag IN (${marks(tags)})${among} AND ${own('g', 'genoma', weights.mood.genome_own_tags)}`,
      [GENOME_MIN_RELEVANCE, ...tags, ...at],
    ],
    [
      `SELECT filme_id FROM tags_movielens t WHERE usuarios >= ? AND tag IN (${marks(tags)})${among} AND ${own('t', 'tags_movielens', weights.mood.movielens_own_tags)}`,
      [MOVIELENS_TAG_MIN_USERS, ...tags, ...at],
    ],
    [
      `SELECT filme_id FROM tags_do_modelo WHERE confianca >= ? AND tag IN (${marks(tags)})${among}`,
      [weights.model_tags.min_removal, ...tags, ...at],
    ],
    keywordQuery(tags, among, at),
  ]
}

/** The films any of `queries` gives. */
export const filmsOf = (
  db: Connection,
  queries: ReadonlyArray<Query>,
): Effect.Effect<Set<string>, SqliteError> =>
  Effect.gen(function* () {
    const out = new Set<string>()
    for (const [sql, params] of queries)
      for (const row of yield* db.all(sql, ...params))
        out.add(text(row, 'filme_id'))
    return out
  })

/** The films among `within` (a JSON array of film IDs) of one of the
 * Climas; the Estatísticas count a Clima's films by it too (#618). */
export const moodFilms = (
  db: Connection,
  moods: ReadonlyArray<Mood>,
  weights: Weights,
  within: string,
  size: WithinSize = 'wide',
): Effect.Effect<Set<string>, SqliteError> =>
  Effect.gen(function* () {
    const { sql, params } = moodMembership(moods, weights, within, size)
    const rows = yield* db.all(sql, ...params)
    return new Set(rows.map((row) => text(row, 'filme_id')))
  })

/** "só assustador", "só pra rir ou romântico". */
export const onlyMoodLabel = (names: ReadonlyArray<string>): string =>
  `só ${names.join(' ou ')}`

const onlyMood = (names: ReadonlyArray<string>): Constraint => ({
  name: 'only_mood',
  toJson: () => ({ moods: [...names] }),
  stored: () => ({ name: 'only_mood', moods: [...names] }),
  result: () => ({}),
  evaluate: (context, films) =>
    Effect.gen(function* () {
      const resolved = yield* resolveMoods(names)
      const run = yield* Run
      for (const warning of resolved.warnings) yield* run.warn(warning)
      for (const mood of resolved.moods.filter((m) => m.popularity !== null))
        yield* run.warn(
          `o Clima '${mood.name}' só puxa a ordem e não tira filme.`,
        )
      const moods = resolved.moods.filter((m) => m.popularity === null)
      if (moods.length === 0)
        return new Map([...films.keys()].map((id) => [id, pass()]))
      const keep = yield* moodFilms(
        context.db,
        moods,
        context.weights,
        filmsJson(films),
      )
      return new Map(
        [...films.keys()]
          .filter((id) => keep.has(id))
          .map((id) => [id, pass()]),
      )
    }),
})

export const onlyMoodModule: ConstraintModule<OnlyMoodRequest> = {
  name: 'only_mood',
  read: (request) =>
    Effect.succeed(
      request.onlyMoods && request.onlyMoods.length > 0
        ? onlyMood([...new Set(request.onlyMoods)])
        : undefined,
    ),
  label: (stored) =>
    onlyMoodLabel(
      Array.isArray(stored['moods']) ? stored['moods'].map(String) : [],
    ),
}

/** How the Leitura do pedido labels the Climas it read as the only ones. */

// Nada de um Clima [no_mood]: "nada de terror", "sem comédia" (#272). The
// film of a Clima the Dono turned away is out: one of the Clima's Wikidata
// genres (the `genero` edges, as the Clima's bonus reads them), or one of
// its tags with the `[tag_vetoes]` minimums (relevance in the Tag Genome or
// users in MovieLens' tags.csv, or a Tag do modelo's confidence, #390), the
// same as a Veto by group. The Clima
// asked for pulls the order and never removes a film; this one only
// removes. A name outside `moods.toml` is a warning, as for the Clima, and
// so is a Clima of popularity (#387), which has nothing to remove by.

export interface NoMoodRequest {
  /** The Climas turned away, by name. */
  readonly noMoods?: ReadonlyArray<string>
}

/** The films among `films` with one of the Climas' genres or tags, each
 * with the first tag (or the genre's label) that marks it. */
const marked = (
  db: Connection,
  moods: ReadonlyArray<Mood>,
  minimums: TagMinimums,
  films: ReadonlyMap<string, Candidate>,
): Effect.Effect<Map<string, string>, SqliteError> =>
  Effect.gen(function* () {
    const tags = [...new Set(moods.flatMap((mood) => mood.tags))]
    const genres = [...new Set(moods.flatMap((mood) => mood.genres))]
    const within = filmsJson(films)
    const queries: Array<[string, ReadonlyArray<string | number>]> = [
      [
        `SELECT filme_id, tag FROM genoma WHERE relevancia >= ? AND tag IN (${marks(tags)}) AND +filme_id IN (SELECT value FROM json_each(?)) ORDER BY relevancia DESC, tag`,
        [minimums.tag_vetoes.min_relevance, ...tags, within],
      ],
      [
        `SELECT filme_id, tag FROM tags_movielens WHERE usuarios >= ? AND tag IN (${marks(tags)}) AND +filme_id IN (SELECT value FROM json_each(?)) ORDER BY usuarios DESC, tag`,
        [minimums.tag_vetoes.min_users, ...tags, within],
      ],
      [
        `SELECT filme_id, tag FROM tags_do_modelo WHERE confianca >= ? AND tag IN (${marks(tags)}) AND +filme_id IN (SELECT value FROM json_each(?)) ORDER BY confianca DESC, tag`,
        [minimums.model_tags.min_removal, ...tags, within],
      ],
      [
        `SELECT a.filme_id, coalesce(e.rotulo, a.entidade_id) AS tag FROM arestas a LEFT JOIN entidades e ON e.id = a.entidade_id WHERE a.predicado = 'genero' AND a.entidade_id IN (${marks(genres)}) AND +a.filme_id IN (SELECT value FROM json_each(?)) ORDER BY tag`,
        [...genres, within],
      ],
    ]
    const out = new Map<string, string>()
    for (const [sql, params] of queries)
      for (const row of yield* db.all(sql, ...params))
        if (!out.has(text(row, 'filme_id')))
          out.set(text(row, 'filme_id'), text(row, 'tag'))
    return out
  })

/** A Clima of popularity has no tags or genres to remove by (#387): it
 * stays out of the Restrição, and the warning names its opposite. */
const popularityWarning = (
  mood: Mood,
  vocabulary: ReadonlyArray<Mood>,
): string => {
  const opposite = vocabulary.find(
    (m) => m.popularity !== null && m.popularity !== mood.popularity,
  )
  return (
    `o Clima '${mood.name}' só puxa a ordem e não tira filme` +
    (opposite ? `; peça o Clima ${opposite.name}.` : '.')
  )
}

/** "nada assustador", "nada leve nem tenso". */
export const noMoodLabel = (names: ReadonlyArray<string>): string =>
  `nada ${names.join(' nem ')}`

const noMood = (names: ReadonlyArray<string>): Constraint => ({
  name: 'no_mood',
  byTag: true,
  toJson: () => ({ moods: [...names] }),
  stored: () => ({ name: 'no_mood', moods: [...names] }),
  result: () => ({}),
  evaluate: (context, films) =>
    Effect.gen(function* () {
      const resolved = yield* resolveMoods(names)
      const run = yield* Run
      for (const warning of resolved.warnings) yield* run.warn(warning)
      const vocabulary = yield* readMoods
      for (const mood of resolved.moods.filter((m) => m.popularity !== null))
        yield* run.warn(popularityWarning(mood, vocabulary))
      const moods = resolved.moods.filter((m) => m.popularity === null)
      const out =
        moods.length === 0
          ? new Map<string, string>()
          : yield* marked(context.db, moods, context.weights, films)
      return new Map(
        [...films.keys()].map((id) => {
          const tag = out.get(id)
          return [id, tag === undefined ? pass() : tagDrop(tag)]
        }),
      )
    }),
})

export const noMoodModule: ConstraintModule<NoMoodRequest> = {
  name: 'no_mood',
  read: (request) =>
    Effect.succeed(
      request.noMoods && request.noMoods.length > 0
        ? noMood([...new Set(request.noMoods)])
        : undefined,
    ),
  label: (stored) =>
    noMoodLabel(
      Array.isArray(stored['moods']) ? stored['moods'].map(String) : [],
    ),
}

/** How the Leitura do pedido labels the Climas it read as turned away. */
