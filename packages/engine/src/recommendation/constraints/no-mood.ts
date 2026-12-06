// Nada de um Clima [no_mood]: "nada de terror", "sem comédia" (#272). The
// film of a Clima the Dono turned away is out: one of the Clima's Wikidata
// genres (the `genero` edges, as the Clima's bonus reads them), or one of
// its tags with the `[tag_vetoes]` minimums (relevance in the Tag Genome or
// users in MovieLens' tags.csv, or a Tag do modelo's confidence, #390), the
// same as a Veto by group. The Clima
// asked for pulls the order and never removes a film; this one only
// removes. A name outside `moods.toml` is a warning, as for the Clima, and
// so is a Clima of popularity (#387), which has nothing to remove by.

import { Effect } from 'effect'
import { Run } from '../../runtime/Run.ts'
import type { Connection, SqliteError } from '../../sqlite/Sqlite.ts'
import {
  filmsJson,
  pass,
  tagDrop,
  type Constraint,
  type ConstraintModule,
} from '../constraints.ts'
import type { Candidate } from '../candidates.ts'
import { readMoods, resolveMoods, type Mood } from '../moods.ts'
import type { TagMinimums } from '../vetoes.ts'
import { text } from '../../sqlite/row.ts'

export interface NoMoodRequest {
  /** The Climas turned away, by name. */
  readonly noMoods?: ReadonlyArray<string>
}

const marks = (items: ReadonlyArray<unknown>) => items.map(() => '?').join(',')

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
const labelOf = (names: ReadonlyArray<string>): string =>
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
    labelOf(Array.isArray(stored['moods']) ? stored['moods'].map(String) : []),
}

/** How the Leitura do pedido labels the Climas it read as turned away. */
export const noMoodLabel = labelOf
