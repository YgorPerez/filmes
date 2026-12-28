import type { DiscoveryIndex } from './anime-discovery.ts'
import { ON_DEMAND_CONCURRENCY } from '../sources/concurrency.ts'
import { num, text, numOrNull, LINK_PREDICATE } from '../sqlite/row.ts'
import { originNames, readOrigins } from './origins.ts'
import {
  type Row,
  Sqlite,
  type Connection,
  type SqliteError,
} from '../sqlite/Sqlite.ts'
import { isShownSql } from './shown-entry.ts'
import {
  type SecondTitle,
  searchKey,
  rankOf,
  titlesSql,
  secondOf,
  genreInPortuguese,
} from './title.ts'
import type { FilmRef } from './search.ts'
import {
  filmsClause,
  orCredited,
  type TmdbKind,
  tmdbNumberOf,
} from './tmdb-credits.ts'
import {
  entryKnownFor,
  byRank,
  entitiesOf,
  entryNames,
  type EntryMatch,
  isTmdbEntry,
  searchEntries,
  withEntries,
} from './tmdb-choices.ts'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { Effect, Schema } from 'effect'
import {
  Environment,
  engineError,
  type EngineError,
  type Weights,
} from '../runtime/EngineError.ts'
import { resolvePerson } from '../people/people.ts'
import { cachedRead, Run } from '../runtime/Run.ts'
import { SEARCH_MIN_LENGTH, SEARCH_LIMIT } from './search.ts'
import {
  sameServiceIds,
  type WatchProviders,
} from '../sources/watch-providers.ts'
import { Tmdb } from '../sources/Tmdb.ts'
import type { TitleKind } from '../recommendation/candidates.ts'
import { ANIME_SQL } from './title-kind.ts'
import {
  PERSON_PREDICATES,
  PERSON_ROLES,
  moodMembership,
  tagMembership,
} from '../recommendation/constraints/filters.ts'
import {
  resolveMoods,
  type Mood,
  resolveTags,
  tagText,
} from '../recommendation/preferences.ts'
import { integerText, ratingText } from '../evidence/wording.ts'
import { LIST_FILTER_FIELDS } from './list-filter-fields.ts'
import {
  ABOVE_AGE_RATING_SQL,
  AGE_RATING_SQL,
  CLASSIND_BADGES,
  CLASSIND_PROPERTIES,
  ratingAge,
  type ClassIndRating,
} from './credits.ts'

/** How many cover films each saga carries. */
const COVERS = 3

export interface Saga {
  /** The saga's Wikidata id (Q...). */
  readonly id: string
  /** Its label: `config/saga_labels.toml`, then Wikidata's pt, pt-br and
   * en (`entidades.rotulo`). */
  readonly label: string
  /** `film_series` (P179 under Q24856) or `franchise` (Q196600). */
  readonly kind: 'film_series' | 'franchise'
  /** Its films in the Catálogo, 2 or more. */
  readonly films: number
  /** Up to 3 of its films, the most voted first, for the covers. */
  readonly covers: ReadonlyArray<string>
}

/** A saga as the memo keeps it: with its votes and search key. */
interface KnownSaga extends Saga {
  readonly votes: number
  /** The search keys of its labels, the one shown first. */
  readonly keys: ReadonlyArray<string>
  readonly filmIds: ReadonlyArray<string>
}

/** Build the memo entry from one saga's films, already in vote order. */
function knownSaga(id: string, films: Row[]): KnownSaga[] {
  if (films.length < 2) return []
  const first = films[0]!
  const label = text(first, 'rotulo')
  const filmIds = films.map((row) => text(row, 'id'))
  return [
    {
      id,
      label,
      // A series wins over a franchise when both classifications exist.
      kind: num(first, 'franquia') === 1 ? 'franchise' : 'film_series',
      films: films.length,
      covers: filmIds.slice(0, COVERS),
      votes: films.reduce((sum, row) => sum + num(row, 'votos'), 0),
      keys: [searchKey(label)],
      filmIds,
    },
  ]
}

function groupSagas(rows: ReadonlyArray<Row>): KnownSaga[] {
  const grouped = new Map<string, Row[]>()
  for (const row of rows) {
    const id = text(row, 'saga')
    const films = grouped.get(id) ?? []
    films.push(row)
    grouped.set(id, films)
  }
  return [...grouped].flatMap(([id, films]) => knownSaga(id, films))
}

// `config/saga_labels.toml` (#1559): the Brazilian name of a Saga whose Wikidata item has no `pt` or `pt-br` label,
// by its QID ("The Infinity Saga" is "Saga do Infinito"). Wikidata gives most sagas a Portuguese label, and the
// Catálogo has no TMDB collection names, so the few known sagas left in English are named here by hand.

const SagaLabelsToml = Schema.Record(Schema.String, Schema.String)

/** The pt-BR name by saga QID; empty without the file. A key that is no
 * QID, or an empty name, is `invalid_config`. */
const sagaLabels: Effect.Effect<
  ReadonlyMap<string, string>,
  EngineError,
  Environment
> = Effect.gen(function* () {
  const env = yield* Environment
  const file = join(env.config, 'saga_labels.toml')
  const labels = new Map<string, string>()
  if (!existsSync(file)) return labels
  for (const [id, label] of Object.entries(
    yield* env.readConfig('saga_labels', SagaLabelsToml),
  )) {
    if (!/^Q\d+$/.test(id) || label.trim() === '')
      return yield* engineError(
        'invalid_config',
        `${file}: ${JSON.stringify(id)}: a chave é o QID da saga e o valor, o nome`,
      )
    labels.set(id, label.trim())
  }
  return labels
})

// Sagas (#1489, map #1209): a film series or a franchise from `series_de_filmes`, offered whole so a Pessoa with
// few Notas says "I saw all of Harry Potter" in one go. `sagas` lists or searches them; `sagaFilms` gives one
// saga's films in release order with what the Pessoa has seen. The choice is recorded by `recordSeenBatch`, with
// the saga as the Fonte.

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
 WHERE s.id IN (SELECT item FROM series_de_filmes) AND ${isShownSql('f.id')}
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

export interface SagaFilm extends SecondTitle {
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
SELECT f.id, ${titlesSql('f')}, f.ano,
       EXISTS (SELECT 1 FROM ja_vistos v WHERE v.pessoa = ?2 AND v.filme_id = f.id) AS visto
  FROM arestas a
  JOIN filmes f ON f.id = a.filme_id
  LEFT JOIN estreias r ON r.filme_id = f.id
 WHERE a.entidade_id = ?1 AND a.predicado = 'serie' AND ${isShownSql('f.id')}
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
          ...secondOf(row),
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
      {
        perViewer: false,
        scope: person ? { people: [person] } : { catalog: true },
      },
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

// Names for the Galeria's search fields and the MCP (#1692). A composer need not have any of the roles the
// Catálogo's people search indexes.

const CREDIT_PREDICATES = {
  composers: 'musica',
  studios: 'estudio',
} as const

/** Their role in TMDB's credits. */
const CREDIT_ROLES = { composers: 'music', studios: 'studio' } as const

export type FilterItemField = 'sagas' | keyof typeof CREDIT_PREDICATES

/** Read the names and fold them once per catalog, not on each keystroke. */
const credits = (db: Connection, predicate: string) =>
  db.memo(
    `filter-credits-${predicate}`,
    Effect.map(
      db.all(
        `SELECT e.id, e.rotulo, count(DISTINCT a.filme_id) AS films
         FROM arestas a JOIN entidades e ON e.id = a.entidade_id
         WHERE a.predicado = ? AND ${isShownSql('a.filme_id')}
         GROUP BY a.entidade_id`,
        predicate,
      ),
      (rows) =>
        rows.map((row) => {
          const label = text(row, 'rotulo')
          return {
            id: text(row, 'id'),
            label,
            keys: [searchKey(label)],
            films: num(row, 'films'),
          }
        }),
    ),
  )

/** An item of Filtros a search finds. */
export interface FilterItemMatch {
  readonly id: string
  readonly label: string
  readonly exact: boolean
  /** Its best known title, when another one found has the same name. A list,
   * as the search's, so a child's profile loses the title and not the item. */
  readonly knownFor?: ReadonlyArray<FilmRef>
}

/** What the best known title of an item is. */
const knownTitle = (
  db: Connection,
  field: keyof typeof CREDIT_PREDICATES,
  id: string,
) =>
  Effect.gen(function* () {
    const { films } = yield* entryKnownFor(db, id)
    const row =
      films[0] ??
      (yield* db.get(
        `SELECT f.id, ${titlesSql('f')}, f.ano FROM arestas a
         JOIN filmes f ON f.id = a.filme_id
         WHERE a.entidade_id = ? AND a.predicado = ?
         ORDER BY f.votos DESC, f.id LIMIT 1`,
        id,
        CREDIT_PREDICATES[field],
      ))
    if (row === undefined) return {}
    const knownFor: FilmRef[] = [
      {
        id: text(row, 'id'),
        title: text(row, 'titulo'),
        ...secondOf(row),
        year: numOrNull(row, 'ano'),
      },
    ]
    return { knownFor }
  })

/** The composers or the studios a name finds: the Catálogo's and those only
 * TMDB has (#3820), told apart by a title when two share a name. */
const searchCredits = (field: keyof typeof CREDIT_PREDICATES, query: string) =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    return yield* sqlite.read((db) =>
      Effect.gen(function* () {
        const entries = yield* searchEntries(
          db,
          ENTRY_KIND[field] ?? 'company',
          query,
          SEARCH_LIMIT,
          CREDIT_ROLES[field],
        )
        const items = isTmdbEntry(query.trim().toLowerCase())
          ? entries
          : bestOf([
              ...rankedItems(
                yield* credits(db, CREDIT_PREDICATES[field]),
                searchKey(query),
              ),
              ...entries,
            ])
        const named = Map.groupBy(items, ({ label }) => searchKey(label))
        return yield* Effect.forEach(items, ({ id, label, rank }) =>
          Effect.gen(function* () {
            const same = named.get(searchKey(label)) ?? []
            return {
              id,
              label,
              exact: rank === 0,
              ...(same.length > 1 && (yield* knownTitle(db, field, id))),
            } satisfies FilterItemMatch
          }),
        )
      }),
    )
  })

/** An id from a link, or a name, exact matches first. A subseries is a
 * filter in its own right even if the whole franchise covers it. */
export const searchFilterItems = (
  field: FilterItemField,
  query: string,
): Effect.Effect<
  ReadonlyArray<FilterItemMatch>,
  EngineError | SqliteError,
  Sqlite | Environment
> =>
  Effect.gen(function* () {
    const key = searchKey(query)
    if (key.length < SEARCH_MIN_LENGTH) return []
    const sqlite = yield* Sqlite
    const qid = /^Q\d+$/iu.test(query.trim())
      ? query.trim().toUpperCase()
      : null
    // Opening a filtered link needs just the one credit, even on a cold catalog.
    if (qid !== null && field !== 'sagas') {
      const rows = yield* sqlite.read((db) =>
        db.all(
          `SELECT e.rotulo FROM entidades e WHERE e.id = ?
          AND EXISTS (SELECT 1 FROM arestas WHERE entidade_id = e.id AND predicado = ?)`,
          qid,
          CREDIT_PREDICATES[field],
        ),
      )
      return rows.map((row) => ({
        id: qid,
        label: text(row, 'rotulo'),
        exact: true,
      }))
    }
    if (field !== 'sagas') return yield* searchCredits(field, query)
    const items = yield* knownSagas(false)
    // A ternary, not an early return: v8 counts the implicit else of an `if`
    // that returns right after a `yield*` as -1, which fallow can't parse.
    return qid === null ? ranked(items, key) : exactItem(items, qid)
  })

type FilterItem = {
  readonly id: string
  readonly label: string
  readonly keys: ReadonlyArray<string>
  readonly films: number
}

const exactItem = (items: ReadonlyArray<FilterItem>, qid: string) => {
  const item = items.find(({ id }) => id === qid)
  return item ? [{ id: item.id, label: item.label, exact: true }] : []
}

const rankedItems = (
  items: ReadonlyArray<FilterItem>,
  key: string,
): EntryMatch[] =>
  items.flatMap(({ id, label, keys, films }) => {
    let rank = Infinity
    for (const name of keys)
      rank = Math.min(rank, rankOf(name, key) ?? Infinity)
    return rank === Infinity ? [] : [{ id, label, rank, films }]
  })

const bestOf = (items: ReadonlyArray<EntryMatch>) =>
  items.toSorted(byRank).slice(0, SEARCH_LIMIT)

const ranked = (items: ReadonlyArray<FilterItem>, key: string) =>
  bestOf(rankedItems(items, key)).map(({ id, label, rank }) => ({
    id,
    label,
    exact: rank === 0,
  }))

// The Galeria's editorial shelves (#658, map #461): a curated list of `config/curated_lists.toml`, an award of
// `config/awards.toml`, won or nominated, and "Os 250 de maior nota" are filters of the Galeria, not a page of
// their own. The curated list keeps every film on its edge, the top prize's included: the line rule that hides the
// competition (#411) is about what the Cartaz says, not about who competed.

export const AWARD_STATUSES = ['won', 'nominated'] as const
export type AwardStatus = (typeof AWARD_STATUSES)[number]

export interface ShelfRequest {
  /** A key of `curated_lists.toml`: only the films on that list. */
  readonly curatedList?: string
  /** A key of `awards.toml`: only the films that won it, or with
   * `awardStatus: 'nominated'` that were nominated (a winner was too). */
  readonly award?: string
  /** Every selected editorial award must have been won. */
  readonly requiredAwards?: readonly string[]
  readonly awardStatus?: AwardStatus
  /** Only "Os 250 de maior nota": the `[stats] top_rated_size` highest
   * IMDb ratings among the films with `top_rated_min_votes` votes; films
   * only, never a Série de TV (#531). */
  readonly topRated?: boolean
}

export interface CuratedListOption {
  /** The key of `curated_lists.toml`. */
  readonly id: string
  readonly label: string
  readonly films: number
}

export interface AwardOption {
  /** The key of `awards.toml`. */
  readonly id: string
  /** Its win's text ("Palma de Ouro"). */
  readonly label: string
  readonly won: number
  /** Nominated or won. */
  readonly nominated: number
}

export interface TopRatedOption {
  readonly size: number
  readonly minVotes: number
}

export interface ShelfOptions {
  readonly curatedLists: ReadonlyArray<CuratedListOption>
  readonly awards: ReadonlyArray<AwardOption>
  readonly topRated: TopRatedOption
}

interface BrowseShelvesClause {
  readonly sql: string
  readonly params: ReadonlyArray<string | number>
}

const CuratedListsToml = Schema.Record(
  Schema.String,
  Schema.Struct({ name: Schema.String }),
)

const AwardsToml = Schema.Record(
  Schema.String,
  Schema.Struct({ win: Schema.String }),
)

const readShelves = Effect.gen(function* () {
  const environment = yield* Environment
  return {
    lists: yield* environment.readConfig('curated_lists', CuratedListsToml),
    awards: yield* environment.readConfig('awards', AwardsToml),
    weights: environment.weights,
  }
})

const ON_LIST = `f.id IN (SELECT filme_id FROM arestas
   WHERE predicado IN ('colecao', 'competicao') AND entidade_id = ?)`

const predicatesOf = (status: AwardStatus) =>
  status === 'won' ? `('premio')` : `('premio', 'indicacao')`

const awardClause = (
  award: string,
  status: AwardStatus,
): BrowseShelvesClause => ({
  sql: `f.id IN (SELECT filme_id FROM arestas
     WHERE predicado IN ${predicatesOf(status)} AND entidade_id = ?)`,
  params: [award],
})

const topRatedClause = (weights: Weights): BrowseShelvesClause => ({
  sql: `f.id IN (SELECT id FROM filmes
     WHERE kind = 'film' AND votos >= ? AND nota_imdb IS NOT NULL
       AND ${isShownSql('id')}
     ORDER BY nota_imdb DESC, votos DESC, id LIMIT ?)`,
  params: [weights.stats.top_rated_min_votes, weights.stats.top_rated_size],
})

const invalid = (message: string) => engineError('invalid_usage', message)

/** The shelves' clauses of a request, to AND with the other filters.
 * Fails `invalid_usage` on a list or an award outside the config, or a
 * status that is neither won nor nominated. */
export const shelfClauses = (
  request: ShelfRequest,
): Effect.Effect<
  ReadonlyArray<BrowseShelvesClause>,
  EngineError,
  Environment
> =>
  Effect.gen(function* () {
    const {
      curatedList,
      requiredAwards = [],
      award,
      awardStatus = 'won',
      topRated,
    } = request
    if (
      requiredAwards.length === 0 &&
      curatedList === undefined &&
      award === undefined &&
      topRated !== true
    )
      return []
    const { lists, awards, weights } = yield* readShelves
    const clauses: BrowseShelvesClause[] = []
    if (curatedList !== undefined) {
      if (!(curatedList in lists))
        return yield* invalid(`a lista '${curatedList}' não é uma lista curada`)
      clauses.push({ sql: ON_LIST, params: [curatedList] })
    }
    for (const id of new Set(requiredAwards)) {
      if (!Object.hasOwn(awards, id))
        return yield* invalid(`o prêmio '${id}' não é um prêmio da Galeria`)
      clauses.push(awardClause(id, 'won'))
    }
    if (award !== undefined) {
      if (!(award in awards))
        return yield* invalid(`o prêmio '${award}' não é um prêmio da Galeria`)
      if (!AWARD_STATUSES.includes(awardStatus))
        return yield* invalid(
          `o prêmio vale como ${AWARD_STATUSES.join(' ou ')}`,
        )
      clauses.push(awardClause(award, awardStatus))
    }
    if (topRated === true) clauses.push(topRatedClause(weights))
    return clauses
  })

const countFilms = (db: Connection, clause: BrowseShelvesClause) =>
  Effect.map(
    db.get(
      `SELECT count(*) AS n FROM filmes f
       WHERE ${isShownSql('f.id')} AND ${clause.sql}`,
      ...clause.params,
    ),
    (row) => (row === undefined ? 0 : num(row, 'n')),
  )

/** The shelves the Galeria offers, in the configs' order, each with its
 * films. A list or an award no film has stays: a link to it still names
 * it in the filters. */
export const shelfOptions = (
  db: Connection,
): Effect.Effect<ShelfOptions, EngineError | SqliteError, Environment> =>
  Effect.gen(function* () {
    const { lists, awards, weights } = yield* readShelves
    const curatedLists: CuratedListOption[] = []
    for (const [id, list] of Object.entries(lists)) {
      const films = yield* countFilms(db, { sql: ON_LIST, params: [id] })
      curatedLists.push({ id, label: list.name, films })
    }
    const awardOptions: AwardOption[] = []
    for (const [id, award] of Object.entries(awards)) {
      const nominated = yield* countFilms(db, awardClause(id, 'nominated'))
      const won = yield* countFilms(db, awardClause(id, 'won'))
      awardOptions.push({ id, label: award.win, won, nominated })
    }
    return {
      curatedLists,
      awards: awardOptions,
      topRated: {
        size: weights.stats.top_rated_size,
        minVotes: weights.stats.top_rated_min_votes,
      },
    }
  })

// The Galeria's streaming filter (#559, map #452). Where a film is offered in Brazil is asked per film, on demand
// and cached 7 days (#478), so it cannot be a WHERE over the whole Catálogo: the engine walks the other filters'
// result in the page's order, asks each film's offers and keeps the ones a service offers by subscription, free or
// with ads, as Só o que temos does (#496); rent and buy count only when the request's offer types ask for them
// (#1177). A page stops when it is full or after `[watch_providers] reach` films looked at, and the cursor goes on
// from the last film looked at. Without the TMDB key the filter is off, with a warning.

/** A streaming service the Galeria can filter by. */
export interface BrowseService {
  /** TMDB's provider id. */
  readonly id: number
  readonly name: string
}

/** How far a page under the streaming filter looked. */
export interface BrowseStreaming {
  /** Films looked at from the first page to this one. */
  readonly looked: number
  /** Whether this page stopped at the reach before it was full: there may
   * be more on the next. */
  readonly stopped: boolean
}

const STREAMING_OFF =
  'O filtro de streaming não vale agora: sem a chave do TMDB (FILMES_TMDB_CHAVE), não há como saber onde cada filme está.'

/** The kinds of offer a service filter may count (#1177): by
 * subscription, free or with ads (TMDB's `free` and `ads`), for rent and
 * to buy. */
export const OFFER_TYPES = ['subscription', 'free', 'rent', 'buy'] as const
export type OfferType = (typeof OFFER_TYPES)[number]

/** What counts when the request names no offer type: as Só o que temos. */
const DEFAULT_OFFER_TYPES: ReadonlyArray<OfferType> = ['subscription', 'free']

/** The services part of the list filters (#988), for the caller that asks
 * TMDB. */
export interface ServiceFilter {
  readonly include: ReadonlySet<number> | null
  readonly exclude: ReadonlySet<number> | null
  /** The offers that count (#1177); the default ones when absent or
   * empty. */
  readonly types?: ReadonlyArray<OfferType>
}

const OFFERS_OF: Readonly<
  Record<OfferType, (offers: WatchProviders) => WatchProviders['flatrate']>
> = {
  subscription: (offers) => offers.flatrate,
  free: (offers) => [...offers.free, ...offers.ads],
  rent: (offers) => offers.rent,
  buy: (offers) => offers.buy,
}

const typesOf = (filter: ServiceFilter) =>
  filter.types === undefined || filter.types.length === 0
    ? DEFAULT_OFFER_TYPES
    : filter.types

const offered = (
  offers: WatchProviders,
  services: ReadonlySet<number>,
  types: ReadonlyArray<OfferType>,
) =>
  types.some((type) =>
    OFFERS_OF[type](offers).some((offer) => services.has(offer.id)),
  )

/** Whether a film with these Brazilian offers (null: unknown) passes the
 * services: on one included (when any is) and on none excluded, by an
 * offer of the filter's types. */
export const passesServices = (
  offers: WatchProviders | null,
  filter: ServiceFilter,
): boolean =>
  (filter.include === null ||
    (offers !== null && offered(offers, filter.include, typesOf(filter)))) &&
  (filter.exclude === null ||
    offers === null ||
    !offered(offers, filter.exclude, typesOf(filter)))

/** The filter with each service's other TMDB ids (#1186): Apple's store
 * (2) is the Apple TV (350) a Pessoa picks, under one name in Brazil
 * (#938). Without TMDB's list of services the filter stays as asked. */
export const withAliases = (
  filter: ServiceFilter,
): Effect.Effect<ServiceFilter, EngineError | SqliteError, Tmdb | Run> =>
  Effect.gen(function* () {
    const services = yield* (yield* Tmdb).streamingServices
    if (services === null) return filter
    const widen = (ids: ReadonlySet<number> | null) =>
      ids === null ? null : sameServiceIds(services, ids)
    return {
      ...filter,
      include: widen(filter.include),
      exclude: widen(filter.exclude),
    }
  })

/** Whether the filter can run: without the TMDB key it warns and is off. */
export const streamingOn: Effect.Effect<boolean, never, Environment | Run> =
  Effect.gen(function* () {
    const { sourceKeys } = yield* Environment
    if (sourceKeys.FILMES_TMDB_CHAVE !== undefined) return true
    yield* (yield* Run).warn(STREAMING_OFF)
    return false
  })

/** A film's place in the order, where the next page starts after. */
export interface Position {
  readonly key: number | string
  readonly id: string
  /** The secondary order of `rating`: vote count before id. */
  readonly tie?: number
}

/** A film the walk looks at, with its place in the order. */
interface WalkRow {
  readonly id: string
  readonly position: Position
}

interface Walk<Row> {
  readonly kept: ReadonlyArray<Row>
  /** Where the next page starts after, or null at the end. */
  readonly next: Position | null
  readonly looked: number
  readonly stopped: boolean
}

/** The films asked in one batch. */
const BATCH = 24

/** Looks at `rows` in order, keeping those whose `offers` pass
 * `services` (#988: on one included, on none excluded), until `room` are kept: the kept, how many were looked at,
 * and whether some were left unlooked. */
function scan<Row>(
  rows: ReadonlyArray<Row>,
  offers: ReadonlyArray<Parameters<typeof passesServices>[0]>,
  services: ServiceFilter,
  room: number,
) {
  const kept: Row[] = []
  let looked = 0
  while (looked < rows.length && kept.length < room) {
    const row = rows[looked]
    if (row !== undefined && passesServices(offers[looked] ?? null, services))
      kept.push(row)
    looked += 1
  }
  return { kept, looked, left: looked < rows.length }
}

/** Walks the films after `from` (`fetch` gives up to `n` of them in the
 * order) and keeps those that pass `services`, until `limit` are kept or
 * `reach` were looked at. */
export const walkServices = <Row extends WalkRow, E, R>(
  services: ServiceFilter,
  bounds: { readonly limit: number; readonly reach: number },
  from: Position | null,
  fetch: (after: Position | null, n: number) => Effect.Effect<Row[], E, R>,
): Effect.Effect<Walk<Row>, E | EngineError | SqliteError, R | Tmdb | Run> =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    const filter = yield* withAliases(services)
    const kept: Row[] = []
    let at = from
    let looked = 0
    let more = true
    while (more && kept.length < bounds.limit && looked < bounds.reach) {
      const n = Math.min(BATCH, bounds.reach - looked)
      const rows = yield* fetch(at, n)
      const offers = yield* Effect.forEach(
        rows,
        (row) => tmdb.watchProviders(row.id),
        {
          concurrency: ON_DEMAND_CONCURRENCY,
        },
      )
      const batch = scan(rows, offers, filter, bounds.limit - kept.length)
      kept.push(...batch.kept)
      looked += batch.looked
      at = rows[batch.looked - 1]?.position ?? at
      more = rows.length === n || batch.left
    }
    return {
      kept,
      next: more ? at : null,
      looked,
      stopped: more && kept.length < bounds.limit,
    }
  })

const Services = Schema.Struct({
  only_ours: Schema.Struct({
    services: Schema.Record(Schema.String, Schema.Int),
  }),
})

/** The services the Leitura do pedido knows (`[only_ours.services]` of
 * `request_reading.toml`), by provider id, with the first name each has. */
export const browseServices: Effect.Effect<
  ReadonlyArray<BrowseService>,
  EngineError,
  Environment
> = Effect.gen(function* () {
  const file = yield* (yield* Environment).readConfig(
    'request_reading',
    Services,
  )
  const named = new Map<number, string>()
  for (const [name, id] of Object.entries(file.only_ours.services))
    if (!named.has(id)) named.set(id, name)
  return [...named].map(([id, name]) => ({ id, name }))
})

// The list filters (#988, map #985): every filter that takes a list of values (kind, IMDb genre, Clima, tag, country,
// original language, decade, streaming service, prize, curated list, person, saga, composer and studio) takes them
// to include and to exclude, in the Galeria (`browseCatalog`) and in the Recomendação (the `list_filters`
// Restrição). Include is OR within a field and AND across fields: "Drama or Comédia, and from the 1990s". Exclude
// removes a film with any excluded value, of any field.
//
// Every field but the services is a SQL test over `filmes f`. Where a film streams in Brazil is asked per film, on
// demand (#478), so the services are a test of the film's offers (`passesServices`) that each caller runs where it
// asks TMDB: the Galeria's walk (#559), the Restrição's `resolve`. A film whose offers are unknown (TMDB does not
// know it, or past the reach) is out of an include and stays under an exclude: nothing says it is on the service.

/** The kinds a list filter takes (#2713, #3172): films, Séries de TV and
 * the Anime, which is some of both, so "Séries without Anime" is a filter. */
export const FILTER_KINDS = ['film', 'show', 'anime'] as const
export type FilterKind = (typeof FILTER_KINDS)[number]

/** The year shortcuts (#1177), counted from `Today`, never the clock. */
export const RELEASE_YEARS = ['this', 'last'] as const
export type ReleaseYear = (typeof RELEASE_YEARS)[number]

/** The values of each list filter. */
export interface ListFilter {
  readonly animeTags?: readonly string[]
  readonly animeSources?: readonly string[]
  readonly demographics?: readonly string[]
  readonly kinds?: ReadonlyArray<FilterKind>
  /** IMDb genres as `generos_imdb` names them ("Drama"). */
  readonly genres?: ReadonlyArray<string>
  /** Climas of `moods.toml`, by name, by the test of "Só de um Clima"
   * (#444); conhecido and desconhecido by the `[popularity]` midpoint of
   * the IMDb votes (#557). */
  readonly moods?: ReadonlyArray<string>
  /** Tags of the vocabulary (#587), by English name or pt-BR label, by the
   * test of "só de uma tag". */
  readonly tags?: ReadonlyArray<string>
  /** Countries' Wikidata items: the film's País do filme (#1155). */
  readonly countries?: ReadonlyArray<string>
  /** Original languages' Wikidata items. */
  readonly languages?: ReadonlyArray<string>
  /** Decades by their first year: 1980 is 1980 to 1989. A film with no
   * year is in none. */
  readonly decades?: ReadonlyArray<number>
  /** This year or the last, by `Today` (#3175): one set with `decades`, so
   * a film of either passes. */
  readonly releaseYears?: ReadonlyArray<ReleaseYear>
  /** TMDB provider ids: offered in Brazil by subscription, free or with
   * ads (rent and buy do not count). */
  readonly services?: ReadonlyArray<number>
  /** Keys of `awards.toml`: won, or with `awardStatus: 'nominated'`
   * nominated or won. */
  readonly awards?: ReadonlyArray<string>
  /** Keys of `curated_lists.toml`. */
  readonly curatedLists?: ReadonlyArray<string>
  /** People's Wikidata items: direção, roteiro, elenco (any billing),
   * fotografia or produtor, as Com fulano (#649). */
  readonly people?: ReadonlyArray<string>
  /** Film series and franchises with at least two titles, by Wikidata id. */
  readonly sagas?: ReadonlyArray<string>
  /** Composer and studio credits by Wikidata id. */
  readonly composers?: ReadonlyArray<string>
  readonly studios?: ReadonlyArray<string>
}

export type ListFilterField = (typeof LIST_FILTER_FIELDS)[number]

/** What has a page of its titles (#3817), and the filter each one is. */
export const FACET_FIELD = {
  studio: 'studios',
  country: 'countries',
  language: 'languages',
} as const satisfies Readonly<Record<string, ListFilterField>>

export type FacetKind = keyof typeof FACET_FIELD

/** A studio, a country or an original language, by its Wikidata item. */
export interface FacetRef {
  readonly kind: FacetKind
  readonly id: string
}

export interface ListFilters {
  /** A film passes with one value of each field given. */
  readonly include?: ListFilter
  /** A film with any of these values is out. */
  readonly exclude?: ListFilter
  /** A film passes with every tag of `include`, not with one of them
   * (#3843). It says nothing of fewer than two tags. */
  readonly allTags?: boolean
  /** The offers a service counts by (#1177), as the Galeria's; the
   * default ones (subscription, free) when absent. Only with a service
   * (#1531). */
  readonly offerTypes?: ReadonlyArray<OfferType>
  /** Only the `[stats] top_rated_size` films of the highest IMDb rating,
   * the Galeria's "Os 250 de maior nota" (#658, #1531). */
  readonly topRated?: boolean
  /** Without the ones of `topRated` (#3173): every other title. */
  readonly notTopRated?: boolean
  /** Only the titles with a Nota do IMDb under this one (#3173). */
  readonly belowRating?: number
  /** Only the films rated up to this ClassInd badge by the stored chain,
   * the Galeria's "Classificação até" (#1102, #1531). */
  readonly maxAgeRating?: ClassIndRating
  /** Only the films rated above this badge by the same chain (#3175); one
   * with no rating is out, as under `maxAgeRating`. With both, both hold: a
   * child's limit stays over it. */
  readonly aboveAgeRating?: ClassIndRating
  /** Only the titles with fewer IMDb votes than this (#3175). */
  readonly belowVotes?: number
}

export interface Clause {
  readonly sql: string
  readonly params: ReadonlyArray<string | number>
}

const ITEM_FIELDS: readonly ListFilterField[] = [
  'countries',
  'languages',
  'people',
  'sagas',
  'composers',
  'studios',
]
const QID = /^Q\d+$/u

/** The kind of TMDB's entries a field takes too (#3820). */
const ENTRY_KIND: Partial<Record<ListFilterField, TmdbKind>> = {
  people: 'person',
  composers: 'person',
  studios: 'company',
}

const isItemOf = (field: ListFilterField, id: string) => {
  const kind = ENTRY_KIND[field]
  return (
    QID.test(id) || (kind !== undefined && tmdbNumberOf(kind, id) !== undefined)
  )
}

const listFiltersInvalid = (message: string) =>
  engineError('invalid_usage', message)

const valuesOf = (filter: ListFilter | undefined, field: ListFilterField) =>
  (filter?.[field] ?? []) as ReadonlyArray<string | number>

/** The filters of one value that are not a mark. */
const BOUNDS = [
  'belowRating',
  'maxAgeRating',
  'aboveAgeRating',
  'belowVotes',
] as const satisfies ReadonlyArray<keyof ListFilters>

/** Those of `filters` that are set. */
const boundsOf = (filters: ListFilters): ListFilters =>
  Object.fromEntries(
    BOUNDS.flatMap((key) =>
      filters[key] === undefined ? [] : [[key, filters[key]]],
    ),
  )

/** Whether neither side names a value, and neither the top 250, a Nota,
 * the votes nor an age rating is asked. */
export const isEmptyListFilters = (filters: ListFilters | undefined) =>
  filters === undefined ||
  (filters.topRated !== true &&
    filters.notTopRated !== true &&
    BOUNDS.every((key) => filters[key] === undefined) &&
    LIST_FILTER_FIELDS.every(
      (field) =>
        valuesOf(filters.include, field).length === 0 &&
        valuesOf(filters.exclude, field).length === 0,
    ))

/** Whether a service is asked, on either side. */
const servicesAsked = (filters: ListFilters) =>
  valuesOf(filters.include, 'services').length > 0 ||
  valuesOf(filters.exclude, 'services').length > 0

/** Whether a film needs every tag asked: of two or more. */
const needsAllTags = (filters: ListFilters) =>
  filters.allTags === true &&
  new Set(valuesOf(filters.include, 'tags')).size > 1

/** The values of a field a film needs one of, in as many lists as it has to
 * pass: one of every value, or one each when it needs them all. */
const eachAsked = <T>(
  filters: ListFilters,
  field: ListFilterField,
  values: ReadonlyArray<T>,
): ReadonlyArray<ReadonlyArray<T>> => {
  if (values.length === 0) return []
  return field === 'tags' && needsAllTags(filters)
    ? values.map((value) => [value])
    : [values]
}

/** The filters with each list once and the empty ones left out, as a
 * Session stores them. */
export const normalListFilters = (filters: ListFilters): ListFilters => {
  const side = (filter: ListFilter | undefined): ListFilter | undefined => {
    const entries = LIST_FILTER_FIELDS.flatMap((field) => {
      const values = [...new Set(valuesOf(filter, field))]
      return values.length === 0 ? [] : [[field, values] as const]
    })
    return entries.length === 0
      ? undefined
      : (Object.fromEntries(entries) as ListFilter)
  }
  const include = side(filters.include)
  const exclude = side(filters.exclude)
  const offers = [...new Set(filters.offerTypes ?? [])]
  return {
    ...(include !== undefined && { include }),
    ...(exclude !== undefined && { exclude }),
    ...(offers.length > 0 && servicesAsked(filters) && { offerTypes: offers }),
    ...(needsAllTags(filters) && { allTags: true }),
    ...(filters.topRated === true && { topRated: true }),
    ...(filters.notTopRated === true && { notTopRated: true }),
    ...boundsOf(filters),
  }
}

const isDecade = (value: unknown) =>
  Number.isInteger(value) && Number(value) % 10 === 0 && Number(value) >= 1800

/** What is wrong with a field's values; undefined when nothing is. */
function wrongValues(
  field: ListFilterField,
  values: unknown,
): string | undefined {
  if (!Array.isArray(values)) return `${field}: uma lista de valores`
  const all = (test: (value: unknown) => boolean, message: string) =>
    values.every(test) ? undefined : message
  if (field === 'kinds')
    return all(
      (kind) => FILTER_KINDS.some((known) => known === kind),
      `kinds: cada tipo é um de: ${FILTER_KINDS.join(', ')}`,
    )
  if (field === 'decades')
    return all(
      isDecade,
      'decades: cada década é o primeiro ano dela (1980 são os anos 80)',
    )
  if (field === 'releaseYears')
    return all(
      (year) => RELEASE_YEARS.some((known) => known === year),
      `o ano de lançamento é um de: ${RELEASE_YEARS.join(', ')}`,
    )
  if (field === 'services')
    return all(
      (id) => Number.isSafeInteger(id) && Number(id) > 0,
      'services: cada serviço é o id de um provedor do TMDB',
    )
  if (ITEM_FIELDS.includes(field)) {
    const wrong = values.map(String).find((id) => !isItemOf(field, id))
    return wrong === undefined
      ? undefined
      : `${field} leva itens do Wikidata (veio '${wrong}')`
  }
  return all(
    (value) => typeof value === 'string' && value.trim() !== '',
    `${field}: nome vazio`,
  )
}

/** What is wrong with the filters of one value: the offers, the age
 * ratings, the Nota and the votes. */
function wrongSingle(filters: ListFilters) {
  const { offerTypes, belowRating, belowVotes } = filters
  if (offerTypes?.some((type) => !OFFER_TYPES.includes(type)))
    return `cada tipo de oferta é um de: ${OFFER_TYPES.join(', ')}`
  const badges = [filters.maxAgeRating, filters.aboveAgeRating]
  if (badges.some((b) => b !== undefined && !CLASSIND_BADGES.includes(b)))
    return `a classificação é uma de: ${CLASSIND_BADGES.join(', ')}`
  if (belowRating !== undefined && !(belowRating >= 0 && belowRating <= 10))
    return 'a nota do IMDb vai de 0 a 10'
  if (
    belowVotes !== undefined &&
    !(Number.isInteger(belowVotes) && belowVotes >= 0)
  )
    return 'os votos são um número inteiro, 0 ou mais'
  return undefined
}

/** Fails `invalid_usage` on a value of the wrong shape: a decade that is
 * not a year ending in 0, an item that is not a QID, a service that is not
 * a provider id, an empty name. The names a config or the vocabulary must
 * know are checked by `listFilterClauses`. */
export const checkListFilters = (
  filters: ListFilters,
): Effect.Effect<void, EngineError> =>
  Effect.gen(function* () {
    const single = wrongSingle(filters)
    if (single !== undefined) return yield* listFiltersInvalid(single)
    for (const side of [filters.include, filters.exclude]) {
      if (side === undefined) continue
      for (const field of LIST_FILTER_FIELDS) {
        const values = valuesOf(side, field)
        const wrong = wrongValues(field, values)
        if (wrong !== undefined) return yield* listFiltersInvalid(wrong)
      }
    }
  })

const marks = (items: ReadonlyArray<unknown>) => items.map(() => '?').join(',')

type Queries = ReadonlyArray<readonly [string, ReadonlyArray<string | number>]>

const unionOf = (queries: Queries): Clause =>
  queries.length === 0
    ? { sql: '0', params: [] }
    : {
        sql: `f.id IN (${queries.map(([sql]) => sql).join(' UNION ')})`,
        params: queries.flatMap(([, params]) => params),
      }

/** A film of one of the Climas: the "Só de um Clima" test for those of tags
 * and genres, and for those of popularity its IMDb votes above (conhecido)
 * or below (desconhecido) the middle of the `[popularity]` log scale, where
 * the Clima's pull changes sign. The squared votes against `low × high`
 * keep the comparison in integers. */
function moodClause(moods: ReadonlyArray<Mood>, weights: Weights): Clause {
  const any: Clause[] = []
  const membership = moods.filter((mood) => mood.popularity === null)
  if (membership.length > 0) {
    const { sql, params } = moodMembership(membership, weights)
    any.push({ sql: `f.id IN (${sql})`, params })
  }
  const { votes_low: low, votes_high: high } = weights.popularity
  for (const mood of moods.filter((m) => m.popularity !== null))
    any.push({
      sql: `f.votos * f.votos ${mood.popularity === 'known' ? '>' : '<'} ?`,
      params: [low * high],
    })
  return any.length === 0
    ? { sql: '0', params: [] }
    : {
        sql: `(${any.map((clause) => clause.sql).join(' OR ')})`,
        params: any.flatMap((clause) => clause.params),
      }
}

const listClause = (sql: (marks: string) => string, values: Clause['params']) =>
  ({ sql: sql(marks(values)), params: values }) satisfies Clause

/** How the filters read. */
interface ClauseOptions {
  readonly awardStatus?: AwardStatus
  /** A page that may hold Séries de TV counts their creators as people. */
  readonly kind?: TitleKind
  /** The titles TMDB lists now for each studio only it has (#3820). */
  readonly studioTitles?: ReadonlyMap<string, ReadonlyArray<string>>
  readonly discovery?: DiscoveryIndex | null
  /** The titles on the page of each person (#4134). Explorar's; without it, as
   * in a Sessão, she has her titles in `PERSON_ROLES`. */
  readonly personTitles?: ReadonlyMap<string, ReadonlyArray<string>>
  /** A studio or a person of the Catálogo also has the titles TMDB credits it
   * on (#4128, #4149, #4227); with false, `arestas` alone. */
  readonly credits?: boolean
}

const either = (one: Clause, other: Clause): Clause => ({
  sql: `(${one.sql} OR ${other.sql})`,
  params: [...one.params, ...other.params],
})

/** The test of one field's values: a film with any of them. Fails
 * `invalid_usage` on a Clima or a tag outside the vocabulary and on a
 * prize or a curated list outside the config. */
const fieldClause = (
  db: Connection,
  field: Exclude<ListFilterField, 'services' | YearField>,
  values: ReadonlyArray<string | number>,
  {
    awardStatus,
    kind,
    studioTitles,
    discovery,
    personTitles,
    credits,
  }: Required<ClauseOptions>,
): Effect.Effect<Clause, EngineError | SqliteError, Environment> =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    switch (field) {
      case 'kinds': {
        const kinds = values.filter((value) => value !== 'anime')
        const any = [
          ...kinds.map(() => 'f.kind = ?'),
          ...(values.includes('anime') ? [ANIME_SQL] : []),
        ]
        const sql = any.length > 1 ? `(${any.join(' OR ')})` : any.join('')
        return { sql, params: kinds }
      }
      case 'animeTags':
      case 'animeSources':
      case 'demographics':
        return filmsClause(
          values.flatMap((value) => [
            ...(discovery?.[field].get(String(value))?.titles ?? []),
          ]),
        )
      case 'genres':
        return listClause(
          (m) =>
            `f.id IN (SELECT filme_id FROM generos_imdb WHERE genero IN (${m}))`,
          values,
        )
      case 'moods': {
        const { moods, warnings } = yield* resolveMoods(values.map(String))
        if (warnings.length > 0)
          return yield* listFiltersInvalid(warnings.join(' '))
        return moodClause(moods, weights)
      }
      case 'tags': {
        const { tags, warnings } = yield* resolveTags(db, values.map(String))
        if (warnings.length > 0)
          return yield* listFiltersInvalid(warnings.join(' '))
        return unionOf(tagMembership(tags, weights))
      }
      case 'countries':
      case 'languages': {
        // One id of a joined language or country stands for all of it.
        const { idsOf } = yield* readOrigins(field)
        return listClause(
          (m) =>
            field === 'countries'
              ? `f.id IN (SELECT film_id FROM main_countries WHERE country_id IN (${m}))`
              : `f.id IN (SELECT filme_id FROM idiomas_originais WHERE idioma_id IN (${m}))`,
          [...new Set(values.flatMap((id) => idsOf(String(id))))],
        )
      }
      case 'awards': {
        const { awards } = yield* readShelves
        const wrong = values.find((award) => !(String(award) in awards))
        if (wrong !== undefined)
          return yield* listFiltersInvalid(
            `o prêmio '${String(wrong)}' não é um prêmio da Galeria`,
          )
        if (!AWARD_STATUSES.includes(awardStatus))
          return yield* listFiltersInvalid(
            `o prêmio vale como ${AWARD_STATUSES.join(' ou ')}`,
          )
        return listClause(
          (m) =>
            `f.id IN (SELECT filme_id FROM arestas WHERE predicado IN ${predicatesOf(awardStatus)} AND entidade_id IN (${m}))`,
          values,
        )
      }
      case 'curatedLists': {
        const { lists } = yield* readShelves
        const wrong = values.find((list) => !(String(list) in lists))
        if (wrong !== undefined)
          return yield* listFiltersInvalid(
            `a lista '${String(wrong)}' não é uma lista curada`,
          )
        return listClause(
          (m) =>
            `f.id IN (SELECT filme_id FROM arestas WHERE predicado IN ('colecao', 'competicao') AND entidade_id IN (${m}))`,
          values,
        )
      }
      case 'sagas': {
        const wanted = new Set(values)
        const films = (yield* allSagas(db)).flatMap((saga) =>
          wanted.has(saga.id) ? saga.filmIds : [],
        )
        return {
          sql: 'f.id IN (SELECT value FROM json_each(?))',
          params: [JSON.stringify(films)],
        }
      }
      case 'composers':
      case 'studios': {
        const named = yield* withEntries(
          db,
          values.map(String),
          (items) => ({
            sql: `f.id IN (SELECT filme_id FROM arestas WHERE predicado = ? AND entidade_id IN (${marks(items)}))`,
            params: [CREDIT_PREDICATES[field], ...items],
          }),
          CREDIT_ROLES[field],
          studioTitles,
        )
        if (field !== 'studios' || !credits) return named
        const studios = yield* entitiesOf(db, values.map(String))
        return yield* orCredited(
          db,
          'company',
          [...new Set(studios.values())],
          named,
          [CREDIT_ROLES.studios],
        )
      }
      case 'people': {
        const roles =
          kind === 'show'
            ? [...PERSON_PREDICATES, LINK_PREDICATE.creator]
            : PERSON_PREDICATES
        const ids = values.map(String)
        const named = yield* withEntries(db, ids, (items) => ({
          sql: `f.id IN (SELECT filme_id FROM arestas WHERE entidade_id IN (${marks(items)}) AND predicado IN (${marks(roles)}))`,
          params: [...items, ...roles],
        }))
        const onPages = ids.flatMap((id) => personTitles.get(id) ?? [])
        if (onPages.length > 0) return either(named, filmsClause(onPages))
        if (!credits) return named
        const people = yield* entitiesOf(db, ids)
        return yield* orCredited(
          db,
          'person',
          [...new Set(people.values())],
          named,
          PERSON_ROLES,
        )
      }
    }
  })

/** The fields that are one set of years (#3175). */
const YEAR_FIELDS = ['decades', 'releaseYears'] as const
type YearField = (typeof YEAR_FIELDS)[number]
const isYearField = (field: ListFilterField): field is YearField =>
  YEAR_FIELDS.some((known) => known === field)

/** A film of one side's decades, of this year or of the last, by `today`;
 * nothing with none asked. */
function yearClause(filter: ListFilter | undefined, today: string): Clause[] {
  const { decades = [], releaseYears = [] } = filter ?? {}
  if (decades.length === 0 && releaseYears.length === 0) return []
  const now = Number(today.slice(0, 4))
  const years = releaseYears.map((year) => (year === 'this' ? now : now - 1))
  return [
    {
      sql: `(f.ano IS NOT NULL AND ((f.ano / 10) * 10 IN (${marks(decades)}) OR f.ano IN (${marks(years)})))`,
      params: [...decades, ...years],
    },
  ]
}

const without = ({ sql, params }: Clause): Clause => ({
  sql: `NOT (${sql})`,
  params,
})

/** The age rating's two sides and the votes'. */
const boundClauses = (filters: ListFilters): Clause[] => [
  ...(
    [
      [AGE_RATING_SQL, filters.maxAgeRating],
      [ABOVE_AGE_RATING_SQL, filters.aboveAgeRating],
    ] as const
  ).flatMap(([sql, badge]) =>
    badge === undefined
      ? []
      : [{ sql, params: [...CLASSIND_PROPERTIES, ratingAge(badge)] }],
  ),
  ...(filters.belowVotes === undefined
    ? []
    : [{ sql: 'f.votos < ?', params: [filters.belowVotes] }]),
]

/** The top 250, without them, and below a Nota do IMDb. */
function ratingClauses(filters: ListFilters, weights: Weights): Clause[] {
  const top = topRatedClause(weights)
  return [
    ...(filters.topRated === true ? [top] : []),
    ...(filters.notTopRated === true ? [without(top)] : []),
    // A title with no Nota is not below any.
    ...(filters.belowRating !== undefined
      ? [{ sql: 'f.nota_imdb < ?', params: [filters.belowRating] }]
      : []),
  ]
}

/** The SQL tests of the filters over `filmes f`, to AND with the others,
 * and the services part (null with no service asked). Fails as
 * `checkListFilters` and on a name outside the vocabulary or the config. */
export const listFilterClauses = (
  db: Connection,
  filters: ListFilters,
  {
    discovery = null,
    personTitles = new Map(),
    awardStatus = 'won',
    kind = 'film',
    studioTitles = new Map(),
    credits = true,
  }: ClauseOptions = {},
): Effect.Effect<
  {
    readonly clauses: ReadonlyArray<Clause>
    readonly services: ServiceFilter | null
  },
  EngineError | SqliteError,
  Environment | Run
> =>
  Effect.gen(function* () {
    yield* checkListFilters(filters)
    const { today } = yield* Run
    const options = {
      awardStatus,
      kind,
      studioTitles,
      discovery,
      personTitles,
      credits,
    }
    const clauses: Clause[] = [
      ...yearClause(filters.include, today),
      ...yearClause(filters.exclude, today).map(without),
    ]
    for (const field of LIST_FILTER_FIELDS) {
      if (field === 'services' || isYearField(field)) continue
      const include = [...new Set(valuesOf(filters.include, field))]
      const exclude = [...new Set(valuesOf(filters.exclude, field))]
      for (const values of eachAsked(filters, field, include))
        clauses.push(yield* fieldClause(db, field, values, options))
      if (exclude.length > 0) {
        const clause = yield* fieldClause(db, field, exclude, options)
        clauses.push(without(clause))
      }
    }
    clauses.push(...ratingClauses(filters, (yield* Environment).weights))
    clauses.push(...boundClauses(filters))
    const services = (filter: ListFilter | undefined) => {
      const ids = (filter?.services ?? []).map(Number)
      return ids.length === 0 ? null : new Set(ids)
    }
    const include = services(filters.include)
    const exclude = services(filters.exclude)
    return {
      clauses,
      services:
        include === null && exclude === null
          ? null
          : {
              include,
              exclude,
              ...(filters.offerTypes !== undefined && {
                types: filters.offerTypes,
              }),
            },
    }
  })

/** The label of each value that is not its own: the Wikidata items, the
 * prizes, the curated lists and the services, by id. */
export const listFilterNames = (
  db: Connection,
  filters: ListFilters,
): Effect.Effect<
  Readonly<Record<string, string>>,
  EngineError | SqliteError,
  Environment
> =>
  Effect.gen(function* () {
    const names: Record<string, string> = {}
    const all = (field: ListFilterField) => [
      ...valuesOf(filters.include, field),
      ...valuesOf(filters.exclude, field),
    ]
    const items = [...new Set(ITEM_FIELDS.flatMap(all).map(String))]
    if (items.length > 0)
      for (const row of yield* db.all(
        `SELECT e.id, coalesce(r.pt, e.rotulo) AS rotulo FROM entidades e
           LEFT JOIN rotulos_wikidata r ON r.item = e.id
           WHERE e.id IN (SELECT value FROM json_each(?))`,
        JSON.stringify(items),
      ))
        names[text(row, 'id')] = text(row, 'rotulo')
    for (const [id, name] of yield* entryNames(db, items)) names[id] = name
    const sagas = all('sagas').map(String)
    if (sagas.length > 0) {
      const labels = yield* sagaLabels
      for (const id of sagas) names[id] = labels.get(id) ?? names[id] ?? id
    }
    const languages = all('languages').map(String)
    if (languages.length > 0)
      for (const row of yield* db.all(
        `SELECT idioma_id, min(rotulo) AS rotulo FROM idiomas_originais
           WHERE idioma_id IN (SELECT value FROM json_each(?)) GROUP BY idioma_id`,
        JSON.stringify(languages),
      ))
        names[text(row, 'idioma_id')] ??= text(row, 'rotulo')
    for (const field of ['countries', 'languages'] as const) {
      const ids = all(field).map(String)
      if (ids.length > 0)
        for (const [id, name] of yield* originNames(db, field, ids))
          names[id] = name
    }
    if (all('awards').length > 0 || all('curatedLists').length > 0) {
      const { awards, lists } = yield* readShelves
      for (const id of all('awards').map(String))
        if (awards[id] !== undefined) names[id] = awards[id].win
      for (const id of all('curatedLists').map(String))
        if (lists[id] !== undefined) names[id] = lists[id].name
    }
    if (all('services').length > 0)
      for (const service of yield* browseServices)
        names[String(service.id)] = service.name
    return names
  })

const YEAR_LABELS: Readonly<Record<string, string>> = {
  this: 'este ano',
  last: 'ano passado',
}

const KIND_LABELS: Readonly<Record<string, string>> = {
  film: 'filmes',
  show: 'séries',
  anime: 'anime',
}

/** The fields whose values have names of their own. */
const FIXED_LABELS: Partial<
  Record<ListFilterField, Readonly<Record<string, string>>>
> = { kinds: KIND_LABELS, releaseYears: YEAR_LABELS }

/** How one value reads. */
const valueText = (
  field: ListFilterField,
  value: string | number,
  names: Readonly<Record<string, string>>,
): string => {
  if (field === 'genres') return genreInPortuguese(String(value))
  if (field === 'decades') return `anos ${String(value)}`
  if (field === 'tags') return tagText({ name: String(value), label: null })
  if (field === 'services')
    return names[String(value)] ?? `serviço ${String(value)}`
  const fixed = FIXED_LABELS[field] ?? names
  return fixed[String(value)] ?? String(value)
}

const TOP_RATED_LABEL = 'os 250 de maior nota'

/** How the label says an offer type. */
const OFFER_LABELS: Readonly<Record<OfferType, string>> = {
  subscription: 'assinatura',
  free: 'grátis',
  rent: 'aluguel',
  buy: 'compra',
}

/** "só Drama ou Comédia, anos 1990; sem Terror, Netflix": the included
 * fields (each one's values with "ou"), then the excluded values. */
export const listFiltersLabel = (
  filters: ListFilters,
  names: Readonly<Record<string, string>> = {},
): string => {
  const side = (filter: ListFilter | undefined, or: boolean) =>
    LIST_FILTER_FIELDS.flatMap((field) => {
      // The years are one set (#3175), said with the decades.
      if (field === 'releaseYears') return []
      const fields = field === 'decades' ? YEAR_FIELDS : [field]
      const values = fields.flatMap((each) =>
        valuesOf(filter, each).map((v) => valueText(each, v, names)),
      )
      if (values.length === 0) return []
      if (!or) return values
      const every = field === 'tags' && needsAllTags(filters)
      return [values.join(every ? ' e ' : ' ou ')]
    })
  const include = [
    ...side(filters.include, true),
    ...(filters.topRated === true ? [TOP_RATED_LABEL] : []),
    ...(filters.belowRating !== undefined
      ? [`nota abaixo de ${ratingText(filters.belowRating)} no IMDb`]
      : []),
    ...(filters.maxAgeRating !== undefined
      ? [`classificação até ${filters.maxAgeRating}`]
      : []),
    ...(filters.belowVotes !== undefined
      ? [`menos de ${integerText(filters.belowVotes)} votos no IMDb`]
      : []),
    ...(filters.aboveAgeRating !== undefined
      ? [`classificação acima de ${filters.aboveAgeRating}`]
      : []),
  ]
  const exclude = [
    ...side(filters.exclude, false),
    ...(filters.notTopRated === true ? [TOP_RATED_LABEL] : []),
  ]
  const offers = (filters.offerTypes ?? []).map((type) => OFFER_LABELS[type])
  return [
    ...(include.length > 0 ? [`só ${include.join(', ')}`] : []),
    ...(exclude.length > 0 ? [`sem ${exclude.join(', ')}`] : []),
    ...(offers.length > 0 ? [`conta ${offers.join(' ou ')}`] : []),
  ].join('; ')
}
