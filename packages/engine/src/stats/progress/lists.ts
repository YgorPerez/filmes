// The official lists of the progress (#617): each curated list of
// `config/curated_lists.toml` and the winners of each award of
// `config/awards.toml`, seen against the Catalog's films on them. A film
// with a festival's top prize, won or nominated, competed there too (#411).

import { Effect } from 'effect'
import {
  type Connection,
  type SqliteError,
  Sqlite,
} from '../../sqlite/Sqlite.ts'
import { text } from '../../sqlite/row.ts'
import { withProgress, type ProgressFilm } from './catalog.ts'
import type { FilmSet } from '../film-set.ts'
import { casefold } from '../../compat/text.ts'
import type { DataStore } from '../../data/DataStore.ts'
import { readPersonBySlug } from '../../people/people.ts'
import { AccountAccess } from '../../runtime/AccountAccess.ts'
import { engineError, type EngineError } from '../../runtime/EngineError.ts'
import type { Environment } from '../../runtime/Environment.ts'
import {
  readFilmList,
  readFilmLists,
  type FilmList,
} from '../../social/FilmList.ts'
import { visibilityFor, type SocialItem } from '../../social/visibility.ts'

/** A list of the config: its films in the Catalog and how many she saw. */
interface ProgressList {
  /** The list's or the award's QID. */
  readonly key: string
  readonly label: string
  readonly seen: number
  readonly total: number
  readonly titles: readonly ProgressFilm[]
}

/** The configs the progress reads, as `curated_lists` and `awards`. */
export interface ProgressConfig {
  readonly curatedLists: Readonly<
    Record<string, { readonly label: string; readonly top_prize?: string }>
  >
  readonly awards: Readonly<Record<string, { readonly win: string }>>
}

/** A list key, an edge predicate and the entity the edge points to. */
type Target = readonly [key: string, predicate: string, entity: string]

const FILMS = `
WITH alvo AS (
  SELECT json_extract(value, '$[0]') AS chave,
         json_extract(value, '$[1]') AS predicado,
         json_extract(value, '$[2]') AS entidade
  FROM json_each(?1)
)
SELECT DISTINCT alvo.chave, a.filme_id
FROM alvo
JOIN arestas a ON a.predicado = alvo.predicado AND a.entidade_id = alvo.entidade
JOIN filmes f ON f.id = a.filme_id
ORDER BY alvo.chave, a.filme_id
`

/** Each label's list with its counts, in the order of `labels`; a list
 * without a film in the Catalog is out. */
const counted = (
  db: Connection,
  set: FilmSet,
  labels: ReadonlyArray<readonly [string, string]>,
  targets: ReadonlyArray<Target>,
  maxFilms: number,
): Effect.Effect<ReadonlyArray<ProgressList>, SqliteError> =>
  Effect.gen(function* () {
    const rows = yield* db.all(FILMS, JSON.stringify(targets))
    const byKey = Map.groupBy(rows, (row) => text(row, 'chave'))
    const groups = labels.flatMap(([key, label]) => {
      const films = byKey.get(key)?.map((row) => text(row, 'filme_id'))
      return films === undefined ? [] : [{ item: { key, label }, films }]
    })
    return yield* withProgress(db, set, groups, maxFilms)
  })

const listTargets = (
  key: string,
  topPrize: string | undefined,
): ReadonlyArray<Target> => [
  [key, 'colecao', key],
  [key, 'competicao', key],
  ...(topPrize === undefined
    ? []
    : ([
        [key, 'premio', topPrize],
        [key, 'indicacao', topPrize],
      ] as const)),
]

/** The curated lists. */
export const curatedListsProgress = (
  db: Connection,
  set: FilmSet,
  config: ProgressConfig,
  maxFilms: number,
) => {
  const lists = Object.entries(config.curatedLists)
  return counted(
    db,
    set,
    lists.map(([key, list]) => [key, list.label]),
    lists.flatMap(([key, list]) => listTargets(key, list.top_prize)),
    maxFilms,
  )
}

/** The winners of each award; a nomination is not a win. */
export const awardsProgress = (
  db: Connection,
  set: FilmSet,
  config: ProgressConfig,
  maxFilms: number,
) => {
  const awards = Object.entries(config.awards)
  return counted(
    db,
    set,
    awards.map(([key, award]) => [key, award.win]),
    awards.map(([key]) => [key, 'premio', key]),
    maxFilms,
  )
}

// Her own Listas in the progress (#631, map #586): seen / total for each
// Lista she made and each one of whom she follows, as Letterboxd gives for
// any list. A Lista counts only when both she and whoever asks may see it
// (the visibility rule, #591): a private Lista of hers never reaches a
// keeper's page, and one of whom she follows only while it is public.

/** A Lista of the progress: its films and how many of them are in the set. */
export interface FilmListProgress {
  readonly id: string
  readonly title: string
  /** Her slug, or the slug of whom she follows. */
  readonly owner: string
  /** The owner's name. */
  readonly ownerName: string
  readonly seen: number
  readonly total: number
  readonly titles: readonly ProgressFilm[]
}

const itemOf = (list: FilmList): SocialItem => ({
  owner: list.owner,
  visibility: list.visibility,
  hidden: false,
  target: `list:${list.id}`,
})

/** Whether a Lista may count for her: she and the asker (the request's own
 * Pessoa; everyone may without a Conta) both see it. */
const canCount = (person: string) =>
  Effect.gen(function* () {
    const hers = yield* visibilityFor(person)
    const access = yield* AccountAccess
    const asker =
      access === null || access.self === person
        ? null
        : yield* visibilityFor(access.self)
    return (list: FilmList) =>
      hers.canSee(itemOf(list)) &&
      (asker === null || asker.canSee(itemOf(list)))
  })

/** A Lista in view, with its owner's name. */
export interface ListInView {
  readonly list: FilmList
  readonly ownerName: string
}

/** Her Listas and those of whom she follows that may count, hers first,
 * each part by title. */
export const listsInView = (
  person: string,
): Effect.Effect<
  ReadonlyArray<ListInView>,
  EngineError | SqliteError,
  DataStore | Environment | Sqlite
> =>
  Effect.gen(function* () {
    const followed = yield* (yield* Sqlite).read((db) =>
      Effect.map(
        db.all('SELECT followed FROM follows WHERE follower = ?', person),
        (rows) => new Set(rows.map((row) => text(row, 'followed'))),
      ),
    )
    const counts = yield* canCount(person)
    const lists = (yield* readFilmLists()).filter(
      (list) =>
        (list.owner === person || followed.has(list.owner)) && counts(list),
    )
    const names = new Map<string, string>()
    for (const owner of new Set(lists.map((list) => list.owner)))
      names.set(
        owner,
        yield* readPersonBySlug(owner).pipe(
          Effect.map((found) => found.name),
          Effect.orElseSucceed(() => owner),
        ),
      )
    return lists
      .toSorted(
        (a, b) =>
          Number(a.owner !== person) - Number(b.owner !== person) ||
          casefold(a.title).localeCompare(casefold(b.title)) ||
          a.id.localeCompare(b.id),
      )
      .map((list) => ({ list, ownerName: names.get(list.owner) ?? list.owner }))
  })

/** The Lista a stats request narrows to, if she and the asker may see it;
 * any other is `not_found`, as one that does not exist. */
export const listInView = (
  person: string,
  id: string,
): Effect.Effect<FilmList, EngineError, DataStore | Environment> =>
  Effect.gen(function* () {
    const list = yield* readFilmList(id)
    const counts = yield* canCount(person)
    if (list === null || !counts(list))
      return yield* engineError('not_found', `nenhuma Lista '${id}'`)
    return list
  })

/** Each Lista with its films in the set; an empty Lista is out. */
export const filmListsProgress = (
  db: Connection,
  set: FilmSet,
  lists: ReadonlyArray<ListInView>,
  maxFilms: number,
): Effect.Effect<ReadonlyArray<FilmListProgress>, SqliteError> =>
  withProgress(
    db,
    set,
    lists
      .filter(({ list }) => list.items.length > 0)
      .map(({ list, ownerName }) => ({
        item: { id: list.id, title: list.title, owner: list.owner, ownerName },
        films: list.items.map((i) => i.film),
      })),
    maxFilms,
  )
