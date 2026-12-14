import { Effect } from 'effect'
import { Run } from '../../runtime/Run.ts'
import type { Weights } from '../../runtime/Weights.ts'
import type { Connection, SqliteError } from '../../sqlite/Sqlite.ts'
import type { Candidate } from '../candidates.ts'
import {
  filmsJson,
  pass,
  type Constraint,
  type ConstraintModule,
} from '../constraints.ts'
import { resolveTags, type Tag } from '../tag-vocabulary.ts'
import { filmsOf, ownTagQueries } from './moods.ts'

// Só de uma tag [only_tag] (#587): "só enemies to lovers", "só heist". Only
// the film one of the tags of `onlyTags` backs stays, by the rules of the
// tag's bonus (`signals/tags.ts`): one of the film's own tags in the Tag
// Genome or MovieLens (`[mood] genome_own_tags`, `movielens_own_tags`), a
// Wikidata genre edge or an IMDb genre. A Tag do modelo removes from
// `[model_tags] min_removal`, as everywhere else (#390). It never relaxes:
// a short list says, in the Falta, which tag ran out. A name outside the
// vocabulary is a warning and keeps every film.

export interface OnlyTagRequest {
  /** The only tags the films may have, by English name or pt-BR label. */
  readonly onlyTags?: ReadonlyArray<string>
}

const marks = (items: ReadonlyArray<unknown>) => items.map(() => '?').join(',')

/** The queries of the films (among `within`, a JSON list, when given) one
 * of the Tags backs: "só de uma tag" and the list filters (#988) keep by
 * them. */
export const tagMembership = (
  tags: ReadonlyArray<Tag>,
  weights: Weights,
  within?: string,
): ReadonlyArray<readonly [string, ReadonlyArray<string | number>]> => {
  const among =
    within === undefined
      ? ''
      : ' AND +filme_id IN (SELECT value FROM json_each(?))'
  const at = within === undefined ? [] : [within]
  const names = [
    ...new Set(tags.flatMap((t) => [...t.genome, ...t.movielens, ...t.tmdb])),
  ]
  const genres = [...new Set(tags.flatMap((t) => t.genres))]
  const imdb = [...new Set(tags.flatMap((t) => t.imdbGenres))]
  const queries = [...ownTagQueries(names, within, weights)]
  if (genres.length > 0)
    queries.push([
      `SELECT filme_id FROM arestas WHERE predicado = 'genero' AND entidade_id IN (${marks(genres)})${among}`,
      [...genres, ...at],
    ])
  if (imdb.length > 0)
    queries.push([
      `SELECT filme_id FROM generos_imdb WHERE genero IN (${marks(imdb)})${among}`,
      [...imdb, ...at],
    ])
  return queries
}

/** The films among `films` one of the Tags backs. */
const kept = (
  db: Connection,
  tags: ReadonlyArray<Tag>,
  weights: Weights,
  films: ReadonlyMap<string, Candidate>,
): Effect.Effect<Set<string>, SqliteError> =>
  filmsOf(db, tagMembership(tags, weights, filmsJson(films)))

/** "só a tag heist", "só as tags heist ou time loop". */
export const onlyTagLabel = (names: ReadonlyArray<string>): string =>
  `só ${names.length === 1 ? 'a tag' : 'as tags'} ${names.join(' ou ')}`

const onlyTag = (names: ReadonlyArray<string>): Constraint => ({
  name: 'only_tag',
  toJson: () => ({ tags: [...names] }),
  stored: () => ({ name: 'only_tag', tags: [...names] }),
  result: () => ({}),
  evaluate: (context, films) =>
    Effect.gen(function* () {
      const resolved = yield* resolveTags(context.db, names)
      const run = yield* Run
      for (const warning of resolved.warnings) yield* run.warn(warning)
      if (resolved.tags.length === 0)
        return new Map([...films.keys()].map((id) => [id, pass()]))
      const keep = yield* kept(
        context.db,
        resolved.tags,
        context.weights,
        films,
      )
      return new Map(
        [...films.keys()]
          .filter((id) => keep.has(id))
          .map((id) => [id, pass()]),
      )
    }),
})

export const onlyTagModule: ConstraintModule<OnlyTagRequest> = {
  name: 'only_tag',
  read: (request) =>
    Effect.succeed(
      request.onlyTags && request.onlyTags.length > 0
        ? onlyTag([...new Set(request.onlyTags)])
        : undefined,
    ),
  label: (stored) =>
    onlyTagLabel(
      Array.isArray(stored['tags']) ? stored['tags'].map(String) : [],
    ),
}

/** How the Leitura do pedido labels the tags it read as the only ones. */

// Tag pedida [tag] (#587): "tipo enemies to lovers", "com a tag heist". The
// tags of `tags` pull the order (`signals/tags.ts`) and remove no film; this
// file only keeps them in the Session version's `context.constraints`, so a
// refazer asks for them again (`sessionRedoRequest`) and the Cartaz's top
// says them. Every film passes.

export interface TagRequest {
  /** Tags or subgenres of the tag vocabulary (`searchTags`), by English
   * name or pt-BR label: each pulls the film it backs. */
  readonly tags?: ReadonlyArray<string>
}

export const tagLabel = (names: ReadonlyArray<string>): string =>
  `${names.length === 1 ? 'tag' : 'tags'} ${names.join(', ')}`

const tag = (names: ReadonlyArray<string>): Constraint => ({
  name: 'tag',
  toJson: () => ({ tags: [...names] }),
  stored: () => ({ name: 'tag', tags: [...names] }),
  result: () => ({}),
  evaluate: (_context, films) =>
    Effect.succeed(new Map([...films.keys()].map((id) => [id, pass()]))),
})

export const tagModule: ConstraintModule<TagRequest> = {
  name: 'tag',
  read: (request) =>
    Effect.succeed(
      request.tags && request.tags.length > 0
        ? tag([...new Set(request.tags)])
        : undefined,
    ),
  label: (stored) =>
    tagLabel(Array.isArray(stored['tags']) ? stored['tags'].map(String) : []),
}

/** How the Leitura do pedido labels the tags it read. */
