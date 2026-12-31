import {
  discoveryIndex,
  discoveryOptions,
  usesDiscovery,
} from './anime-discovery.ts'
import { Context, Effect } from 'effect'
import type { Link } from '../evidence/ruler.ts'
import {
  type EngineError,
  Environment,
  engineError,
} from '../runtime/EngineError.ts'
import { num, text, LINK_PREDICATE, numOrNull } from '../sqlite/row.ts'
import { originOptions, type OriginOption } from './origins.ts'
import {
  Sqlite,
  type KeptValues,
  type SqliteError,
  type Connection,
  otherReleases,
} from '../sqlite/Sqlite.ts'
import { isShownSql } from './shown-entry.ts'
import { searchEntities, titleClause } from './search.ts'
import { cachedRead, Run } from '../runtime/Run.ts'
import { visibleFilmList } from '../social/lists.ts'
import { resolvePerson } from '../people/people.ts'
import { searchKey } from './search-key.ts'
import { genreFilms, passing } from './tag-films.ts'
import {
  companyTitles,
  filmsClause,
  studioOf,
  tmdbNumberOf,
} from './tmdb-credits.ts'
import {
  backsAny,
  groupedTags,
  readTagGroups,
  type GroupedTag,
  type BrowseTagGroup,
} from './tag-groups.ts'
import {
  popularTags,
  readMoods,
  tagMatch,
  tagsNamed,
  type TagMatch,
} from '../recommendation/preferences.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import type { Outcome } from '../runtime/outcome.ts'
import { ON_DEMAND_CONCURRENCY } from '../sources/concurrency.ts'
import { nameTitles } from './film-page.ts'
import { similarList } from '../recommendation/similar-titles.ts'
import { titleKindOf, titleKindSql, type TitleKindMark } from './title-kind.ts'
import {
  browseServices,
  OFFER_TYPES,
  type OfferType,
  streamingOn,
  type ServiceFilter,
  walkServices,
  type BrowseService,
  type BrowseStreaming,
  type Position,
  shelfClauses,
  shelfOptions,
  type ShelfOptions,
  type ShelfRequest,
  FACET_FIELD,
  type FacetRef,
  listFilterClauses,
  type Clause,
  type ListFilter,
  type ListFilters,
  type FilterKind,
  type ReleaseYear,
} from './list-filters.ts'
import {
  AGE_RATING_SQL,
  CLASSIND_BADGES,
  CLASSIND_PROPERTIES,
  ratingAge,
  type ClassIndRating,
} from './credits.ts'
import {
  type SecondTitle,
  genreInPortuguese,
  imdbGenresOf,
  titlesSql,
  secondOf,
} from './title.ts'
import {
  type StoredPrediction,
  type StoredSet,
  storedPredictions,
} from './predicted.ts'

// The people row of the Galeria's title search (#1477): up to 6 people the Catálogo search finds for the query,
// each with the role they have in the most films, so the screen can show them above the covers.

/** The people in the row, at most. */
const BROWSE_PEOPLE = 6

/** The links a person has, in `LINK_PREDICATE` order: a tie between two
 * goes to the first. */
const PERSON_ROLES = [
  'director',
  'writer',
  'cast',
  'cinematography',
  'producer',
  'creator',
] as const satisfies ReadonlyArray<Link>
type PersonRole = (typeof PERSON_ROLES)[number]

export interface BrowsePerson {
  /** The Wikidata item. */
  readonly id: string
  readonly name: string
  /** The role they have in the most films of the Catálogo. */
  readonly role: PersonRole
}

/** The people `query` finds, in the search's order, with their main role. */
const browsePeople = (
  query: string,
): Effect.Effect<BrowsePerson[], EngineError | SqliteError, Sqlite> =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    return yield* sqlite.read((db) =>
      Effect.gen(function* () {
        const found = yield* searchEntities(db, query, 'person', BROWSE_PEOPLE)
        return yield* Effect.forEach(found, (person) =>
          db
            .all(
              `SELECT predicado, count(DISTINCT filme_id) AS n FROM arestas
               WHERE entidade_id = ?1
                 AND predicado IN (SELECT value FROM json_each(?2))
               GROUP BY predicado`,
              person.id,
              JSON.stringify(PERSON_ROLES.map((role) => LINK_PREDICATE[role])),
            )
            .pipe(
              Effect.map((rows): BrowsePerson => {
                const films = new Map(
                  rows.map((row) => [text(row, 'predicado'), num(row, 'n')]),
                )
                const count = (role: PersonRole) =>
                  films.get(LINK_PREDICATE[role]) ?? 0
                const role = PERSON_ROLES.reduce((best, next) =>
                  count(next) > count(best) ? next : best,
                )
                return { id: person.id, name: person.label, role }
              }),
            ),
        )
      }),
    )
  })

// The Galeria (#554, map #452): one page of the whole Catálogo, filtered and in a fixed order, for browsing. The
// nota-7 and candidate vote floors are Recomendação rules, so they do not apply here; the rating order has its own
// vote floor from `[stats] top_rated_min_votes`. Every filter is optional and they combine with AND. A page is of
// one kind, films unless it asks for Séries de TV (#531). Read-only and open to any Dono.
//
// Pages follow an opaque cursor: the sort, the last film's sort key and its id, so a page starts right after the
// last one with no repeat and no gap (keyset paging: `id` breaks every tie; rating uses votes before the id).
//
// A title query `q` (#1477) keeps the films one of whose titles has it, by the Catálogo search's index and rules,
// ANDed with every other filter, and the page also names the people the search finds.

export const BROWSE_SORTS = [
  'votes',
  'rating',
  'year',
  'oldest',
  'shortest',
  'longest',
  'title',
  'predicted',
] as const
export type BrowseSort = (typeof BROWSE_SORTS)[number]

/** Films a page when the request names no limit, and the most it may. */
export const BROWSE_LIMIT = 24
export const BROWSE_LIMIT_MAX = 60

/** The Galeria's kinds (#531, #2713): films, Séries de TV, every Título
 * on one page, or the Anime, films and Séries de TV together. */
export const BROWSE_KINDS = ['film', 'show', 'all', 'anime'] as const
export type BrowseKind = (typeof BROWSE_KINDS)[number]

/** The titles most like `id`, a title's (`similarList`), without what a Veto
 * of whoever is logged in removes. */
export interface SimilarRef {
  readonly kind: 'similar'
  readonly id: string
}

export type BrowseWithin = FacetRef | SimilarRef

export interface BrowseRequest extends ShelfRequest {
  readonly requiredCuratedList?: string
  /** Only the titles of a studio, a country or an original language, whose
   * page this is (#3817). It narrows whatever the filters ask, one of its
   * own field too, which `include` would join. Or only the titles most
   * like one (#3841), always in the Parecido's order, whatever `sort` says. */
  readonly within?: BrowseWithin | undefined
  /** Films, Séries de TV (#531), every Título (`all`) or the Anime
   * (#2713); each title on the page says its kind. It joins the kinds of
   * `include` (#3172). With no kind here, in `include` or in `exclude`, a
   * page is of films, as the MCP has always had it. */
  readonly kind?: BrowseKind
  /** A title, as the Dono types it (#1477): only the titles one of whose
   * titles (Brazilian, original, akas) has it, folded as `searchCatalog`
   * folds it; under 2 letters, ignored. */
  readonly q?: string
  /** IMDb genres as `generos_imdb` names them ("Drama"): any of them. */
  readonly genres?: ReadonlyArray<string>
  /** Climas of `moods.toml`, by name: a film of any of them, by the test of
   * "Só de um Clima" (`only_mood`); conhecido and desconhecido keep the films
   * above or below the `[popularity]` midpoint of the IMDb votes (#557). */
  readonly moods?: ReadonlyArray<string>
  /** The first and the last year, both kept. */
  readonly since?: number
  readonly until?: number
  /** A country's Wikidata item: the film's País do filme (#1155). */
  readonly country?: string
  /** An original language's Wikidata item. */
  readonly language?: string
  readonly minRating?: number
  /** Only the titles with a Nota do IMDb under this one (#3173), never
   * with `minRating`. */
  readonly belowRating?: number
  /** Without "Os 250 de maior nota" (#3173): every other title. */
  readonly notTopRated?: boolean
  /** Only the titles with every tag of `include`, not with one of them
   * (#3843). */
  readonly allTags?: boolean
  readonly minVotes?: number
  /** Only the titles with fewer IMDb votes than this (#3175), never with
   * `minVotes`. */
  readonly belowVotes?: number
  /** "Classificação até" (#1102): only the films whose age rating, by the
   * stored part of the `child` chain, is at most this ClassInd badge:
   * ClassInd (Wikidata's, else TMDB's BR) beats every other system, else
   * the highest of the others holds. A film with no rating the table
   * takes, or an IMDb adult, is out; nothing is asked on demand. */
  readonly maxAgeRating?: ClassIndRating
  /** Only the films rated above this badge (#3175), by the same chain; one
   * with no rating is out. */
  readonly aboveAgeRating?: ClassIndRating
  /** Slug, name or alias of the Pessoa `seen`, `onWatchlist` and
   * `notOnWatchlist` are about; the logged-in Dono when absent. */
  readonly person?: string
  /** Only the films she has a Já visto of, or only the others. */
  readonly seen?: 'seen' | 'unseen'
  /** Only the films on her current Watchlist she has not seen. */
  readonly onWatchlist?: boolean
  /** Only the films `onWatchlist` would leave out (#3175): the ones not on
   * it, and the ones on it she has seen. */
  readonly notOnWatchlist?: boolean
  /** A Lista visible to the viewer (#1693). */
  readonly filmList?: string
  /** Verified titles from a programme. An empty set must match nothing. */
  readonly filmIds?: readonly string[]
  /** Streaming services, by TMDB provider id: only the films one of them
   * offers in Brazil by subscription, free or with ads, looked for on
   * demand up to `[watch_providers] reach` films a page (#559). */
  readonly services?: ReadonlyArray<number>
  /** With a service filter, the offers that count (#1177): `subscription`,
   * `free` (free or with ads), `rent` and `buy`. Absent or empty, the
   * first two, as before; with no service asked, it changes nothing. */
  readonly offerTypes?: ReadonlyArray<OfferType>
  /** "Este ano" or "Ano passado" (#1177): the films of `Today`'s year, or
   * of the year before it. It joins `include.releaseYears`, one set with the
   * decades (#3175); with `since` and `until`, all hold. */
  readonly releaseYear?: ReleaseYear
  /** The duration, in minutes (#1639), by the rule of the Restrições: the
   * maximum keeps a title with no duration out, as the Duração máxima
   * does, and the minimum keeps it in, as the Duração mínima does. A Série
   * de TV's is its episodes' (#512): the IMDb runtime of the show, else
   * the median of its episodes'. */
  readonly minDuration?: number
  readonly maxDuration?: number
  /** The list filters (#988): the values to include, OR within a field
   * and AND across fields, with the single-value fields above joining
   * their field's list; and the values to exclude, any of which takes the
   * film out. */
  readonly include?: ListFilter
  readonly exclude?: ListFilter
  /** `votes` (the default), `rating`, `year`, `longest` and `predicted`
   * go from the highest, `oldest`, `shortest` and `title` from the lowest;
   * a film with no value goes last. `rating` keeps only titles with
   * `[stats] top_rated_min_votes` votes unless `minVotes` replaces the floor;
   * ties go by votes, then id. `predicted` is the safe score of the
   * Pessoa's Nota prevista (#1702; `person`, else the logged-in Dono), from
   * her stored set (#1703): every film with one that passes the filters
   * and she has not rated, then the ones with none, by votes. */
  readonly sort?: BrowseSort
  /** 1 to `BROWSE_LIMIT_MAX`. */
  readonly limit?: number
  /** The `next` of the page before. */
  readonly cursor?: string
}

export interface BrowseFilm extends TitleKindMark, SecondTitle {
  readonly id: string
  readonly title: string
  readonly year: number | null
  readonly runtime: number | null
  readonly rating: number | null
  readonly votes: number
  /** Its IMDb genres, in Portuguese, in the IMDb's order. */
  readonly genres: ReadonlyArray<string>
  /** Under the `predicted` order: her Nota prevista, null with none. */
  readonly predicted?: number | null
  /** Under the `predicted` order, with a Nota prevista: how sure it is,
   * 0 to 1 (#1702). */
  readonly confidence?: number | null
  /** Under the `predicted` order, with a Nota prevista: the safe score
   * the order goes by, the prediction minus its doubt (#1702). */
  readonly safe?: number | null
}

export interface BrowsePage {
  readonly films: ReadonlyArray<BrowseFilm>
  /** The cursor of the next page, or null on the last. */
  readonly next: string | null
  /** How many films pass the filters, on every page; the rating order's
   * vote floor is included, the streaming filter is not counted. */
  readonly total: number
  /** Under the streaming filter, how far the pages looked. */
  readonly streaming?: BrowseStreaming
  /** With `services` asked: the source's warnings (no key, a failure). */
  readonly warnings?: ReadonlyArray<string>
  /** With a title query of 2 letters or more (#1477): up to 6 people the
   * Catálogo search finds for it, each with their main role. */
  readonly people?: ReadonlyArray<BrowsePerson>
  /** Under the `predicted` order (#1703): `computing` until her first
   * stored set is there, and the page is then Mais votados (its cursor
   * goes on in that order); `total` counts the films she has not rated
   * when it is not. */
  readonly predicted?: { readonly computing: boolean }
}

export interface BrowseOption {
  /** The value the request takes: the IMDb genre name or the Wikidata
   * item. */
  readonly id: string
  /** In Portuguese. */
  readonly label: string
  /** How many films of the Catálogo have it. */
  readonly films: number
}

export interface BrowseOptions extends ShelfOptions {
  readonly animeTags?: readonly BrowseOption[]
  readonly animeSources?: readonly BrowseOption[]
  readonly demographics?: readonly BrowseOption[]
  readonly genres: ReadonlyArray<BrowseOption>
  readonly countries: ReadonlyArray<OriginOption>
  readonly languages: ReadonlyArray<OriginOption>
  /** The Climas' names, in `moods.toml`'s order (#557). */
  readonly moods: ReadonlyArray<string>
  /** The streaming services the filter offers (#559). */
  readonly services: ReadonlyArray<BrowseService>
}

/** The release order's key (#1701), text so it fits the keyset cursor:
 * the year, then 1 for a film with a full release date (`estreias`), its
 * day, and the votes, each of fixed width. `rel` is the film's `estreias`
 * row; a film without one uses the year alone. */
const releaseKey = (noYear: number, votes: string): string =>
  `printf('%04d%d%s%010d', coalesce(f.ano, ${noYear}),
    CASE WHEN length(rel.data) = 10 THEN 1 ELSE 0 END,
    CASE WHEN length(rel.data) = 10 THEN replace(rel.data, '-', '') ELSE '00000000' END,
    ${votes})`

/** The sort key of each SQL order, never null (a film with no value
 * last), its direction, and whether it reads the film's `estreias` row.
 * Mais novos (#1701) goes by the year, then in it the films with a full
 * release date, the newest first, then the year-only ones; Mais antigos is
 * the reverse. A tie in both goes to the most voted. */
export const SORT_KEY: Readonly<
  Record<
    Exclude<BrowseSort, 'predicted'>,
    {
      readonly key: string
      readonly desc: boolean
      readonly release?: true
    }
  >
> = {
  votes: { key: 'f.votos', desc: true },
  rating: { key: 'coalesce(f.nota_imdb, -1)', desc: true },
  year: { key: releaseKey(0, 'f.votos'), desc: true, release: true },
  oldest: {
    key: releaseKey(9999, '9999999999 - f.votos'),
    desc: false,
    release: true,
  },
  shortest: { key: 'coalesce(f.duracao_min, 99999)', desc: false },
  longest: { key: 'coalesce(f.duracao_min, -1)', desc: true },
  title: { key: 'f.chave_titulo', desc: false },
}

/** The orders whose key is text. */
const TEXT_KEYED: ReadonlyArray<BrowseSort> = ['title', 'year', 'oldest']

/** The orders with a secondary key before the id (`Position.tie`): the
 * vote count under `rating` and under `predicted` (#1723). */
const TIED: ReadonlyArray<BrowseSort> = ['rating', 'predicted']

/** The sort, the last film's sort key and id, its tie under a `TIED`
 * order, and under the streaming filter how many films the pages looked
 * at so far. */
type Cursor =
  | readonly [BrowseSort, number | string, string]
  | readonly [BrowseSort, number | string, string, number]
  | readonly [BrowseSort, number | string, string, number, number]

const encodeCursor = (cursor: Cursor) =>
  Buffer.from(JSON.stringify(cursor)).toString('base64url')

function decodeCursor(cursor: string, sort: BrowseSort): Cursor | null {
  try {
    const value: unknown = JSON.parse(
      Buffer.from(cursor, 'base64url').toString('utf8'),
    )
    if (
      Array.isArray(value) &&
      ((value.length === 3 && !TIED.includes(sort)) ||
        (value.length === 4 && Number.isSafeInteger(value[3])) ||
        (value.length === 5 &&
          TIED.includes(sort) &&
          Number.isSafeInteger(value[3]) &&
          Number.isSafeInteger(value[4]))) &&
      value[0] === sort &&
      typeof value[1] === (TEXT_KEYED.includes(sort) ? 'string' : 'number') &&
      typeof value[2] === 'string'
    )
      return value as unknown as Cursor
  } catch {
    // Not base64 of JSON: the same answer as a well-formed foreign cursor.
  }
  return null
}

const invalid = (message: string) => engineError('invalid_usage', message)

const isCount = (n: number | undefined) =>
  n === undefined || (Number.isInteger(n) && n >= 0)

/** The Watchlist signal's: a film she has seen is no longer on it. */
const ON_WATCHLIST = `EXISTS (SELECT 1 FROM watchlist w WHERE w.pessoa = ? AND w.filme_id = f.id)
  AND NOT EXISTS (SELECT 1 FROM ja_vistos j WHERE j.pessoa = ? AND j.filme_id = f.id)`

/** The WHERE clause of the filters, with its parameters. */
function filtersOf(
  request: BrowseRequest,
  person: string | null,
  clauses: ReadonlyArray<Clause>,
): { where: string[]; params: Array<string | number> } {
  const where = clauses.map((clause) => clause.sql)
  const params: Array<string | number> = clauses.flatMap(
    (clause) => clause.params,
  )
  if (request.filmIds !== undefined) {
    const films = filmsClause(request.filmIds)
    where.push(films.sql)
    params.push(...films.params)
  }
  if (request.since !== undefined) {
    where.push('f.ano >= ?')
    params.push(request.since)
  }
  if (request.until !== undefined) {
    where.push('f.ano <= ?')
    params.push(request.until)
  }
  if (request.minRating !== undefined) {
    where.push('f.nota_imdb >= ?')
    params.push(request.minRating)
  }
  if (request.minVotes !== undefined) {
    where.push('f.votos >= ?')
    params.push(request.minVotes)
  }
  if (request.maxAgeRating !== undefined) {
    where.push(AGE_RATING_SQL)
    params.push(...CLASSIND_PROPERTIES, ratingAge(request.maxAgeRating))
  }
  if (person !== null && request.seen !== undefined) {
    where.push(
      `${request.seen === 'seen' ? '' : 'NOT '}EXISTS (
         SELECT 1 FROM ja_vistos j WHERE j.pessoa = ? AND j.filme_id = f.id)`,
    )
    params.push(person)
  }
  if (person !== null)
    for (const [asked, not] of [
      [request.onWatchlist, ''],
      [request.notOnWatchlist, 'NOT '],
    ] as const) {
      if (asked !== true) continue
      where.push(`${not}(${ON_WATCHLIST})`)
      params.push(person, person)
    }
  // Last, so only the titles the filters keep are tested; and a request with no filter at all still has a WHERE.
  where.push(isShownSql('f.id'))
  return { where, params }
}

/** The offer types are of their list (#1177). */
const checkedOffers = (
  request: Pick<BrowseRequest, 'offerTypes'>,
): Effect.Effect<void, EngineError> =>
  request.offerTypes?.some((type) => !OFFER_TYPES.includes(type))
    ? invalid(`cada tipo de oferta é um de: ${OFFER_TYPES.join(', ')}`)
    : Effect.void

/** The Nota and the votes each go from a value or under it, never both
 * (#3173, #3175). */
const checkedBounds = (
  request: Pick<
    BrowseRequest,
    'minRating' | 'belowRating' | 'minVotes' | 'belowVotes'
  >,
): Effect.Effect<void, EngineError> => {
  if (request.minRating !== undefined && request.belowRating !== undefined)
    return invalid(
      'a nota é a partir de um valor (minRating) ou abaixo dele (belowRating), nunca os dois',
    )
  if (request.minVotes !== undefined && request.belowVotes !== undefined)
    return invalid(
      'os votos são a partir de um número (minVotes) ou menos que ele (belowVotes), nunca os dois',
    )
  return Effect.void
}

/** The durations are whole minutes, 1 or more (#1639). */
const checkedDurations = (
  request: Pick<BrowseRequest, 'minDuration' | 'maxDuration'>,
): Effect.Effect<void, EngineError> =>
  [request.minDuration, request.maxDuration].every(
    (n) => n === undefined || (Number.isInteger(n) && n >= 1),
  )
    ? Effect.void
    : invalid('a duração é um número inteiro de minutos, 1 ou mais')

/** The request's checks and its cursor. */
type BrowseWindow = { sort: BrowseSort; limit: number; after: Cursor | null }

const checked = (
  request: BrowseRequest,
): Effect.Effect<BrowseWindow, EngineError> =>
  Effect.gen(function* () {
    const sort =
      request.within?.kind === 'similar' ? 'votes' : (request.sort ?? 'votes')
    if (!BROWSE_SORTS.includes(sort))
      return yield* invalid(`a ordem é uma de: ${BROWSE_SORTS.join(', ')}`)
    if (request.kind !== undefined && !BROWSE_KINDS.includes(request.kind))
      return yield* invalid(`o tipo é um de: ${BROWSE_KINDS.join(', ')}`)
    const limit = request.limit ?? BROWSE_LIMIT
    if (!Number.isInteger(limit) || limit < 1 || limit > BROWSE_LIMIT_MAX)
      return yield* invalid(`o limite da página vai de 1 a ${BROWSE_LIMIT_MAX}`)
    if (
      !isCount(request.minVotes) ||
      !isCount(request.since) ||
      !isCount(request.until) ||
      (request.minRating !== undefined &&
        !(request.minRating >= 0 && request.minRating <= 10))
    )
      return yield* invalid(
        'os anos e os votos são inteiros, e a nota mínima vai de 0 a 10',
      )
    yield* checkedBounds(request)
    if (
      request.maxAgeRating !== undefined &&
      !CLASSIND_BADGES.includes(request.maxAgeRating)
    )
      return yield* invalid(
        `a classificação é uma de: ${CLASSIND_BADGES.join(', ')}`,
      )
    yield* checkedOffers(request)
    yield* checkedDurations(request)
    // Under the `predicted` order, a Mais votados cursor goes on with the
    // page that was computing (#1703).
    const after =
      request.cursor === undefined
        ? null
        : (decodeCursor(request.cursor, sort) ??
          (sort === 'predicted' ? decodeCursor(request.cursor, 'votes') : null))
    if (request.cursor !== undefined && after === null)
      return yield* invalid('o cursor não é de uma página desta ordem')
    return { sort, limit, after }
  })

type SqlRow = Parameters<typeof text>[0]

/** A film of the order, with its place in it. */
interface Row {
  readonly id: string
  readonly position: Position
  readonly row: SqlRow
  /** Under the `predicted` order, her Nota prevista. */
  readonly predicted?: StoredPrediction | null
}

/** `rowsAfter` of a title query by votes (#3816), over the other filters:
 * the films their own titles find, then the ones only a title of another country does. The film the
 * cursor names says which of the two the page goes on in. */
const ownTitlesFirst =
  (
    { own, others }: Record<'own' | 'others', Clause>,
    {
      where,
      params,
    }: { readonly where: ReadonlyArray<string>; readonly params: Params },
  ): Pager['fetch'] =>
  (after, n) =>
    Effect.gen(function* () {
      const inOthers =
        after !== null &&
        (yield* (yield* Sqlite).read((db) =>
          db.get(
            `SELECT 1 FROM filmes f WHERE ${own.sql} AND f.id = ?`,
            ...own.params,
            after.id,
          ),
        )) === undefined
      const rows = inOthers
        ? []
        : yield* rowsAfter(
            'votes',
            [...where, own.sql],
            [...params, ...own.params],
          )(after, n)
      if (rows.length === n) return rows
      const rest = yield* rowsAfter(
        'votes',
        [...where, others.sql, `NOT ${own.sql}`],
        [...params, ...others.params, ...own.params],
      )(inOthers ? after : null, n - rows.length)
      return [...rows, ...rest]
    })

/** The pages of a title query by votes. A film whose title in another
 * country is the whole query, the most voted of them, is always on the first
 * one: partial matches of the films' own titles do not push it out. Under
 * the streaming filter (`walked`) the walk alone says what a page has. */
const titlePager = (
  title: NonNullable<ReturnType<typeof titleClause>>,
  untitled: { readonly where: ReadonlyArray<string>; readonly params: Params },
  { limit, after }: Pick<BrowseWindow, 'limit' | 'after'>,
  walked: boolean,
) =>
  Effect.gen(function* () {
    const { where, params } = untitled
    const [pinned] =
      walked || limit < 2
        ? []
        : yield* rowsAfter(
            'votes',
            [...where, title.whole.sql],
            [...params, ...title.whole.params],
          )(null, 1)
    const rest =
      pinned === undefined || after === null
        ? untitled
        : { where: [...where, 'f.id <> ?'], params: [...params, pinned.id] }
    return { fetch: ownTitlesFirst(title, rest), pinned }
  })

/** The filtered films in the order, after `after`, up to `n`. */
const rowsAfter =
  (
    sort: Exclude<BrowseSort, 'predicted'>,
    where: ReadonlyArray<string>,
    params: Params,
  ) =>
  (after: Position | null, n: number) => {
    const { key, desc, release } = SORT_KEY[sort]
    const page = [...where]
    const pageParams = [...params]
    if (after !== null) {
      if (sort === 'rating') {
        page.push(
          `(${key} < ? OR (${key} = ? AND (f.votos < ? OR (f.votos = ? AND f.id > ?))))`,
        )
        pageParams.push(
          after.key,
          after.key,
          after.tie ?? 0,
          after.tie ?? 0,
          after.id,
        )
      } else {
        page.push(`(${key} ${desc ? '<' : '>'} ? OR (${key} = ? AND f.id > ?))`)
        pageParams.push(after.key, after.key, after.id)
      }
    }
    return Effect.gen(function* () {
      const rows = yield* (yield* Sqlite).read((db) =>
        db.all(
          `SELECT f.id, ${titlesSql('f')}, f.ano, f.duracao_min, f.nota_imdb, f.votos, ${titleKindSql('f')},
                    ${key} AS chave
             FROM filmes f
             ${release ? 'LEFT JOIN estreias rel ON rel.filme_id = f.id' : ''}
             WHERE ${page.join(' AND ')}
             ORDER BY chave ${desc ? 'DESC' : 'ASC'}${sort === 'rating' ? ', f.votos DESC' : ''}, f.id
             LIMIT ?`,
          ...pageParams,
          n,
        ),
      )
      return rows.map((row): Row => ({
        row,
        id: text(row, 'id'),
        position: {
          key: row.chave as number | string,
          id: text(row, 'id'),
          ...(sort === 'rating' && { tie: num(row, 'votos') }),
        },
      }))
    })
  }

type Params = ReadonlyArray<string | number>

/** The SQL order of a sort that has one; `predicted` never reaches it. */
const sortKeyed = (sort: BrowseSort): Exclude<BrowseSort, 'predicted'> =>
  sort === 'predicted' ? 'votes' : sort

/** The page's films, with their IMDb genres. */
const filmsOf = (rows: ReadonlyArray<Row>) =>
  Effect.gen(function* () {
    const ids = rows.map((row) => row.id)
    const genres =
      ids.length === 0
        ? new Map<string, string[]>()
        : yield* (yield* Sqlite).read((db) => imdbGenresOf(db, ids))
    return rows.map(({ id, row, predicted }): BrowseFilm => ({
      id,
      title: text(row, 'titulo'),
      ...secondOf(row),
      year: numOrNull(row, 'ano'),
      runtime: numOrNull(row, 'duracao_min'),
      rating: numOrNull(row, 'nota_imdb'),
      votes: num(row, 'votos'),
      genres: genres.get(id) ?? [],
      ...titleKindOf(row),
      ...(predicted !== undefined && {
        predicted: predicted?.value ?? null,
        confidence: predicted?.confidence ?? null,
        safe: predicted?.safe ?? null,
      }),
    }))
  })

const countOf = (where: ReadonlyArray<string>, params: Params) =>
  Effect.gen(function* () {
    const counted = yield* (yield* Sqlite).read((db) =>
      db.get(
        `SELECT count(*) AS n FROM filmes f
         WHERE ${where.join(' AND ')}`,
        ...params,
      ),
    )
    return Number(counted?.n ?? 0)
  })

const positionOf = (cursor: Cursor | null): Position | null =>
  cursor === null
    ? null
    : {
        key: cursor[1],
        id: cursor[2],
        ...(TIED.includes(cursor[0]) &&
          cursor.length >= 4 && { tie: cursor[3] }),
      }

/** A film she has rated is no prediction (#1588). */
const NOT_RATED =
  'NOT EXISTS (SELECT 1 FROM notas n WHERE n.pessoa = ? AND n.filme_id = f.id)'

/** The columns of a page's films. */
export const PAGE_COLUMNS = `f.id, ${titlesSql('f')}, f.ano, f.duracao_min, f.nota_imdb, f.votos, ${titleKindSql('f')}`

/** The films of her set that pass the filters and she has not rated, by
 * the safe score of her Nota prevista (#1702), the highest first; a tie
 * goes to the most voted, then the id. */
const predictedRanking = (
  where: ReadonlyArray<string>,
  params: Params,
  viewer: string,
  set: StoredSet,
) =>
  Effect.gen(function* () {
    const rows = yield* (yield* Sqlite).read((db) =>
      db.all(
        `SELECT f.id, f.votos FROM filmes f
         WHERE ${[...where, NOT_RATED, 'f.id IN (SELECT value FROM json_each(?))'].join(' AND ')}`,
        ...params,
        viewer,
        JSON.stringify([...set.films.keys()]),
      ),
    )
    const ranked: Ranked = rows
      .map((row) => {
        const id = text(row, 'id')
        const predicted = set.films.get(id)!
        return {
          id,
          predicted,
          position: { key: predicted.safe, id, tie: num(row, 'votos') },
        }
      })
      .sort((a, b) => comparePredicted(a.position, b.position))
    return ranked
  })

/** Below every safe score: the key of the films with no Nota prevista,
 * which come after her set, by votes (#1723). */
export const UNPREDICTED_KEY = -1_000_000

/** The `predicted` order, a total one (#1723): the safe score, the highest
 * first, then the votes, then the id. */
export const comparePredicted = (a: Position, b: Position): number =>
  Number(b.key) - Number(a.key) ||
  (b.tie ?? 0) - (a.tie ?? 0) ||
  (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

type Ranked = ReadonlyArray<{
  readonly id: string
  readonly predicted: StoredPrediction
  readonly position: Position
}>

/** The page's films of her stored set: the first `n` after `after`. The
 * cursor is the place in the order, not an index, so a ranking that moved
 * between two pages (a Nota of hers, a new run) neither repeats nor skips
 * the films after it. */
const rankedRows = (ranked: Ranked, after: Position | null, n: number) =>
  Effect.gen(function* () {
    const from =
      after === null
        ? 0
        : ranked.findIndex((film) => comparePredicted(film.position, after) > 0)
    const head = from === -1 ? [] : ranked.slice(from, from + n)
    const shown =
      head.length === 0
        ? []
        : yield* (yield* Sqlite).read((db) =>
            db.all(
              `SELECT ${PAGE_COLUMNS} FROM filmes f
               WHERE f.id IN (SELECT value FROM json_each(?))`,
              JSON.stringify(head.map((film) => film.id)),
            ),
          )
    const byId = new Map(shown.map((row) => [text(row, 'id'), row]))
    return head.map((film): Row => ({
      id: film.id,
      row: byId.get(film.id)!,
      position: film.position,
      predicted: film.predicted,
    }))
  })

/** The films after her stored set, with no Nota prevista, by votes, then
 * the id: the first `n` after `after` when it is one of them. */
const unratedRows = (
  filters: {
    readonly where: ReadonlyArray<string>
    readonly params: Params
    readonly viewer: string
    readonly setIds: string
  },
  after: Position | null,
  n: number,
) =>
  Effect.gen(function* () {
    const { where, params, viewer, setIds } = filters
    const among = after !== null && after.key === UNPREDICTED_KEY
    const tail = yield* (yield* Sqlite).read((db) =>
      db.all(
        `SELECT ${PAGE_COLUMNS} FROM filmes f
         WHERE ${[
           ...where,
           NOT_RATED,
           'f.id NOT IN (SELECT value FROM json_each(?))',
           ...(among ? ['(f.votos < ? OR (f.votos = ? AND f.id > ?))'] : []),
         ].join(' AND ')}
         ORDER BY f.votos DESC, f.id
         LIMIT ?`,
        ...params,
        viewer,
        setIds,
        ...(among ? [after.tie ?? 0, after.tie ?? 0, after.id] : []),
        n,
      ),
    )
    return tail.map((row): Row => ({
      id: text(row, 'id'),
      row,
      position: {
        key: UNPREDICTED_KEY,
        id: text(row, 'id'),
        tie: num(row, 'votos'),
      },
      predicted: null,
    }))
  })

/** The `predicted` order's fetch (#1703): her stored set ranked once for
 * every page of the same filters (the cache of results, #890, by the
 * set's generation, as the cache database is not the derived one), then
 * the films with no Nota prevista, by votes. The cursor carries the last
 * film's safe score, votes and id (#1723). */
const predictedPager = (
  where: ReadonlyArray<string>,
  params: Params,
  viewer: string,
  set: StoredSet,
) =>
  Effect.gen(function* () {
    const ranked = yield* cachedRead(
      'browsePredicted',
      {
        where,
        params,
        viewer,
        set: [set.generation, set.catalog, set.ratings],
      },
      { perViewer: true, scope: { people: [viewer], catalog: true } },
      predictedRanking(where, params, viewer, set),
    )
    const setIds = JSON.stringify([...set.films.keys()])
    const fetch = (after: Position | null, n: number) =>
      Effect.gen(function* () {
        const inTail = after !== null && after.key === UNPREDICTED_KEY
        const rows = inTail ? [] : yield* rankedRows(ranked, after, n)
        if (rows.length === n) return rows
        const tail = yield* unratedRows(
          { where, params, viewer, setIds },
          inTail ? after : null,
          n - rows.length,
        )
        return [...rows, ...tail]
      })
    return {
      fetch,
      total: yield* countOf([...where, NOT_RATED], [...params, viewer]),
    }
  })

/** The pages of the titles most like one (#3841), in the Parecido's order.
 * The cursor's key is the place on the list, which a Veto since the page
 * before moves: the film it names says where to go on, while it is there. */
const similarPager = (
  film: string,
  where: ReadonlyArray<string>,
  params: Params,
) =>
  Effect.gen(function* () {
    const list = yield* similarList(film)
    const place = new Map(list.map((id, at) => [id, at]))
    const rows = (yield* (yield* Sqlite).read((db) =>
      db.all(
        `SELECT ${PAGE_COLUMNS} FROM filmes f WHERE ${where.join(' AND ')}`,
        ...params,
      ),
    ))
      .map((row) => {
        const id = text(row, 'id')
        return { row, id, position: { key: place.get(id)!, id } }
      })
      .sort((a, b) => a.position.key - b.position.key)
    const fetch: Pager['fetch'] = (after, n) => {
      const from =
        after === null
          ? 0
          : place.has(after.id)
            ? place.get(after.id)! + 1
            : Number(after.key)
      return Effect.succeed(
        rows.filter(({ position }) => position.key >= from).slice(0, n),
      )
    }
    return { fetch, total: rows.length }
  })

/** How a page of one order is fetched and its cursor written. */
interface Pager {
  readonly fetch: (
    after: Position | null,
    n: number,
  ) => Effect.Effect<Row[], EngineError | SqliteError, Sqlite>
  readonly cursorOf: (at: Position, looked?: number) => string
  readonly limit: number
  readonly after: Cursor | null
  /** The film the first page must have, in its last place when the order
   * leaves it to a later one. The later pages' `fetch` leaves it out. */
  readonly pinned?: Row | undefined
}

/** A page of the plain order: the next `limit` films. */
const plainPage = ({ fetch, cursorOf, limit, after, pinned }: Pager) =>
  Effect.gen(function* () {
    const rows = yield* fetch(positionOf(after), limit + 1)
    const page = rows.slice(0, limit)
    const added =
      pinned !== undefined &&
      after === null &&
      rows.length > limit &&
      !page.some((row) => row.id === pinned.id)
        ? [pinned]
        : []
    const inOrder = page.slice(0, limit - added.length)
    const last = inOrder.at(-1)
    return {
      films: yield* filmsOf([...inOrder, ...added]),
      next:
        rows.length > limit && last !== undefined
          ? cursorOf(last.position)
          : null,
    }
  })

/** A page under the streaming filter: the walk from the cursor on, and
 * how far the pages looked. */
const servicesPage = (
  services: ServiceFilter,
  { fetch, cursorOf, limit, after }: Pager,
) =>
  Effect.gen(function* () {
    const before =
      after === null
        ? 0
        : TIED.includes(after[0])
          ? after.length === 5
            ? after[4]
            : 0
          : after.length === 4
            ? after[3]
            : 0
    const reach = (yield* Environment).weights.watch_providers.reach
    const walk = yield* walkServices(
      services,
      { limit, reach },
      positionOf(after),
      fetch,
    )
    const looked = before + walk.looked
    return {
      films: yield* filmsOf(walk.kept),
      next: walk.next === null ? null : cursorOf(walk.next, looked),
      streaming: { looked, stopped: walk.stopped },
    }
  })

/** The kinds the request's `kind` includes: none for `all`, and films
 * when it names no kind anywhere. */
const kindsOf = ({
  kind,
  include,
  exclude,
}: BrowseRequest): ReadonlyArray<FilterKind> => {
  if (kind !== undefined) return kind === 'all' ? [] : [kind]
  return include?.kinds?.length || exclude?.kinds?.length ? [] : ['film']
}

/** Whether a page of the filters may hold a Série de TV. */
const holdsShows = ({ include, exclude }: ListFilters) =>
  !exclude?.kinds?.includes('show') &&
  !(include?.kinds?.length && include.kinds.every((kind) => kind === 'film'))

/** The request's list filters, the single-value fields joining their
 * field's list to include. */
const listFiltersOf = (request: BrowseRequest): ListFilters => {
  const include = request.include ?? {}
  const join = <A>(
    field: ReadonlyArray<A> | undefined,
    more: ReadonlyArray<A> | undefined,
  ) => [...(field ?? []), ...(more ?? [])]
  const one = <A>(value: A | undefined) => (value === undefined ? [] : [value])
  return {
    include: {
      ...include,
      kinds: join(include.kinds, kindsOf(request)),
      genres: join(include.genres, request.genres),
      moods: join(include.moods, request.moods),
      countries: join(include.countries, one(request.country)),
      languages: join(include.languages, one(request.language)),
      releaseYears: join(include.releaseYears, one(request.releaseYear)),
      services: join(include.services, request.services),
      awards: join(include.awards, one(request.award)),
      curatedLists: join(include.curatedLists, one(request.curatedList)),
    },
    ...(request.exclude !== undefined && { exclude: request.exclude }),
    ...(request.allTags === true && { allTags: true }),
    ...(request.notTopRated === true && { notTopRated: true }),
    ...(request.belowRating !== undefined && {
      belowRating: request.belowRating,
    }),
    ...(request.belowVotes !== undefined && { belowVotes: request.belowVotes }),
    ...(request.aboveAgeRating !== undefined && {
      aboveAgeRating: request.aboveAgeRating,
    }),
  }
}

/** A title's duration in minutes (#512): the IMDb runtime, else, for a
 * Série de TV, the median of its episodes' (the mean of the two middle
 * ones rounded when their count is even), as the Candidatos read it. */
const RUNTIME_SQL = `coalesce(f.duracao_min, CASE WHEN f.kind = 'show' THEN (
  SELECT CAST(round(avg(d)) AS INTEGER) FROM (
    SELECT e.duracao_min AS d,
           row_number() OVER (ORDER BY e.duracao_min) AS r,
           count(*) OVER () AS n
    FROM episodios e WHERE e.serie_id = f.id AND e.duracao_min IS NOT NULL)
  WHERE r IN ((n + 1) / 2, (n + 2) / 2)) END)`

/** The duration's clauses (#1639): the maximum drops a title with no
 * duration, the minimum keeps it. */
const durationClauses = (
  request: Pick<BrowseRequest, 'minDuration' | 'maxDuration'>,
): Clause[] => [
  ...(request.maxDuration === undefined
    ? []
    : [{ sql: `${RUNTIME_SQL} <= ?`, params: [request.maxDuration] }]),
  ...(request.minDuration === undefined
    ? []
    : [
        {
          sql: `coalesce(${RUNTIME_SQL}, ?) >= ?`,
          params: [request.minDuration, request.minDuration],
        },
      ]),
]

/** The title query's clauses (#1477), null with none or under 2 letters. */
const titleOf = ({ q }: Pick<BrowseRequest, 'q'>) =>
  q === undefined ? null : titleClause(q)

/** Adds the films any title of theirs finds to the request's filters. */
const withTitle = (
  request: BrowseRequest,
  where: string[],
  params: Array<string | number>,
) => {
  const title = titleOf(request)
  if (title === null) return
  where.push(title.any.sql)
  params.push(...title.any.params)
}

/** The people row of a title query, absent with none. */
const peopleOf = (q: string | undefined) =>
  Effect.gen(function* () {
    if (q === undefined || titleClause(q) === null) return {}
    return { people: yield* browsePeople(q) }
  })

/** The clause of the page the titles are of: its filter's, so both have the
 * same titles (#4128). */
const withinClauses = (within: BrowseWithin | undefined) =>
  Effect.gen(function* () {
    if (within === undefined) return []
    if (within.kind === 'similar')
      return [filmsClause(yield* similarList(within.id))]
    const { id, tmdbId } = yield* studioOf(within)
    if (tmdbId !== undefined)
      return [filmsClause((yield* companyTitles(tmdbId)).films)]
    const include = { [FACET_FIELD[within.kind]]: [id] }
    return yield* (yield* Sqlite).read((db) =>
      Effect.map(listFilterClauses(db, { include }), ({ clauses }) => clauses),
    )
  })

/** The most studios by TMDB's number that one request names: each may ask TMDB
 * for its titles (#3808). */
const MAX_TMDB_STUDIOS = 20

/** The titles of the studios only TMDB has that the filters name: as many as
 * on each one's page (#3820). */
const titlesOfStudios = ({ include, exclude }: ListFilters) =>
  Effect.gen(function* () {
    const titles = new Map<string, ReadonlyArray<string>>()
    const asked = new Set(
      [...(include?.studios ?? []), ...(exclude?.studios ?? [])].filter(
        (id) => tmdbNumberOf('company', id) !== undefined,
      ),
    )
    if (asked.size > MAX_TMDB_STUDIOS)
      return yield* engineError(
        'invalid_usage',
        `no máximo ${MAX_TMDB_STUDIOS} estúdios do TMDB (tmdb-company-...) por pedido`,
      )
    for (const id of asked) {
      const { tmdbId } = yield* studioOf({ kind: 'studio', id })
      if (tmdbId !== undefined)
        titles.set(id, (yield* companyTitles(tmdbId)).films)
    }
    return titles
  })

/** The most people one request names: each may ask TMDB for her titles. */
const MAX_PEOPLE = 20

/** The titles on the page of each person the filters name (#4134). */
const titlesOfPeople = ({ include, exclude }: ListFilters) =>
  Effect.gen(function* () {
    const asked = new Set([
      ...(include?.people ?? []),
      ...(exclude?.people ?? []),
    ])
    if (asked.size > MAX_PEOPLE)
      return yield* engineError(
        'invalid_usage',
        `no máximo ${MAX_PEOPLE} pessoas por pedido`,
      )
    const titles = yield* Effect.forEach(
      asked,
      (id) => Effect.map(nameTitles(id), (films) => [id, films] as const),
      { concurrency: ON_DEMAND_CONCURRENCY },
    )
    return new Map(titles)
  })

/** The WHERE of the request's filters, with its parameters, and the
 * services part, which no WHERE can hold. The count of a Sessão (`candidates`)
 * reads the people as the Sessão does (#4227), not by their pages. */
const whereOf = (request: BrowseCountRequest, person: string | null) =>
  Effect.gen(function* () {
    const filters = listFiltersOf(request)
    const studioTitles = yield* titlesOfStudios(filters)
    const forSession = request.candidates === true
    const personTitles = forSession
      ? new Map<string, string[]>()
      : yield* titlesOfPeople(filters)
    const discovery =
      usesDiscovery(filters.include) || usesDiscovery(filters.exclude)
        ? yield* discoveryIndex
        : null
    const lists = yield* (yield* Sqlite).read((db) =>
      listFilterClauses(db, filters, {
        discovery,
        personTitles,
        ...(request.awardStatus && { awardStatus: request.awardStatus }),
        kind: !forSession && holdsShows(filters) ? 'show' : 'film',
        studioTitles,
      }),
    )
    const { where, params } = filtersOf(request, person, [
      ...(yield* withinClauses(request.within)),
      ...lists.clauses,
      ...(yield* shelfClauses({
        topRated: request.topRated,
        requiredAwards: request.requiredAwards,
        curatedList: request.requiredCuratedList,
      })),
      ...durationClauses(request),
    ])
    if (request.filmList !== undefined) {
      const list = yield* visibleFilmList(request.filmList)
      where.push('f.id IN (SELECT value FROM json_each(?))')
      const { shown } = yield* otherReleases
      params.push(JSON.stringify(list.items.map((item) => shown(item.film))))
    }
    const services: ServiceFilter | null =
      lists.services === null || request.offerTypes === undefined
        ? lists.services
        : { ...lists.services, types: request.offerTypes }
    return { where, params, services }
  })

/** The Nota do IMDb order leaves out the films with fewer votes than the
 * 250 de maior nota ask (`[stats] top_rated_min_votes`, #1700), unless the
 * request sets its own bound, a minimum or a ceiling (#3175): a film with 30
 * votes and a 9.8 does not top the page. */
const ratingFloor = (
  sort: BrowseSort,
  request: Pick<BrowseRequest, 'minVotes' | 'belowVotes'>,
  where: string[],
  params: Array<string | number>,
) =>
  Effect.gen(function* () {
    if (sort !== 'rating') return
    if ((request.minVotes ?? request.belowVotes) !== undefined) return
    where.push('f.votos >= ?')
    params.push((yield* Environment).weights.stats.top_rated_min_votes)
  })

/** A page's filters, whole and without the title query. */
const pageWhere = (
  request: BrowseRequest,
  sort: BrowseSort,
  person: string | null,
) =>
  Effect.gen(function* () {
    const { where, params, services } = yield* whereOf(request, person)
    yield* ratingFloor(sort, request, where, params)
    const untitled = { where: [...where], params: [...params] }
    withTitle(request, where, params)
    return { where, params, services, title: titleOf(request), untitled }
  })

/** A page under the streaming filter, with what it warns of. */
const streamedPage = (services: ServiceFilter, pager: Pager) =>
  Effect.gen(function* () {
    const page = (yield* streamingOn)
      ? yield* servicesPage(services, pager)
      : yield* plainPage(pager)
    return { ...page, warnings: yield* (yield* Run).warnings }
  })

/** Writes the cursors of an order. */
const cursorsOf =
  (walked: BrowseSort): Pager['cursorOf'] =>
  (at, looked) =>
    encodeCursor(
      TIED.includes(walked)
        ? looked === undefined
          ? [walked, at.key, at.id, at.tie ?? 0]
          : [walked, at.key, at.id, at.tie ?? 0, looked]
        : looked === undefined
          ? [walked, at.key, at.id]
          : [walked, at.key, at.id, looked],
    )

/** One page of the Galeria. Fails `invalid_usage` on a limit out of range,
 * a negative minimum, a Clima or a tag outside the vocabulary, a curated
 * list or an award outside the config, a value of the wrong shape (a
 * decade, a Wikidata item, a service that is not a TMDB provider id) or a
 * cursor that is not this sort's, and `unknown_person` on a name of no
 * one. */
const computeBrowseCatalog = (
  request: BrowseRequest,
  { sort, limit, after }: BrowseWindow,
  person: string | null,
): Effect.Effect<BrowsePage, EngineError | SqliteError, EngineServices | Run> =>
  Effect.gen(function* () {
    const { where, params, services, title, untitled } = yield* pageWhere(
      request,
      sort,
      person,
    )
    const viewer =
      sort === 'predicted'
        ? (person ?? (yield* resolvePerson(request.person ?? 'dono')).slug)
        : null
    // Her stored set (#1703); a page that began as Mais votados goes on so.
    const set =
      viewer === null || after?.[0] === 'votes'
        ? undefined
        : yield* storedPredictions(viewer)
    const ranked =
      viewer !== null && set !== undefined
        ? yield* predictedPager(where, params, viewer, set)
        : request.within?.kind === 'similar'
          ? yield* similarPager(request.within.id, where, params)
          : null
    const walked: BrowseSort =
      sort === 'predicted' && ranked === null ? 'votes' : sort
    const total = ranked?.total ?? (yield* countOf(where, params))
    const pager: Pager = {
      ...(ranked === null && title !== null && walked === 'votes'
        ? yield* titlePager(
            title,
            untitled,
            { limit, after },
            services !== null,
          )
        : {
            fetch: ranked?.fetch ?? rowsAfter(sortKeyed(walked), where, params),
          }),
      cursorOf: cursorsOf(walked),
      limit,
      after,
    }
    const people = {
      ...(yield* peopleOf(request.q)),
      ...(viewer !== null && { predicted: { computing: ranked === null } }),
    }
    const page =
      services === null
        ? yield* plainPage(pager)
        : yield* streamedPage(services, pager)
    return { ...page, total, ...people }
  })

export interface BrowseCountRequest extends Omit<
  BrowseRequest,
  'limit' | 'cursor'
> {
  /** Only the Candidatos (#988): the Recomendação's IMDb rating and vote
   * floor (`[catalog]`), for the count of Nova Sessão's filters. */
  readonly candidates?: boolean
}

/** What the count reads: the filters, with their floors. */
const countedWhere = (
  request: BrowseCountRequest,
  sort: BrowseSort,
  person: string | null,
) =>
  Effect.gen(function* () {
    const { where, params } = yield* whereOf(request, person)
    yield* ratingFloor(sort, request, where, params)
    withTitle(request, where, params)
    if (request.candidates === true) {
      const { catalog } = (yield* Environment).weights
      where.push('f.votos >= ?', '(f.nota_imdb IS NULL OR f.nota_imdb >= ?)')
      params.push(catalog.min_votes, catalog.min_imdb_rating)
    }
    return { where, params }
  })

/** How many titles pass the filters, for the live count of the filter
 * sheet (#988): the Galeria's `total`, which leaves the streaming filter
 * out, as it is asked film by film; under the Nota do IMDb order, with its
 * vote floor (#1700). */
const computeBrowseCount = (
  request: BrowseCountRequest,
  { sort }: BrowseWindow,
  person: string | null,
): Effect.Effect<
  { readonly total: number },
  EngineError | SqliteError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const { where, params } = yield* countedWhere(request, sort, person)
    return { total: yield* countOf(where, params) }
  })

const options = (
  db: Connection,
  sql: string,
  label: (row: { id: string; rotulo: string }) => string = (row) => row.rotulo,
): Effect.Effect<BrowseOption[], SqliteError> =>
  Effect.map(db.all(sql), (rows) =>
    rows
      .map((row) => ({
        id: text(row, 'id'),
        label: label({ id: text(row, 'id'), rotulo: text(row, 'rotulo') }),
        films: num(row, 'n'),
      }))
      .sort(
        (a, b) => b.films - a.films || a.label.localeCompare(b.label, 'pt'),
      ),
  )

/** The values of the Galeria's filters that some film has, with how many:
 * the IMDb genres, the countries and the original languages, labelled in
 * Portuguese, the Climas, and the shelves: the curated lists, the awards
 * and the top rated (#658). */
const computeBrowseOptions: Effect.Effect<
  BrowseOptions,
  EngineError | SqliteError,
  Sqlite | Environment
> = Effect.gen(function* () {
  const moods = (yield* readMoods).map((mood) => mood.name)
  const services = yield* browseServices
  const sqlite = yield* Sqlite
  // The counts, from the Catálogo and the config alone, which a write does
  // not change: kept while the file is the same (`Connection.memo`, #1085).
  // They read every País do filme and every genre and language row,
  // and the live count of the filter sheet asks for the options first.
  const counted = yield* sqlite.read((db) =>
    db.memo(
      'browse-options',
      Effect.gen(function* () {
        const genres = yield* options(
          db,
          `SELECT genero AS id, genero AS rotulo, count(DISTINCT filme_id) AS n
           FROM generos_imdb WHERE ${isShownSql('filme_id')} GROUP BY genero`,
          (row) => genreInPortuguese(row.id),
        )
        const countries = yield* originOptions(db, 'countries')
        const languages = yield* originOptions(db, 'languages')
        const shelves = yield* shelfOptions(db)
        return { genres, countries, languages, ...shelves }
      }),
    ),
  )
  return { ...counted, moods, services }
})

/** Whether the filters look at what a Pessoa saw or keeps. */
const readsPerson = (request: BrowseRequest) =>
  request.seen !== undefined ||
  request.onWatchlist === true ||
  request.notOnWatchlist === true

/** What a read of the Galeria is kept by, and dropped with. */
const keptBy = (request: BrowseRequest, person: string | null) => {
  const social = request.filmList !== undefined
  // Her Vetos are off the titles most like one (#3841).
  const similar = request.within?.kind === 'similar'
  return {
    perViewer: social || similar || person !== null,
    scope: {
      viewer: similar,
      catalog: true,
      social,
      people: person === null ? [] : [person],
    },
  }
}

// Resolve the filter once so the SQL and the cache follow the same Pessoa, including aliases and the default Dono
// when there is no login.
const browseRead = <A, R>(
  name: 'browseCatalog' | 'browseCount' | 'browseTags' | 'findTags',
  request: BrowseRequest,
  compute: (
    page: BrowseWindow,
    person: string | null,
  ) => Effect.Effect<A, EngineError | SqliteError, R>,
  /** What the read depends on besides the request. */
  asked: string | null = null,
) =>
  Effect.gen(function* () {
    const page = yield* checked(request)
    const person = readsPerson(request)
      ? (yield* resolvePerson(request.person ?? 'dono')).slug
      : null
    const read = compute(page, person)
    if (usesDiscovery(request.include) || usesDiscovery(request.exclude))
      return yield* read
    // The prediction store has its own generation key (#1703).
    if (name === 'browseCatalog' && page.sort === 'predicted')
      return yield* read
    return yield* cachedRead(
      name,
      asked === null ? request : [request, asked],
      keptBy(request, person),
      read,
    )
  })

/** One page of the Galeria, cached by the filters and their dependencies. */
export const browseCatalog = (request: BrowseRequest) =>
  browseRead('browseCatalog', request, (page, person) =>
    computeBrowseCatalog(request, page, person),
  )

/** How many titles pass the same filters, without fetching a page. */
export const browseCount = (request: BrowseCountRequest) =>
  browseRead('browseCount', request, (page, person) =>
    computeBrowseCount(request, page, person),
  )

/** The Galeria's filter values, from the cache of results (#890). */
const baseOptions = cachedRead(
  'browseOptions',
  null,
  { perViewer: false },
  computeBrowseOptions,
)

export const browseOptions = Effect.gen(function* () {
  return { ...(yield* baseOptions), ...discoveryOptions(yield* discoveryIndex) }
})

export interface BrowseTagsRequest extends BrowseCountRequest {
  /** Only this group (`BrowseTagGroup.id`). */
  readonly group?: string
  /** At most this many tags of each group; `BROWSE_TAGS_LIMIT` when
   * absent. */
  readonly limit?: number
}

export interface BrowseTags {
  /** How many tags the groups have. */
  readonly total: number
  /** The most used of all. */
  readonly top: ReadonlyArray<GroupedTag>
  readonly groups: ReadonlyArray<BrowseTagGroup>
}

export const BROWSE_TAGS_LIMIT = 12
const BROWSE_TAGS_MAX = 2000

const without = (filter: ListFilter | undefined): ListFilter => {
  const { tags: _, ...rest } = filter ?? {}
  return rest
}

/** Reads the tags of the titles that pass the filters but the tags' own,
 * kept by the filters and `asked`. */
const readWithoutTags = <A, R>(
  name: 'browseTags' | 'findTags',
  request: BrowseCountRequest,
  asked: string | null,
  read: (
    db: Connection,
    passes: Uint8Array,
  ) => Effect.Effect<A, EngineError | SqliteError, R>,
) => {
  const filters: BrowseCountRequest = {
    ...request,
    include: without(request.include),
    exclude: without(request.exclude),
  }
  return browseRead(
    name,
    filters,
    ({ sort }, person) =>
      Effect.gen(function* () {
        const { where, params } = yield* countedWhere(filters, sort, person)
        return yield* (yield* Sqlite).read((db) =>
          Effect.flatMap(passing(db, where, params), (passes) =>
            read(db, passes),
          ),
        )
      }),
    asked,
  )
}

export interface FindTagsRequest extends BrowseCountRequest {
  readonly query: string
}

/** How many tags a search in Filtros gives. */
const FOUND_TAGS = 12

/** `findTags`: the tags whose English name or pt-BR label has the query,
 * as `searchTags` finds them, but only with a title that passes the other
 * filters (#3371). None under 2 letters. */
export const findTags = ({ query, ...request }: FindTagsRequest) =>
  Effect.gen(function* () {
    const key = searchKey(query)
    if (key.length < 2) return []
    return yield* readWithoutTags('findTags', request, key, (db, passes) =>
      Effect.gen(function* () {
        const found: TagMatch[] = []
        const named = yield* tagsNamed(db, key)
        for (let at = 0; at < named.length; at += FOUND_TAGS) {
          const some = named.slice(at, at + FOUND_TAGS)
          found.push(...(yield* backsAny(db, some, passes)).map(tagMatch))
          if (found.length >= FOUND_TAGS) break
        }
        return found.slice(0, FOUND_TAGS)
      }),
    )
  })

/** `browseTags`: every tag with a title that passes the other filters, in
 * the groups of `config/tag_groups.toml` (#3371). The tags on do not
 * count, so she sees the others she could choose. */
export const browseTags = ({
  group,
  limit = BROWSE_TAGS_LIMIT,
  ...request
}: BrowseTagsRequest = {}) =>
  Effect.gen(function* () {
    if (!Number.isInteger(limit) || limit < 1 || limit > BROWSE_TAGS_MAX)
      return yield* invalid(
        `o limite das tags de um grupo vai de 1 a ${BROWSE_TAGS_MAX}`,
      )
    if (group !== undefined) {
      const known = (yield* readTagGroups).map(({ id }) => id)
      if (!known.includes(group))
        return yield* invalid(`o grupo de tags é um de: ${known.join(', ')}`)
    }
    const groups = yield* readWithoutTags(
      'browseTags',
      request,
      null,
      (db, passes) =>
        Effect.gen(function* () {
          const { genres, awards, curatedLists } = yield* baseOptions
          return yield* groupedTags(
            db,
            passes,
            [...genres, ...awards, ...curatedLists].map(({ label }) => label),
          )
        }),
    )
    return {
      total: groups.reduce((n, { total }) => n + total, 0),
      top: groups
        .flatMap(({ tags }) => tags.slice(0, BROWSE_TAGS_LIMIT))
        .sort((a, b) => b.films - a.films)
        .slice(0, BROWSE_TAGS_LIMIT),
      groups: groups
        .filter(({ id }) => group === undefined || id === group)
        .map((each) => ({ ...each, tags: each.tags.slice(0, limit) })),
    } satisfies BrowseTags
  })

/** Who computes what `warmGallery` keeps: the app's worker thread. `null` (a
 * script, the tests, the worker itself) computes it in the call. */
export const GalleryJob = Context.Reference<
  (() => Promise<Outcome<KeptValues>>) | null
>('@filmes/engine/catalog/GalleryJob', { defaultValue: () => null })

/** What `warmGallery` keeps in `Connection.memo` that takes seconds to read. */
const GALLERY_VALUES = [
  'browse-options',
  'origins:countries',
  'origins:languages',
  'tag-films',
  'tag-vocabulary',
  'popular-tags',
  'genre-films',
]

/** The values the worker computed; none when it failed, and then the reads
 * below compute them here. */
const fromWorker = (job: NonNullable<typeof GalleryJob.Service>) =>
  Effect.flatMap(Effect.promise(job), (outcome) =>
    outcome.exitCode === 0
      ? Effect.succeed(outcome.output)
      : Effect.as(
          Effect.logWarning(
            `the Galeria's worker failed: ${outcome.output.error.code}`,
          ),
          [],
        ),
  )

/** What the first Explorar and the filter sheet's live count read first,
 * read once as the app starts (#1085): the options of the Galeria and the
 * tags its first page offers (#3168), both kept by the file, the titles of
 * each genre, which a search of tags reads (#3371), and a count over the whole Catálogo, which brings `filmes` into the page cache. The
 * first Dono after a restart then reads warm pages instead of the disk.
 * The tags' count reads millions of rows and holds the event loop: left to
 * the first Explorar, it took 6 to 19 s of the VPS's one vCPU, for every
 * request at once; read here on the app's thread, 26 to 90 s of each start
 * (#5546). So the app's worker thread reads them, and only the count is left. */
export const warmGallery = Effect.gen(function* () {
  const job = yield* GalleryJob
  if (job !== null) yield* (yield* Sqlite).fill(GALLERY_VALUES, fromWorker(job))
  yield* browseOptions
  yield* popularTags()
  yield* (yield* Sqlite).read(genreFilms)
  yield* browseCount({})
})

/** What the worker runs for `GalleryJob`. */
export const galleryJob = Effect.andThen(
  warmGallery,
  Effect.flatMap(Sqlite, ({ lasting }) => lasting),
)
