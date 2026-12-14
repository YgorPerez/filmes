import { Effect, Schema } from 'effect'
import {
  pass,
  tagDrop,
  type Constraint,
  type ConstraintModule,
  type ConstraintName,
  filmsJson,
  type Verdict,
} from '../constraints.ts'
import { taggedByGroup } from '../vetoes.ts'
import { makeEvidence } from '../../evidence/Evidence.ts'
import { guessStrength } from '../../evidence/ruler.ts'
import { Environment } from '../../runtime/Environment.ts'
import type { Weights } from '../../runtime/Weights.ts'
import { text } from '../../sqlite/row.ts'
import type { SQLInputValue } from 'node:sqlite'
import type { Connection, SqliteError } from '../../sqlite/Sqlite.ts'

// Nada lento [no_slow]: only when the Dono asks, the slow-paced film is out
// (`restricoes/sem_lento.py`, #57). The list is the `slow` group of
// `tag_vetoes.toml`, with the `[tag_vetoes]` minimums: relevance in the Tag
// Genome or users in MovieLens' tags.csv. The same group is a Veto target.

export interface NoSlowRequest {
  /** `--sem-lento`. */
  readonly noSlow?: boolean
}

/** The Restrição `name` that takes out the films the tag group `group` of
 * `tag_vetoes.toml` marks, in any genre (also Nada violento's, #539). */
const tagGroupConstraint = (
  name: ConstraintName,
  group: string,
): Constraint => ({
  name,
  byTag: true,
  toJson: () => ({}),
  stored: () => ({ name }),
  result: () => ({}),
  evaluate: (context, films) =>
    Effect.gen(function* () {
      const marked = yield* taggedByGroup(context.db, group, context.weights)
      return new Map(
        [...films.keys()].map((id) => {
          const tag = marked.get(id)
          return [id, tag === undefined ? pass() : tagDrop(tag)]
        }),
      )
    }),
})

const noSlow = tagGroupConstraint('no_slow', 'slow')

export const noSlowModule: ConstraintModule<NoSlowRequest> = {
  name: 'no_slow',
  read: (request) => Effect.succeed(request.noSlow ? noSlow : undefined),
  label: () => 'nada lento',
}

// Nada violento [no_violence]: only when the Dono asks, the violent film is
// out (#539). The list is the `violent` group of `tag_vetoes.toml`, with the
// `[tag_vetoes]` minimums, as Nada lento's. The same group is a Veto target.

export interface NoViolenceRequest {
  /** "nada violento", "sem tiroteio". */
  readonly noViolence?: boolean
}

const noViolence = tagGroupConstraint('no_violence', 'violent')

export const noViolenceModule: ConstraintModule<NoViolenceRequest> = {
  name: 'no_violence',
  read: (request) =>
    Effect.succeed(request.noViolence ? noViolence : undefined),
  label: () => 'nada violento',
}

// Nada triste [no_sad]: only when the Dono asks, the sad or heavy-themed
// film is out (`restricoes/sem_tristeza.py`). Two signals, with the lists in
// `sadness.toml` and the minimums in `[no_sad]` of `weights.toml`:
//
// - sad: a sadness tag ("sad", "bleak"...) in MovieLens' tags.csv or in the
//   Tag Genome;
// - heavy theme: a heavy-theme tag ("massacre", "suicide"...) in the same two
//   tables, or a Wikidata item (Holocaust, suicide...) as `tema` or
//   `baseado_em`.
//
// A film with no signal passes. A missing tag does not prove the film is
// light, so the line of a film that passes is a guess.

export interface NoSadRequest {
  /** `--sem-tristeza`. */
  readonly noSad?: boolean
}

/** In this order: a film with both signals counts in the first. */
const SIGNALS = ['sad', 'heavy_theme'] as const
type SadSignal = (typeof SIGNALS)[number]

const SignalList = Schema.Struct({
  tags: Schema.optionalKey(Schema.Array(Schema.String)),
  wikidata: Schema.optionalKey(Schema.Array(Schema.String)),
})
const SadnessToml = Schema.Struct({
  sad: SignalList,
  heavy_theme: SignalList,
})

const MIN_USERS: Record<SadSignal, keyof Weights['no_sad']> = {
  sad: 'min_users_sad',
  heavy_theme: 'min_users_heavy_theme',
}

const marks = (items: ReadonlyArray<unknown>) => items.map(() => '?').join(',')

/** The films one signal marks, each with the tag (or the Wikidata
 * item's label) that marks it, in Python's query order. These stay
 * catalog-wide: the tag and entity indexes keep them to a few thousand rows,
 * and filtering them to a 14k-id `json_each` cost more than it saved
 * (#129). */
const marked = (
  db: Connection,
  list: typeof SignalList.Type,
  minimums: Weights['no_sad'],
  signal: SadSignal,
): Effect.Effect<Array<readonly [string, string]>, SqliteError> => {
  const tags = (list.tags ?? []).map((tag) => tag.toLowerCase())
  const items = list.wikidata ?? []
  const queries: Array<[string, SQLInputValue[]]> = [
    [
      `SELECT filme_id, tag FROM tags_movielens WHERE tag IN (${marks(tags)}) AND usuarios >= ?
         ORDER BY usuarios DESC, tag`,
      [...tags, minimums[MIN_USERS[signal]]],
    ],
    [
      `SELECT filme_id, tag FROM genoma WHERE tag IN (${marks(tags)}) AND relevancia >= ?
         ORDER BY relevancia DESC, tag`,
      [...tags, minimums.min_relevance],
    ],
  ]
  if (items.length > 0)
    queries.push([
      `SELECT a.filme_id, coalesce(e.rotulo, a.entidade_id) AS tag
         FROM arestas a LEFT JOIN entidades e ON e.id = a.entidade_id
         WHERE a.predicado IN ('tema', 'baseado_em')
         AND a.entidade_id IN (${marks(items)})
         ORDER BY tag`,
      [...items],
    ])
  return Effect.forEach(queries, ([sql, params]) =>
    db.all(sql, ...params),
  ).pipe(
    Effect.map((results) =>
      results
        .flat()
        .map((row) => [text(row, 'filme_id'), text(row, 'tag')] as const),
    ),
  )
}

const passes = (filmId: string, hasTags: boolean) =>
  pass([
    makeEvidence({
      person: null,
      filmId,
      text: hasTags
        ? 'nada triste: nenhuma tag de tristeza ou de tema pesado no MovieLens, nenhum tema pesado no Wikidata'
        : 'nada triste: o filme não tem tags no MovieLens, e o Wikidata não dá tema pesado',
      source: null,
      date: null,
      strength: guessStrength(),
      kind: 'guess',
      factId: null,
      base: 0,
    }),
  ])

const noSad: Constraint = {
  name: 'no_sad',
  byTag: true,
  toJson: () => ({}),
  stored: () => ({ name: 'no_sad' }),
  /** The films removed by signal. */
  result: (drops) => ({
    bySignal: Object.fromEntries(
      SIGNALS.map((signal) => [signal, drops.get(signal) ?? 0]),
    ),
  }),
  evaluate: (context, films) =>
    Effect.gen(function* () {
      const lists = yield* (yield* Environment).readConfig(
        'sadness',
        SadnessToml,
      )
      const found = new Map<string, readonly [SadSignal, string]>()
      for (const signal of SIGNALS)
        for (const [filmId, tag] of yield* marked(
          context.db,
          lists[signal],
          context.weights.no_sad,
          signal,
        ))
          if (films.has(filmId) && !found.has(filmId))
            found.set(filmId, [signal, tag])
      // Whether the film has any tag: two lookups on the `(filme_id, tag)`
      // index per film, instead of the catalog-wide UNION.
      const tagged = yield* context.db.all(
        `SELECT value AS filme_id FROM json_each(?)
           WHERE EXISTS (SELECT 1 FROM tags_movielens WHERE filme_id = value)
              OR EXISTS (SELECT 1 FROM genoma WHERE filme_id = value)`,
        filmsJson(films),
      )
      const withTags = new Set(tagged.map((row) => text(row, 'filme_id')))
      return new Map<string, Verdict>(
        [...films.keys()].map((filmId) => {
          const signal = found.get(filmId)
          return [
            filmId,
            signal === undefined
              ? passes(filmId, withTags.has(filmId))
              : tagDrop(signal[1], signal[0]),
          ]
        }),
      )
    }),
}

export const noSadModule: ConstraintModule<NoSadRequest> = {
  name: 'no_sad',
  read: (request) => Effect.succeed(request.noSad ? noSad : undefined),
  label: () => 'nada triste',
}
