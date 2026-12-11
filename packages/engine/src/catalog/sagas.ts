// Sagas (#1489, map #1209): a film series or a franchise from
// `series_de_filmes`, offered whole so a Pessoa with few Notas says "I saw
// all of Harry Potter" in one go. `sagas` lists or searches them; `sagaFilms`
// gives one saga's films in release order with what the Pessoa has seen.
// The choice is recorded by `recordSeenBatch`, with the saga as the Fonte.

import { Effect } from 'effect'
import { resolvePerson } from '../people/people.ts'
import type { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { cachedRead } from '../runtime/ResultCache.ts'
import { num, numOrNull, text } from '../sqlite/row.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { searchKey } from './search-key.ts'
import { groupSagas, type KnownSaga, type Saga } from './saga-catalog.ts'
import { sagaLabels } from './saga-labels.ts'
export type { Saga } from './saga-catalog.ts'
import { SEARCH_MIN_LENGTH } from './search.ts'
import { displayTitleSql } from './title.ts'

/** How many sagas a list gives without `limit`, and at most. */
export const SAGAS_LIMIT = 20
export const SAGAS_LIMIT_MAX = 100

export interface SagasRequest {
  /** 2 or more letters of the saga's label; without it, the best known. */
  readonly query?: string
  readonly limit?: number
}

export interface Sagas {
  readonly query: string | null
  readonly sagas: ReadonlyArray<Saga>
}

/** Each saga with its films in the Catálogo (any kind of title, as the
 * film page's series), most voted film first. */
const SAGA_FILMS_SQL = `
SELECT s.id AS saga, s.rotulo AS rotulo, f.id, f.votos,
       NOT EXISTS (SELECT 1 FROM series_de_filmes d
                    WHERE d.item = s.id AND coalesce(d.raiz, d.classe) = 'Q24856')
       AND EXISTS (SELECT 1 FROM series_de_filmes d
                    WHERE d.item = s.id AND coalesce(d.raiz, d.classe) = 'Q196600')
         AS franquia
  FROM entidades s
  JOIN arestas a ON a.entidade_id = s.id AND a.predicado = 'serie'
  JOIN filmes f ON f.id = a.filme_id
 WHERE s.id IN (SELECT item FROM series_de_filmes)
 GROUP BY s.id, f.id
 ORDER BY s.id, f.votos DESC, f.id`

/** Every saga with 2 or more films, read once per database file. */
const allSagas = (db: Connection) =>
  db.memo('sagas', Effect.map(db.all(SAGA_FILMS_SQL), groupSagas))

/** Whether `part` is covered by `whole` (#1595): every film of it is in the
 * whole, and the whole has more films, or as many and wins the tie (a film
 * series over a franchise, then the smaller QID). "Universo Cinematográfico
 * Marvel: Fase Três" is in the whole universe, a hero's trilogy in the
 * hero's saga, and two Bond sagas of the same films are offered once. */
const isPartOf = (
  part: KnownSaga,
  whole: KnownSaga,
  films: ReadonlySet<string>,
) => {
  if (part.id === whole.id || part.filmIds.length > whole.filmIds.length)
    return false
  if (!part.filmIds.every((film) => films.has(film))) return false
  if (whole.filmIds.length > part.filmIds.length) return true
  if (whole.kind !== part.kind) return whole.kind === 'film_series'
  return whole.id < part.id
}

/** The sagas of `known` that are no part of another: only a saga with the
 * first film of `saga` can cover it. */
const wholesOf = (known: ReadonlyArray<KnownSaga>): KnownSaga[] => {
  const byFilm = new Map<string, KnownSaga[]>()
  for (const saga of known)
    for (const film of saga.filmIds) {
      const sagas = byFilm.get(film)
      if (sagas === undefined) byFilm.set(film, [saga])
      else sagas.push(saga)
    }
  const films = new Map(known.map((saga) => [saga.id, new Set(saga.filmIds)]))
  return known.filter(
    (saga) =>
      !(byFilm.get(saga.filmIds[0] ?? '') ?? []).some((other) =>
        isPartOf(saga, other, films.get(other.id) ?? new Set()),
      ),
  )
}

/** The sagas that are no part of another, read once per database file. */
const wholeSagas = (db: Connection) =>
  db.memo('sagas-wholes', Effect.map(allSagas(db), wholesOf))

/** The known sagas named in Portuguese (`config/saga_labels.toml` before
 * the Wikidata label, which the search also finds), and, with `wholes`,
 * without the sagas whose films are all in another (#1559, #1595): the list
 * offers each saga once. A part is still a saga by its id. */
const knownSagas = (wholes: boolean) =>
  Effect.gen(function* () {
    const labels = yield* sagaLabels
    const sqlite = yield* Sqlite
    const kept = yield* sqlite.read(wholes ? wholeSagas : allSagas)
    return kept.map((saga): KnownSaga => {
      const label = labels.get(saga.id)
      return label === undefined
        ? saga
        : { ...saga, label, keys: [searchKey(label), ...saga.keys] }
    })
  })

/** Where `query` is in the key: whole, at the start, at a word, anywhere
 * (as `searchCatalog`'s rank); null when it is not. */
const rankOf = (key: string, query: string): number | null =>
  key === query
    ? 0
    : key.startsWith(query)
      ? 1
      : ` ${key}`.includes(` ${query}`)
        ? 2
        : key.includes(query)
          ? 3
          : null

const publicSaga = ({
  votes: _votes,
  keys: _keys,
  filmIds: _filmIds,
  ...saga
}: KnownSaga): Saga => saga

/** The sagas of `known` for the request, best first. */
const pick = (
  known: ReadonlyArray<KnownSaga>,
  query: string | null,
  limit: number,
): Saga[] => {
  const byVotes = (a: KnownSaga, b: KnownSaga) =>
    b.votes - a.votes ||
    a.label.localeCompare(b.label, 'pt') ||
    (a.id < b.id ? -1 : 1)
  if (query === null)
    return [...known].sort(byVotes).slice(0, limit).map(publicSaga)
  const wanted = searchKey(query)
  return known
    .flatMap((saga) => {
      const ranks = saga.keys.flatMap((key) => {
        const rank = rankOf(key, wanted)
        return rank === null ? [] : [rank]
      })
      return ranks.length === 0 ? [] : [{ saga, rank: Math.min(...ranks) }]
    })
    .sort((a, b) => a.rank - b.rank || byVotes(a.saga, b.saga))
    .slice(0, limit)
    .map(({ saga }) => publicSaga(saga))
}

/** The request's query and limit, or `invalid_usage`. */
const readRequest = (request: SagasRequest) =>
  Effect.gen(function* () {
    const query = request.query?.trim() || null
    if (query !== null && searchKey(query).length < SEARCH_MIN_LENGTH)
      return yield* engineError(
        'invalid_usage',
        `buscar precisa de pelo menos ${SEARCH_MIN_LENGTH} letras ou números`,
      )
    const limit = request.limit ?? SAGAS_LIMIT
    if (!Number.isInteger(limit) || limit < 1 || limit > SAGAS_LIMIT_MAX)
      return yield* engineError(
        'invalid_usage',
        `o limite das sagas vai de 1 a ${SAGAS_LIMIT_MAX}`,
      )
    return { query, limit }
  })

/** The sagas with 2 or more films in the Catálogo: without `query`, the
 * most voted (the sum of their films' IMDb votes) first; with it, those
 * whose label has it, as the Catálogo search ranks a name. */
export const sagas = (
  request: SagasRequest = {},
): Effect.Effect<Sagas, EngineError | SqliteError, Sqlite | Environment> =>
  Effect.gen(function* () {
    const { query, limit } = yield* readRequest(request)
    const known = yield* knownSagas(true)
    return { query, sagas: pick(known, query, limit) }
  })

export interface SagaFilmsRequest {
  /** The saga's Wikidata id (Q...). */
  readonly saga: string
  /** Slug, name or alias; "dono" is the Dono. Without it, `seen` is false. */
  readonly person?: string
}

export interface SagaFilm {
  readonly id: string
  /** The Brazilian title, else the original. */
  readonly title: string
  readonly year: number | null
  /** Whether the Pessoa has a Já visto or a Nota of it. */
  readonly seen: boolean
}

export interface SagaFilms {
  readonly id: string
  readonly label: string
  readonly kind: Saga['kind']
  /** In release order (`estreias`, else the year), as on the film page. */
  readonly films: ReadonlyArray<SagaFilm>
}

const FILMS_SQL = `
SELECT f.id, ${displayTitleSql('f')} AS titulo, f.ano,
       EXISTS (SELECT 1 FROM ja_vistos v WHERE v.pessoa = ?2 AND v.filme_id = f.id) AS visto
  FROM arestas a
  JOIN filmes f ON f.id = a.filme_id
  LEFT JOIN estreias r ON r.filme_id = f.id
 WHERE a.entidade_id = ?1 AND a.predicado = 'serie'
 GROUP BY f.id
 ORDER BY coalesce(r.data, CAST(f.ano AS TEXT)) IS NULL,
          coalesce(r.data, CAST(f.ano AS TEXT)), f.id`

const computeSagaFilms = (
  saga: Saga,
  person: string | null,
): Effect.Effect<SagaFilms, EngineError | SqliteError, Sqlite> =>
  Effect.flatMap(Sqlite, (sqlite) =>
    sqlite.read((db) =>
      Effect.map(db.all(FILMS_SQL, saga.id, person ?? ''), (rows) => ({
        id: saga.id,
        label: saga.label,
        kind: saga.kind,
        films: rows.map((row) => ({
          id: text(row, 'id'),
          title: text(row, 'titulo'),
          year: numOrNull(row, 'ano'),
          seen: num(row, 'visto') === 1,
        })),
      })),
    ),
  )

/** The films of a saga in release order, each with whether the Pessoa has
 * seen it. A QID that is no saga of 2 or more films is `unknown_target`. */
export const sagaFilms = (request: SagaFilmsRequest) =>
  Effect.gen(function* () {
    const person =
      request.person === undefined
        ? null
        : (yield* resolvePerson(request.person)).slug
    const known = yield* knownSagas(false)
    const saga = known.find((s) => s.id === request.saga)
    if (saga === undefined)
      return yield* engineError(
        'unknown_target',
        `${request.saga} não é uma saga do Catálogo`,
      )
    return yield* cachedRead(
      'sagaFilms',
      { saga: saga.id, person },
      { perViewer: false },
      computeSagaFilms(publicSaga(saga), person),
    )
  })

/** The label of the saga `id`, or `unknown_target`: the Fonte of the Já
 * vistos recorded from it. */
export const sagaLabel = (
  id: string,
): Effect.Effect<string, EngineError | SqliteError, Sqlite | Environment> =>
  Effect.gen(function* () {
    const known = yield* knownSagas(false)
    const saga = known.find((s) => s.id === id)
    if (saga === undefined)
      return yield* engineError(
        'unknown_target',
        `${id} não é uma saga do Catálogo`,
      )
    return saga.label
  })

/** Each of `films` with the sagas (of 2 or more films) it is in, by id:
 * the Quem já viu? grid groups them (#1491). */
export const sagasOfFilms = (
  films: ReadonlyArray<string>,
): Effect.Effect<
  ReadonlyMap<string, ReadonlyArray<string>>,
  EngineError | SqliteError,
  Sqlite | Environment
> =>
  Effect.map(knownSagas(true), (known) => {
    const wanted = new Set(films)
    const of = new Map<string, string[]>()
    for (const saga of known)
      for (const film of saga.filmIds)
        if (wanted.has(film)) of.set(film, [...(of.get(film) ?? []), saga.id])
    return of
  })
