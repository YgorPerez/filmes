import { Effect, Schema } from 'effect'
import { WIKIDATA_GENRE } from '../catalog/title.ts'
import {
  Environment,
  engineError,
  type EngineError,
  type Weights,
} from '../runtime/EngineError.ts'
import { text, targetOf } from '../sqlite/row.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import { entryFilms, isTmdbEntry } from '../catalog/tmdb-choices.ts'
import type { TagRemoval } from './constraints.ts'
import { readShowStates } from '../episodes/show-states.ts'
import type { DataStore } from '../data/DataStore.ts'
import { displayTitlesOf } from '../catalog/title.ts'

// The Presentes' Vetos: they remove films from the Candidates before any ordering (`recomendacao/vetos.py`).
//
// A Veto to an entity removes every film linked to it by some edge (genre, director, actor...); a Veto to a film
// removes that film. A Veto to a genre also removes the films of its subgenres, down Wikidata's P279
// (`subclasses_wikidata`), and the films whose IMDb genre is the equivalent of the vetoed genre or of one of those
// subgenres.
//
// A Veto to a tag group (a table of `tag_vetoes.toml`) removes the film with one of the group's IMDb genres and one
// of its tags at the `[tag_vetoes]` minimum, in the Tag Genome or in MovieLens' tags.csv. That path is "tags".
//
// Each film removed counts in the first path that took it, in this order: direct, subgenres, IMDb genre.
//
// A Veto to a genre the request's Climas ask for ("nunca vê romance" with the Clima romântico) is contradicted by
// the request: it stays in the Pessoa's file but removes nothing in this recommendation, and the caller warns about
// it (decision of the Dono of 2026-11-29, #436).
//
// A show a Presente left (Larguei, #4190) goes out here too, as a Veto on that show alone would take it: whatever the
// Restrições and the Clima ask. One she paused stays.

export interface TagGroup {
  /** How it reads, in Portuguese ("comédia boba"). */
  readonly label: string
  /** Empty: any genre. */
  readonly imdbGenres: ReadonlyArray<string>
  readonly tags: ReadonlyArray<string>
}

const TagVetoesToml = Schema.Record(
  Schema.String,
  Schema.Struct({
    label: Schema.String,
    imdb_genres: Schema.optionalKey(Schema.Array(Schema.String)),
    tags: Schema.Array(Schema.String),
  }),
)

/** The tag groups of `tag_vetoes.toml`, by key. */
export const readTagGroups: Effect.Effect<
  ReadonlyMap<string, TagGroup>,
  EngineError,
  Environment
> = Effect.gen(function* () {
  const table = yield* (yield* Environment).readConfig(
    'tag_vetoes',
    TagVetoesToml,
  )
  return new Map(
    Object.entries(table).map(([key, group]) => [
      key,
      {
        label: group.label,
        imdbGenres: group.imdb_genres ?? [],
        tags: group.tags,
      },
    ]),
  )
})

/** A Veto target that is neither a film (tt...) nor an entity (Q..., or
 * TMDB's id) is a tag group's key. */
export const isTagGroup = (target: string): boolean =>
  !(target.startsWith('tt') || target.startsWith('Q') || isTmdbEntry(target))

export type VetoPath = 'direct' | 'subgenres' | 'imdbGenre' | 'tags'

/** A Veto that removed at least one Candidate. */
export interface VetoReport {
  readonly person: string
  readonly text: string
  readonly target: string
  readonly label: string
  readonly filmsRemoved: number
  readonly byPath: Readonly<Partial<Record<VetoPath, number>>>
}

const marks = (values: ReadonlyArray<unknown>): string =>
  values.map(() => '?').join(', ')

/** The one column of every row, as a set. */
const column = (
  db: Connection,
  name: string,
  sql: string,
  params: ReadonlyArray<string | number>,
): Effect.Effect<Set<string>, SqliteError> =>
  Effect.map(
    db.all(sql, ...params),
    (rows) => new Set(rows.map((row) => text(row, name))),
  )

const BELOW = `
    WITH RECURSIVE abaixo(item) AS (
        SELECT item FROM subclasses_wikidata WHERE classe = ?
        UNION
        SELECT s.item FROM subclasses_wikidata s JOIN abaixo a ON s.classe = a.item
    )
    SELECT item FROM abaixo
`

type Paths = ReadonlyArray<readonly [VetoPath, ReadonlySet<string>]>

/** The films a query may return: all, or only those in a JSON list of ids
 * (the Candidates), so SQL leaves the rest of the catalog out.
 *
 * `test` keeps SQLite on the query's own index (tag, entity) and checks the
 * list per row: the unary `+` stops it from walking the list instead, which
 * on `genoma` is 7× slower. `walk` lets it walk the list, for `generos_imdb`,
 * which has no index on the genre. With a `few` films (#3963) every query
 * walks the list, and `by`, before the tag or the entity, is the `+` that
 * keeps SQLite off their index. */
interface Scope {
  readonly by: '' | '+'
  readonly test: string
  readonly walk: string
  readonly params: ReadonlyArray<string>
}

const scopeOf = (within: string | undefined, few = false): Scope => {
  if (within === undefined) return { by: '', test: '', walk: '', params: [] }
  const walk = ' AND filme_id IN (SELECT value FROM json_each(?))'
  return {
    by: few ? '+' : '',
    test: few ? walk : ' AND +filme_id IN (SELECT value FROM json_each(?))',
    walk,
    params: [within],
  }
}

/** The films of a Veto to a film or an entity, by path, among `scope`. */
const entityPaths = (
  db: Connection,
  target: string,
  scope: Scope,
): Effect.Effect<Paths, SqliteError> =>
  Effect.gen(function* () {
    const direct = yield* column(
      db,
      'filme_id',
      `SELECT filme_id FROM arestas WHERE ${scope.by}entidade_id = ?${scope.test}`,
      [target, ...scope.params],
    )
    const subgenres = yield* column(db, 'item', BELOW, [target])
    const ofSubgenres = yield* column(
      db,
      'filme_id',
      `SELECT filme_id FROM arestas WHERE predicado = 'genero' AND ${scope.by}entidade_id IN (${marks([...subgenres])})${scope.test}`,
      [...subgenres, ...scope.params],
    )
    const imdb = [...WIKIDATA_GENRE]
      .filter(([, qid]) => qid === target || subgenres.has(qid))
      .map(([genre]) => genre)
    const ofImdbGenre = yield* column(
      db,
      'filme_id',
      `SELECT filme_id FROM generos_imdb WHERE genero IN (${marks(imdb)})${scope.walk}`,
      [...imdb, ...scope.params],
    )
    return [
      ['direct', new Set([target, ...direct])],
      ['subgenres', ofSubgenres],
      ['imdbGenre', ofImdbGenre],
    ] as const
  })

/** The same, with the films of the `entries` only TMDB has already read. */
const targetPaths = (
  db: Connection,
  target: string,
  entries: ReadonlyMap<string, ReadonlySet<string>>,
  scope: Scope,
): Effect.Effect<Paths, SqliteError> =>
  isTmdbEntry(target)
    ? Effect.succeed([['direct', entries.get(target) ?? new Set()]])
    : entityPaths(db, target, scope)

/** The minimums for a tag to remove a film: `[tag_vetoes]`, and
 * `[model_tags] min_removal` for a Tag do modelo (#390). */
export type TagMinimums = Pick<Weights, 'tag_vetoes' | 'model_tags'>

/** The films a tag group takes: an IMDb genre of the group and a tag at
 * the minimums, each with the first tag found (#537). `key` is the group's
 * English key. `within`, a JSON list of film ids, limits the answer to
 * those films, a `few` or most of the Catálogo. */
export const taggedByGroup = (
  db: Connection,
  key: string,
  minimums: TagMinimums,
  within?: string,
  few = false,
): Effect.Effect<Map<string, string>, EngineError | SqliteError, Environment> =>
  Effect.gen(function* () {
    const group = (yield* readTagGroups).get(key)
    if (group === undefined) {
      return yield* engineError(
        'invalid_config',
        `grupo '${key}', que não está em config/tag_vetoes.toml`,
      )
    }
    const tags = group.tags.map((tag) => tag.toLowerCase())
    const scope = scopeOf(within, few)
    const marked = new Map<string, string>()
    for (const [table, measure, minimum] of [
      ['genoma', 'relevancia', minimums.tag_vetoes.min_relevance],
      ['tags_movielens', 'usuarios', minimums.tag_vetoes.min_users],
      ['tags_do_modelo', 'confianca', minimums.model_tags.min_removal],
    ] as const)
      for (const row of yield* db.all(
        `SELECT filme_id, tag FROM ${table} WHERE ${measure} >= ? AND ${scope.by}tag IN (${marks(tags)})${scope.test} ORDER BY filme_id, ${measure} DESC, tag`,
        minimum,
        ...tags,
        ...scope.params,
      ))
        if (!marked.has(text(row, 'filme_id')))
          marked.set(text(row, 'filme_id'), text(row, 'tag'))
    if (group.imdbGenres.length === 0) return marked
    const ofGenre = yield* column(
      db,
      'filme_id',
      `SELECT filme_id FROM generos_imdb WHERE genero IN (${marks(group.imdbGenres)})${scope.walk}`,
      [...group.imdbGenres, ...scope.params],
    )
    return new Map([...marked].filter(([film]) => ofGenre.has(film)))
  })

/** A Veto the request contradicts, which removed nothing. */
interface LiftedVeto {
  readonly person: string
  readonly text: string
  readonly target: string
}

/** The Candidates a Veto's paths remove, each counted on the first path
 * that reaches it. */
const removedBy = (paths: Paths, candidates: ReadonlyMap<string, unknown>) => {
  const byPath: Partial<Record<VetoPath, number>> = {}
  const removed = new Set<string>()
  for (const [path, films] of paths) {
    const added = [...films].filter(
      (film) => candidates.has(film) && !removed.has(film),
    )
    byPath[path] = added.length
    for (const film of added) removed.add(film)
  }
  return { byPath, removed }
}

/** The Vetos by what becomes of them: those that act, those `lifted`, and
 * those with a target this version does not know. One saved by a newer version
 * and read after a rollback, or of a group that left the file, must not refuse
 * her every Recomendação (#3808). */
const sortVetoes = (
  rows: ReadonlyArray<Parameters<typeof text>[0]>,
  groups: ReadonlyMap<string, unknown>,
  lifted: ReadonlySet<string>,
) => {
  const vetoes = rows.map((row) => ({
    person: text(row, 'pessoa'),
    text: text(row, 'texto'),
    target: targetOf(text(row, 'alvo')),
    label: text(row, 'rotulo'),
  }))
  const sorted = Map.groupBy(vetoes, ({ target }) => {
    if (isTagGroup(target) && !groups.has(target)) return 'unknown'
    return lifted.has(target) ? 'lifted' : 'acting'
  })
  const plain = (which: 'unknown' | 'lifted'): LiftedVeto[] =>
    (sorted.get(which) ?? []).map(({ person, text, target }) => ({
      person,
      text,
      target,
    }))
  return {
    acting: sorted.get('acting') ?? [],
    lifted: plain('lifted'),
    unknown: plain('unknown'),
  }
}

/** What a Larguei says where a Veto's text goes. */
export const LEFT_TEXT = 'Larguei'

/** Whether the Candidates are films, which no one leaves: a list never mixes the kinds (#512), so its first one says it. */
const areFilms = (candidates: ReadonlyMap<string, unknown>) => {
  const [first] = candidates.values()
  return (
    typeof first === 'object' &&
    first !== null &&
    'kind' in first &&
    first.kind === 'film'
  )
}

/** The shows the Presentes left, each as a Veto on it, among the Candidates. */
const leftShows = Effect.fnUntraced(function* (
  db: Connection,
  attendees: ReadonlyArray<string>,
  candidates: ReadonlyMap<string, unknown>,
) {
  if (areFilms(candidates)) return []
  const { idsOf } = db.releases()
  const left: { person: string; target: string }[] = []
  for (const person of attendees)
    for (const { show, state } of yield* readShowStates(person))
      if (state === 'left')
        for (const target of idsOf(show))
          if (candidates.has(target)) left.push({ person, target })
  const titles = yield* displayTitlesOf(
    db,
    left.map(({ target }) => target),
  )
  return left.map(({ person, target }): VetoReport => ({
    person,
    text: LEFT_TEXT,
    target,
    label: titles.get(target) ?? target,
    filmsRemoved: 1,
    byPath: { direct: 1 },
  }))
})

/** The Candidates left after the Presentes' Vetos, the Vetos that removed
 * something, and the ones `lifted` (the genres of the Climas asked for)
 * kept from acting. `few` says the Candidates are the titles of a screen. */
export const applyVetoes = <A>(
  db: Connection,
  attendees: ReadonlyArray<string>,
  candidates: ReadonlyMap<string, A>,
  minimums: TagMinimums,
  lifted: ReadonlySet<string> = new Set(),
  few = false,
): Effect.Effect<
  {
    readonly remaining: ReadonlyMap<string, A>
    readonly acted: ReadonlyArray<VetoReport>
    readonly lifted: ReadonlyArray<LiftedVeto>
    /** The Vetos whose target this version does not know. */
    readonly unknown: ReadonlyArray<LiftedVeto>
    /** Film → the tag of the Veto by tag group that removed it (#537). */
    readonly removedByTag: ReadonlyMap<string, TagRemoval>
  },
  EngineError | SqliteError,
  Environment | DataStore
> =>
  Effect.gen(function* () {
    if (attendees.length === 0)
      return {
        remaining: candidates,
        acted: [],
        lifted: [],
        unknown: [],
        removedByTag: new Map(),
      }
    const vetoes = yield* db.all(
      `SELECT pessoa, texto, alvo, rotulo FROM vetos WHERE pessoa IN (${marks(attendees)}) ORDER BY pessoa, data, fato_id`,
      ...attendees,
    )
    const remaining = new Map(candidates)
    const acted: VetoReport[] = []
    const removedByTag = new Map<string, TagRemoval>()
    const sorted = sortVetoes(vetoes, yield* readTagGroups, lifted)
    // Only the Candidates can be removed, so SQL looks at no other film.
    const within = JSON.stringify([...candidates.keys()])
    // Those only TMDB has, by their credits and their match (#3820).
    const entries = yield* entryFilms(
      db,
      vetoes.map((veto) => text(veto, 'alvo')),
    )
    for (const veto of sorted.acting) {
      const { target } = veto
      const tagged = isTagGroup(target)
        ? yield* taggedByGroup(db, target, minimums, within, few)
        : new Map<string, string>()
      const paths: Paths = isTagGroup(target)
        ? [['tags', new Set(tagged.keys())]]
        : yield* targetPaths(db, target, entries, scopeOf(within, few))
      const { byPath, removed } = removedBy(paths, candidates)
      for (const film of removed) {
        remaining.delete(film)
        const tag = tagged.get(film)
        if (tag !== undefined)
          removedByTag.set(film, { constraint: 'veto', tag })
      }
      if (removed.size > 0)
        acted.push({
          ...veto,
          filmsRemoved: removed.size,
          byPath,
        })
    }
    const left = yield* leftShows(db, attendees, candidates)
    for (const { target } of left) remaining.delete(target)
    acted.push(...left)
    return {
      remaining,
      acted,
      lifted: sorted.lifted,
      unknown: sorted.unknown,
      removedByTag,
    }
  })
