import { voiceIndex } from './anime-facts.ts'
import { Effect } from 'effect'
import {
  num,
  numOrNull,
  text,
  textOrNull,
  LINK_PREDICATE,
} from '../sqlite/row.ts'
import {
  type Connection,
  type SqliteError,
  Sqlite,
  type Row,
} from '../sqlite/Sqlite.ts'
import { isShownSql, shownIdSql } from './shown-entry.ts'
import { titleWord } from './title-word.ts'
import {
  ANIME_SQL,
  animeOf,
  titleKindOf,
  titleKindSql,
  type TitleKindMark,
} from './title-kind.ts'
import type { Link } from '../evidence/ruler.ts'
import {
  Environment,
  engineError,
  type EngineError,
} from '../runtime/EngineError.ts'
import {
  type SecondTitle,
  genreInPortuguese,
  WIKIDATA_GENRE,
  searchKey,
  titlesSql,
  secondOf,
  rankOf,
} from './title.ts'
import {
  placeholdersIn,
  type PlaceholderServices,
} from './placeholder-seasons.ts'
import {
  byRank,
  entryKnownFor,
  type EntryMatch,
  searchEntries,
} from './tmdb-choices.ts'

// What a Série de TV [show] has besides its row in `filmes` (#507, #512): its seasons, from its Episódios.

/** Season counts for a Cartaz of shows, excluding specials. */
export const seasonsByShow = (
  db: Connection,
  ids: readonly string[],
): Effect.Effect<
  ReadonlyMap<string, number>,
  SqliteError,
  PlaceholderServices
> =>
  Effect.gen(function* () {
    if (ids.length === 0) return new Map<string, number>()
    const rows = yield* db.all(
      `SELECT serie_id, temporada, sum(numero > 0) AS n,
              coalesce(min(CASE WHEN numero > 0 THEN id END), '') AS id
       FROM episodios
       WHERE serie_id IN (SELECT value FROM json_each(?)) AND temporada > 0
       GROUP BY serie_id, temporada`,
      JSON.stringify(ids),
    )
    const shows = new Map(
      [...Map.groupBy(rows, (row) => text(row, 'serie_id'))].map(
        ([show, seasons]) => [
          show,
          seasons.map((row) => ({
            season: num(row, 'temporada'),
            size: numOrNull(row, 'n') ?? 0,
            episode: text(row, 'id'),
          })),
        ],
      ),
    )
    const hidden = yield* placeholdersIn(db, shows, [])
    return new Map(
      [...shows].map(([show, seasons]) => [
        show,
        seasons.filter(({ episode }) => !hidden.has(episode)).length,
      ]),
    )
  })

/** How many seasons show `id` has with episodes, the specials (season 0)
 * left out. */
const showSeasons = (
  db: Connection,
  id: string,
): Effect.Effect<number, SqliteError, PlaceholderServices> =>
  Effect.map(seasonsByShow(db, [id]), (counts) => counts.get(id) ?? 0)

/** What a card says of a title's kind (#510): a show's last year and
 * seasons; a film has neither. */
export interface TitleSpan extends TitleKindMark {
  /** The year a show ended; null for a film or a show still running. */
  readonly endYear: number | null
  /** A show's seasons with episodes, season 0 left out; null for a film. */
  readonly seasons: number | null
}

/** A title's name as the app shows it, and its year; undefined for one the
 * Catálogo does not have. */
export const titleAndYear = (db: Connection, film: string) =>
  Effect.map(
    db.get(`SELECT ${titlesSql('filmes')}, ano FROM filmes WHERE id = ?`, film),
    (row) =>
      row && {
        title: text(row, 'titulo'),
        ...secondOf(row),
        year: numOrNull(row, 'ano'),
      },
  )

/** The span of title `id`, of the kind `title` says. */
export const titleSpan = (
  db: Connection,
  id: string,
  title: TitleKindMark,
): Effect.Effect<TitleSpan, SqliteError, PlaceholderServices> =>
  title.kind === 'film'
    ? Effect.succeed({
        kind: 'film',
        ...animeOf(title),
        endYear: null,
        seasons: null,
      })
    : Effect.gen(function* () {
        const row = yield* db.get('SELECT ano_fim FROM filmes WHERE id = ?', id)
        return {
          kind: 'show',
          ...animeOf(title),
          endYear: row === undefined ? null : numOrNull(row, 'ano_fim'),
          seasons: yield* showSeasons(db, id),
        }
      })

/** A show as its Cartaz card says it: "série · 3 temporadas · episódios
 * de ~45 min"; an anime says "anime" (#3188). */
export const showLine = (
  seasons: number,
  episodeMinutes: number | null,
  anime?: boolean,
): string =>
  [
    titleWord({ kind: 'show', anime }).toLowerCase(),
    ...(seasons > 0
      ? [`${seasons} ${seasons === 1 ? 'temporada' : 'temporadas'}`]
      : []),
    ...(episodeMinutes ? [`episódios de ~${episodeMinutes} min`] : []),
  ].join(' · ')

// Catálogo search: a name, as the Dono types it, to the IDs the other operations take (#128). Films come with their
// year and directors, a Série de TV with its years and seasons (#507), an entity (a person, a genre, a series) with
// its links and the films it is best known for, so two "Lia Moura" can be told apart. Read-only, and open to any
// Dono: `consult` is the admin's.
//
// Matching ignores case, accents and punctuation (`searchKey`, also the SQL function `search_key`), on every title
// of a film (Brazilian, original, akas: `titulos`) and on an entity's label. A trigram index the rebuild makes
// (`23_busca`) finds a key with the query anywhere; a query shorter than a trigram matches the key's start (#469).
// The closest names come first: the whole name, then a name that starts with the query, then a word that does, then
// anywhere, a film by its best-matching title; among equals, the film with more IMDb votes, the entity with more
// films.
//
// A short name an anime goes by (`siglas_de_titulos`, #4187) is found whole, never in part: "snk" is Shingeki no Kyojin.
//
// The titles of other countries (`titulos_de_paises`, #3816) are read only when those do not fill the list, and the
// films they find go after: a search that was answered before them has the same answer, as fast.

export const SEARCH_KINDS = [
  'film',
  'show',
  'anime',
  'person',
  'genre',
  'series',
] as const
export type SearchKind = (typeof SEARCH_KINDS)[number]
/** The kinds a Wikidata entity answers. */
type EntityKind = Exclude<SearchKind, 'film' | 'show' | 'anime'>

/** Matches per kind when the request names no limit, and the most it may. */
export const SEARCH_LIMIT = 8
export const SEARCH_LIMIT_MAX = 30
/** The shortest query, folded, that is searched. */
export const SEARCH_MIN_LENGTH = 2

export interface CatalogSearchRequest {
  readonly query: string
  /** Every kind when absent or empty. `anime` finds the anime alone, each
   * among the films or the shows (#3189). */
  readonly kinds?: ReadonlyArray<SearchKind>
  /** Per kind, 1 to `SEARCH_LIMIT_MAX`. */
  readonly limit?: number
  /** Without the people only TMDB has (#3820). */
  readonly onlyCatalog?: boolean
}

export interface FilmRef extends SecondTitle {
  readonly id: string
  readonly title: string
  readonly year: number | null
}

/** The names of a title a search found, beside the Catálogo's `title`. */
interface FoundNames {
  /** The main name whoever searches reads (#4187); `secondTitle` goes with
   * it. */
  readonly mainTitle: string
}

export interface FilmMatch extends FilmRef, FoundNames {
  /** Only on an anime (#3188). */
  readonly anime?: true
  /** The Brazilian title (`filmes.titulo_br`), if the Catálogo has one. */
  readonly brTitle: string | null
  /** IMDb's original title. */
  readonly originalTitle: string | null
  readonly votes: number
  readonly rating: number | null
  /** The directors' labels, in name order. */
  readonly directors: ReadonlyArray<string>
  /** One of its titles is the whole query, folded, or the query is its id: a list
   * that mixes kinds puts the exact ones first (#447), but for one found by a
   * title of another country (`otherCountry`). */
  readonly exact: boolean
  /** Only on a film found by its title in another country (#3816). */
  readonly otherCountry?: true
}

/** A Série de TV [show]: an IMDb `tvSeries` or `tvMiniSeries`. */
export interface ShowMatch extends FilmRef, FoundNames {
  /** Only on an anime (#3188). */
  readonly anime?: true
  /** The last year; null while it runs. */
  readonly endYear: number | null
  /** Its seasons with episodes, the specials (season 0) left out. */
  readonly seasons: number
  readonly votes: number
  readonly rating: number | null
  /** As a film's. */
  readonly exact: boolean
  readonly otherCountry?: true
}

/** A Título of any kind, as a title field shows it (#3189). */
export interface TitleMatch extends FilmMatch, TitleKindMark {
  readonly anime?: true
  /** A show's, as `ShowMatch`; null for a film. */
  readonly seasons: number | null
}

export interface TitleSearch {
  readonly query: string
  readonly titles: ReadonlyArray<TitleMatch>
}

export interface EntityMatch {
  readonly id: string
  readonly label: string
  /** The content links it has in the Catálogo (a Declarado's
   * link), in `LINK_PREDICATE` order. */
  readonly links: ReadonlyArray<Link>
  /** How many films it is linked to through them. */
  readonly filmCount: number
  /** Its two films with the most votes. */
  readonly knownFor: ReadonlyArray<FilmRef>
  /** Its label, or the IMDb genre's name that found it ("Terror" for
   * "filme de terror"), is the whole query, folded, or the query is its id:
   * so a genre is not lost under films of the same name (#447). */
  readonly exact: boolean
}

export interface CatalogSearch {
  readonly query: string
  readonly films: ReadonlyArray<FilmMatch>
  readonly shows: ReadonlyArray<ShowMatch>
  readonly people: ReadonlyArray<EntityMatch>
  readonly genres: ReadonlyArray<EntityMatch>
  readonly series: ReadonlyArray<EntityMatch>
}

/** The links that make an entity of each kind (`rotulos_busca.tipo`). */
export const ENTITY_LINKS: Readonly<Record<EntityKind, Link[]>> = {
  person: ['director', 'writer', 'cast'],
  genre: ['genre'],
  series: ['series'],
}

const LINK_OF: ReadonlyMap<string, Link> = new Map(
  Object.entries(LINK_PREDICATE).map(([link, p]) => [p, link as Link]),
)

const LINKS = Object.keys(LINK_PREDICATE) as Link[]

/** "Título (2001)": the title and the year apart. */
const WITH_YEAR = /^(.*\S)\s*\((\d{4})\)$/u
const FILM_ID = /^tt\d+$/u
const ENTITY_ID = /^Q\d+$/u

/** 0 the whole name, 1 its start, 2 a word's start, 3 anywhere. A title found
 * by its short name has no key: it goes before the ones that only have those
 * letters somewhere. */
const RANK = `CASE WHEN k IS NULL THEN 2.5 WHEN k = ?1 THEN 0
  WHEN instr(k, ?1) = 1 THEN 1
  WHEN instr(' ' || k, ' ' || ?1) > 0 THEN 2 ELSE 3 END`

/** The trigram tokenizer finds nothing in a shorter query. */
const TRIGRAM = 3

/** The rows of `keys` (`titulos_busca`, `titulos_de_paises` or
 * `rotulos_busca`, each with its `chave` as `k`) whose key has the query `?1`: through the trigram index
 * `<keys>_fts`, whose MATCH takes `?5` (`matchOf`), or, below a trigram,
 * the keys that start with it, through the index on `chave`. */
const keysWith = (keys: string, key: string): string =>
  key.length >= TRIGRAM
    ? `SELECT r.*, r.chave AS k FROM ${keys}_fts JOIN ${keys} r
       ON r.rowid = ${keys}_fts.rowid WHERE ${keys}_fts MATCH ?5`
    : `SELECT r.*, r.chave AS k FROM ${keys} r
       WHERE r.chave >= ?5 AND r.chave < ?5 || char(1114111)`

/** `?5` of `keysWith`: the key as one FTS phrase (a key has no quote). */
const matchOf = (key: string): string =>
  key.length >= TRIGRAM ? `"${key}"` : key

/** Where a title is looked for, in order: the film's own titles, then the
 * ones of other countries. */
type TitleKeys = 'titulos_busca' | 'titulos_de_paises'

/** The anime whose short name (#4187, "snk") is the whole query. */
const SHORT_NAMES = `SELECT s.filme_id, NULL AS k, v.votos, v.ano
  FROM siglas_de_titulos s JOIN filmes v ON v.id = s.filme_id
  WHERE s.sigla = ?1`

/** `keysWith` of the titles, each with its film's votes and year; the short
 * names go with the films' own. */
const titlesWith = (keys: TitleKeys, key: string): string =>
  keys === 'titulos_busca'
    ? `SELECT filme_id, k, votos, ano FROM (${keysWith(keys, key)})
       UNION ALL ${SHORT_NAMES}`
    : `SELECT t.filme_id, t.k, v.votos, v.ano FROM (${keysWith(keys, key)}) t
       JOIN filmes v ON v.id = t.filme_id`

/** The titles of other countries that are the whole query. `?5` is there for
 * the queries that bind it for the other sources. */
const WHOLE_ELSEWHERE = `SELECT r.filme_id, r.chave AS k, v.votos, v.ano
  FROM titulos_de_paises r JOIN filmes v ON v.id = r.filme_id
  WHERE r.chave = ?1 AND ?5 IS NOT NULL`

/** The films' own titles that are the whole query. */
const WHOLE_OWN = `SELECT filme_id, chave AS k, votos, ano
  FROM titulos_busca WHERE chave = ?1 AND ?5 IS NOT NULL`

/** The films the own titles find, up to `limit`, then the ones only a title
 * of another country does. When partial matches fill the list, a film whose
 * title in another country is the whole query still takes the last place. */
const ownFirst = <A>(
  limit: number,
  key: string,
  {
    idOf,
    isWhole,
  }: Record<'idOf', (found: A) => string> &
    Record<'isWhole', (found: A) => boolean>,
  find: (source: string) => Effect.Effect<readonly A[], SqliteError>,
) =>
  Effect.gen(function* () {
    const own = yield* find(titlesWith('titulos_busca', key))
    const known = new Set(own.map(idOf))
    const elsewhere = (source: string) =>
      Effect.map(find(source), (films) =>
        films.filter((film) => !known.has(idOf(film))),
      )
    const last = own.at(-1)
    if (own.length < limit || last === undefined) {
      const others = yield* elsewhere(titlesWith('titulos_de_paises', key))
      return { own, others: others.slice(0, limit - own.length) }
    }
    const others =
      limit < 2 || isWhole(last)
        ? []
        : (yield* elsewhere(WHOLE_ELSEWHERE)).slice(0, 1)
    return { own: own.slice(0, limit - others.length), others }
  })

const filmRef = (row: Row): FilmRef => ({
  id: text(row, 'id'),
  title: text(row, 'titulo'),
  ...secondOf(row),
  year: numOrNull(row, 'ano'),
})

/** The Catálogo's title of a film found, and the names of `MAIN_NAMES`. */
const foundNames = (row: Row): FoundNames & FilmRef => ({
  id: text(row, 'id'),
  title: text(row, 'titulo'),
  mainTitle: text(row, 'nome_principal'),
  ...secondOf(row, 'nome_principal'),
  year: numOrNull(row, 'ano'),
})

const MAIN_NAMES = titlesSql('f', 'nome_principal')

const directorsOf = (db: Connection, film: string) =>
  db
    .all(
      `SELECT e.rotulo FROM arestas a JOIN entidades e ON e.id = a.entidade_id
       WHERE a.filme_id = ? AND a.predicado = 'diretor' ORDER BY e.rotulo, e.id`,
      film,
    )
    .pipe(Effect.map((rows) => rows.map((row) => text(row, 'rotulo'))))

/** Which Títulos a search may find, as a test of `filmes f`. */
const ANY_TITLE = '1'
const titlesOf = (kind: 'film' | 'show', animeOnly: boolean) =>
  `f.kind = '${kind}'${animeOnly ? ` AND ${ANIME_SQL}` : ''}`

interface Found {
  readonly row: Row
  readonly exact: boolean
  readonly otherCountry?: true
}

const FILM_COLUMNS = `id, titulo, ano, ano_fim, votos, nota_imdb, titulo_br, titulo_original, ${MAIN_NAMES},
  ${titleKindSql('f')}`

/** All kinds compete for the same eight slots. Within a name tier, forty
 * release years offset a tenfold difference in IMDb votes. Missing years
 * sort last, then the stable catalog id breaks ties. */
export const rankedTitles = (
  query: string,
  restriction?: { sql: string; params: readonly (string | number)[] },
) =>
  Effect.gen(function* () {
    const trimmed = query.trim()
    const matched = WITH_YEAR.exec(trimmed)
    const key = searchKey(matched?.[1] ?? trimmed)
    if (key.replaceAll(' ', '').length < SEARCH_MIN_LENGTH) return []
    const { weights } = yield* Environment
    const sqlite = yield* Sqlite
    const byId = FILM_ID.test(trimmed)
    return yield* sqlite.read((db) =>
      Effect.gen(function* () {
        const find = (source: string) =>
          db.all(
            `SELECT f.id, f.titulo, f.titulo_original, ${MAIN_NAMES}, f.ano, ${titleKindSql('f')}, min(${RANK}) AS posicao
         FROM (${source}) hits JOIN filmes f ON f.id=${shownIdSql('hits.filme_id')}
         WHERE (?2 IS NULL OR f.ano=?2) AND ${restriction?.sql ?? '1'}
         GROUP BY f.id ORDER BY posicao,
           log(1+f.votos)+f.ano/CAST(?4 AS REAL) DESC, f.id LIMIT ?3`,
            key,
            matched ? Number(matched[2]) : null,
            SEARCH_LIMIT,
            weights.title_search.years_per_tenfold_votes,
            byId ? trimmed : matchOf(key),
            ...(restriction?.params ?? []),
          )
        const { own, others } = byId
          ? { own: yield* find('SELECT ?5 AS filme_id, ?1 AS k'), others: [] }
          : yield* ownFirst<Row>(
              SEARCH_LIMIT,
              key,
              {
                idOf: (row) => text(row, 'id'),
                isWhole: (row) => num(row, 'posicao') === 0,
              },
              find,
            )
        const rows = [...own, ...others]
        return yield* Effect.forEach(rows, (row) =>
          Effect.gen(function* () {
            const ref = {
              ...foundNames(row),
              originalTitle: textOrNull(row, 'titulo_original'),
            }
            const kind = titleKindOf(row)
            return kind.kind === 'show'
              ? { ...ref, ...kind, seasons: yield* showSeasons(db, ref.id) }
              : { ...ref, ...kind }
          }),
        )
      }),
    )
  })

/** The Títulos that pass `test` with a title in `source` that has `key`, each
 * once, by its best-matching title's rank, then votes: the rows come by title, best first, so the
 * first of a film is its best; more are read while films repeat. Ranking
 * every hit without grouping keeps a common word ("the") fast. */
const bestTitles = (
  db: Connection,
  source: string,
  test: string,
  key: string,
  year: number | null,
  limit: number,
  read = limit * 4,
): Effect.Effect<Found[], SqliteError> =>
  Effect.gen(function* () {
    const hits = yield* db.all(
      `SELECT ${shownIdSql('filme_id')} AS filme_id, ${RANK} AS posicao
       FROM (${source})
       WHERE (?2 IS NULL OR ano = ?2)
         AND EXISTS (SELECT 1 FROM filmes f WHERE f.id = filme_id AND ${test})
       ORDER BY posicao, votos DESC, filme_id LIMIT ?3`,
      key,
      year,
      read,
      null,
      matchOf(key),
    )
    const best = new Map<string, number>()
    for (const hit of hits)
      if (!best.has(text(hit, 'filme_id')))
        best.set(text(hit, 'filme_id'), num(hit, 'posicao'))
    if (best.size < limit && hits.length === read)
      return yield* bestTitles(db, source, test, key, year, limit, read * 4)
    const films = [...best].slice(0, limit)
    const rows = yield* db.all(
      `SELECT ${FILM_COLUMNS} FROM filmes f
       WHERE f.id IN (SELECT value FROM json_each(?))`,
      JSON.stringify(films.map(([id]) => id)),
    )
    const byId = new Map(rows.map((row) => [text(row, 'id'), row]))
    return films.flatMap(([id, rank]) => {
      const row = byId.get(id)
      return row ? [{ row, exact: rank === 0 }] : []
    })
  })

/** The key and the year of a "Título (ano)". */
const titleQuery = (query: string) => {
  const [, title, year] = WITH_YEAR.exec(query.trim()) ?? []
  return { key: searchKey(title ?? query), year: year ? Number(year) : null }
}

/** The rows of the Títulos that pass `test` and match the query: by id, or
 * by the best-matching title, the films' own ones first. */
const findTitles = (
  db: Connection,
  query: string,
  test: string,
  limit: number,
): Effect.Effect<Found[], SqliteError> =>
  Effect.gen(function* () {
    const trimmed = query.trim()
    const { key, year } = titleQuery(trimmed)
    if (FILM_ID.test(trimmed))
      return (yield* db.all(
        `SELECT ${FILM_COLUMNS} FROM filmes f
         WHERE f.id = shown_title(?) AND ${test}`,
        trimmed,
      )).map((row) => ({ row, exact: true }))
    const { own, others } = yield* ownFirst<Found>(
      limit,
      key,
      { idOf: ({ row }) => text(row, 'id'), isWhole: ({ exact }) => exact },
      (source) => bestTitles(db, source, test, key, year, limit),
    )
    return [
      ...own,
      ...others.map((film): Found => ({ ...film, otherCountry: true })),
    ]
  })

const searchFilms = (
  db: Connection,
  query: string,
  limit: number,
  animeOnly: boolean,
): Effect.Effect<FilmMatch[], SqliteError> =>
  Effect.gen(function* () {
    const test = titlesOf('film', animeOnly)
    const found = yield* findTitles(db, query, test, limit)
    return yield* Effect.forEach(found, (one) => filmMatch(db, one))
  })

/** A Título found, as a film's row; a show has no directors. */
const filmMatch = (db: Connection, { row, ...match }: Found) =>
  directorsOf(db, text(row, 'id')).pipe(
    Effect.map((directors): FilmMatch => ({
      ...foundNames(row),
      ...animeOf(row),
      brTitle: textOrNull(row, 'titulo_br'),
      originalTitle: textOrNull(row, 'titulo_original'),
      votes: num(row, 'votos'),
      rating: numOrNull(row, 'nota_imdb'),
      directors,
      ...match,
    })),
  )

const searchShows = (
  db: Connection,
  query: string,
  limit: number,
  animeOnly: boolean,
): Effect.Effect<ShowMatch[], SqliteError, PlaceholderServices> =>
  Effect.gen(function* () {
    const test = titlesOf('show', animeOnly)
    const found = yield* findTitles(db, query, test, limit)
    return yield* Effect.forEach(found, ({ row, ...match }) =>
      showSeasons(db, text(row, 'id')).pipe(
        Effect.map((seasons): ShowMatch => ({
          ...foundNames(row),
          ...animeOf(row),
          endYear: numOrNull(row, 'ano_fim'),
          seasons,
          votes: num(row, 'votos'),
          rating: numOrNull(row, 'nota_imdb'),
          ...match,
        })),
      ),
    )
  })

/** The genre entities an IMDb genre's name finds (#347): Meu gosto names
 * the IMDb genres ("Crime"), and a Veto or a Declarado takes the Wikidata
 * entity `WIKIDATA_GENRE` ties each to ("filme policial"). Each as
 * [QID, the name's key], for the rank. */
const imdbGenreAliases = (key: string): ReadonlyArray<[string, string]> =>
  [...WIKIDATA_GENRE].flatMap(([imdb, entity]) => {
    const name = searchKey(genreInPortuguese(imdb))
    return name.includes(key) ? [[entity, name] as [string, string]] : []
  })

/** The rows `entityMatch` reads of the entities a query finds. */
const entityRows = (
  db: Connection,
  query: string,
  kind: EntityKind,
  limit: number,
) =>
  Effect.gen(function* () {
    const trimmed = query.trim()
    const key = searchKey(trimmed)
    return ENTITY_ID.test(trimmed)
      ? yield* db.all(
          `SELECT r.entidade_id AS id, e.rotulo, r.filmes, 0 AS posicao
           FROM rotulos_busca r JOIN entidades e ON e.id = r.entidade_id
           WHERE r.entidade_id = ? AND r.tipo = ?`,
          trimmed,
          kind,
        )
      : yield* db.all(
          // A label that has the query ranks by itself; an entity an IMDb
          // genre's name finds, by that name too: the better counts.
          `SELECT b.*, e.rotulo FROM (
           SELECT entidade_id AS id, filmes, min(${RANK}) AS posicao FROM (
             SELECT entidade_id, k, filmes
             FROM (${keysWith('rotulos_busca', key)}) WHERE tipo = ?2
             UNION ALL
             SELECT r.entidade_id, j.value ->> 1, r.filmes FROM json_each(?4) j
             JOIN rotulos_busca r ON r.entidade_id = j.value ->> 0
               AND r.tipo = ?2)
           GROUP BY entidade_id ORDER BY posicao, filmes DESC, id LIMIT ?3) b
           JOIN entidades e ON e.id = b.id
           ORDER BY b.posicao, b.filmes DESC, b.id`,
          key,
          kind,
          limit,
          JSON.stringify(kind === 'genre' ? imdbGenreAliases(key) : []),
          matchOf(key),
        )
  })

const predicatesOf = (kind: EntityKind) =>
  JSON.stringify(ENTITY_LINKS[kind].map((link) => LINK_PREDICATE[link]))

export const searchEntities = (
  db: Connection,
  query: string,
  kind: EntityKind,
  limit: number,
): Effect.Effect<EntityMatch[], SqliteError> =>
  Effect.gen(function* () {
    const rows = yield* entityRows(db, query, kind, limit)
    return yield* Effect.forEach(rows, (row) =>
      entityMatch(db, row, predicatesOf(kind)),
    )
  })

/** Someone only TMDB has, as the search gives an entity (#3820). */
const entryMatch = (db: Connection, { id, label, rank, films }: EntryMatch) =>
  Effect.map(
    entryKnownFor(db, id),
    ({ films: known, predicates }): EntityMatch => ({
      id,
      label,
      links: LINKS.filter((link) => predicates.has(LINK_PREDICATE[link])),
      filmCount: films,
      knownFor: known.map(filmRef),
      exact: rank === 0,
    }),
  )

/** The people a query finds: the Catálogo's and those only TMDB has, in one
 * order. */
type Voices = Effect.Success<typeof voiceIndex>

const searchPeople = (
  db: Connection,
  query: string,
  limit: number,
  voices: Voices,
) =>
  Effect.gen(function* () {
    const rows = yield* entityRows(db, query, 'person', limit)
    const entries = yield* searchEntries(db, 'person', query, limit)
    const rowOf = new Map(rows.map((row) => [text(row, 'id'), row]))
    const found = [
      ...rows.map((row) => ({
        id: text(row, 'id'),
        label: text(row, 'rotulo'),
        rank: num(row, 'posicao'),
        films: num(row, 'filmes'),
      })),
      ...entries,
    ]
    const seen = new Set(found.map((one) => one.id))
    const key = searchKey(query)
    const added = new Map<string, string[]>()
    for (const [id, actor] of voices) {
      if (seen.has(id)) continue
      const rank = id === query ? 0 : rankOf(searchKey(actor.name), key)
      if (rank === null) continue
      found.push({ id, label: actor.name, rank, films: actor.titles.length })
      added.set(id, actor.titles)
    }
    // The Catálogo's alone keep their order.
    if (entries.length > 0 || added.size > 0) found.sort(byRank)
    return yield* Effect.forEach(found.slice(0, limit), (one) => {
      const titles = added.get(one.id)
      if (titles)
        return Effect.map(
          db.all(
            `SELECT f.id, ${titlesSql('f')}, f.ano FROM filmes f WHERE f.id IN (SELECT value FROM json_each(?)) AND ${isShownSql('f.id')} ORDER BY f.votos DESC,f.id LIMIT 2`,
            JSON.stringify(titles),
          ),
          (known): EntityMatch => ({
            id: one.id,
            label: one.label,
            links: ['cast'],
            filmCount: one.films,
            knownFor: known.map(filmRef),
            exact: one.rank === 0,
          }),
        )
      const row = rowOf.get(one.id)
      return row === undefined
        ? entryMatch(db, one)
        : entityMatch(db, row, predicatesOf('person'))
    })
  })

/** An entity the search found (`id`, `rotulo`, `filmes`, `posicao`), with
 * its links and the films it is best known for. */
const entityMatch = (
  db: Connection,
  row: Row,
  predicates: string,
): Effect.Effect<EntityMatch, SqliteError> =>
  Effect.gen(function* () {
    const id = text(row, 'id')
    const links = yield* db.all(
      'SELECT DISTINCT predicado FROM arestas WHERE entidade_id = ?',
      id,
    )
    const known = yield* db.all(
      `SELECT DISTINCT f.id, ${titlesSql('f')}, f.ano, f.votos FROM arestas a
       JOIN filmes f ON f.id = a.filme_id
       WHERE a.entidade_id = ?1
         AND a.predicado IN (SELECT value FROM json_each(?2))
         AND ${isShownSql('f.id')}
       ORDER BY f.votos DESC, f.id LIMIT 2`,
      id,
      predicates,
    )
    // The index counts every id of the Catálogo.
    const twice = yield* db.get(
      `SELECT count(DISTINCT a.filme_id) AS n FROM json_each(other_releases()) j
       CROSS JOIN arestas a ON a.filme_id = j.value
       WHERE +a.entidade_id = ?1
         AND a.predicado IN (SELECT value FROM json_each(?2))`,
      id,
      predicates,
    )
    const has = new Set(links.map((l) => LINK_OF.get(text(l, 'predicado'))))
    return {
      id,
      label: text(row, 'rotulo'),
      links: LINKS.filter((link) => has.has(link)),
      filmCount:
        num(row, 'filmes') - (twice === undefined ? 0 : num(twice, 'n')),
      knownFor: known.map(filmRef),
      exact: num(row, 'posicao') === 0,
    }
  })

/** A WHERE clause on `filmes f`. */
interface TitleClause {
  readonly sql: string
  readonly params: string[]
}

const orClause = (a: TitleClause, b: TitleClause): TitleClause => ({
  sql: `(${a.sql} OR ${b.sql})`,
  params: [...a.params, ...b.params],
})

const clauseOf = (keys: TitleKeys, key: string): TitleClause =>
  key.length >= TRIGRAM
    ? {
        sql: `f.id IN (SELECT ${shownIdSql('r.filme_id')} FROM ${keys}_fts
               JOIN ${keys} r ON r.rowid = ${keys}_fts.rowid
               WHERE ${keys}_fts MATCH ?)`,
        params: [matchOf(key)],
      }
    : {
        sql: `f.id IN (SELECT ${shownIdSql('filme_id')} FROM ${keys}
               WHERE chave >= ? AND chave < ? || char(1114111))`,
        params: [key, key],
      }

/** The films (or shows) one of whose titles has `query`, folded, as WHERE
 * clauses (the Galeria's title search, #1477): the trigram index, or below
 * a trigram the keys that start with it, as `searchCatalog` matches. `own`
 * takes the films' own titles, `others` the ones of other countries (#3816)
 * and the short names,
 * `whole` those that are the whole query and `any` own and others. Null when the query is under `SEARCH_MIN_LENGTH`. */
export const titleClause = (
  query: string,
): Readonly<Record<'own' | 'others' | 'whole' | 'any', TitleClause>> | null => {
  const key = searchKey(query.trim())
  if (key.length < SEARCH_MIN_LENGTH) return null
  const own = clauseOf('titulos_busca', key)
  const others = orClause(clauseOf('titulos_de_paises', key), {
    sql: `f.id IN (SELECT ${shownIdSql('filme_id')} FROM siglas_de_titulos WHERE sigla = ?)`,
    params: [key],
  })
  return {
    own,
    others,
    whole: {
      sql: `f.id IN (SELECT ${shownIdSql('filme_id')} FROM titulos_de_paises
             WHERE chave = ?)`,
      params: [key],
    },
    any: orClause(own, others),
  }
}

/** Whether `film` comes right after the film whose own title is the whole of
 * `key`, by its own titles too ("The Making of Jay Kelly"). Only the trigrams
 * say it, and only a film that has the key in a title of its own asks them. */
const comesNext = (
  db: Connection,
  film: string,
  key: string,
  year: number | null,
) =>
  Effect.gen(function* () {
    const has = yield* db.all(
      // An entry hidden under this one brings its own titles.
      `WITH entries AS (SELECT ?2 AS id UNION ALL
         SELECT value FROM json_each(other_releases()) WHERE shown_title(value) = ?2)
       SELECT 1 FROM entries JOIN titulos_busca t ON t.filme_id = entries.id
       WHERE instr(t.chave, ?1) > 0
       UNION ALL
       SELECT 1 FROM entries JOIN siglas_de_titulos s ON s.filme_id = entries.id
       WHERE s.sigla = ?1 LIMIT 1`,
      key,
      film,
    )
    if (has.length === 0) return false
    const own = titlesWith('titulos_busca', key)
    const films = titlesOf('film', false)
    const [, second] = yield* bestTitles(db, own, films, key, year, 2)
    return second !== undefined && text(second.row, 'id') === film
  })

/** The one film whose own title is the whole of `title`, or null when none
 * or several films have it. A film that has it in another country counts
 * against it too, unless it is the next one by its own titles: these are the
 * films a search of two gives as exact. */
const filmTitled = (db: Connection, title: string) =>
  Effect.gen(function* () {
    const { key, year } = titleQuery(title)
    if (key.length < SEARCH_MIN_LENGTH) return null
    const whole = (source: string) =>
      bestTitles(db, source, titlesOf('film', false), key, year, 2)
    const [film, second] = yield* whole(WHOLE_OWN)
    if (!film || second) return null
    const id = text(film.row, 'id')
    const others = (yield* whole(WHOLE_ELSEWHERE))
      .map(({ row }) => text(row, 'id'))
      .filter((other) => other !== id)
    const [other] = others
    // Only one film comes next.
    if (others.length > 1) return null
    if (other && !(yield* comesNext(db, other, key, year))) return null
    return {
      id,
      originalTitle:
        textOrNull(film.row, 'titulo_original') ?? text(film.row, 'titulo'),
    }
  })

/** For each of `titles`, the one film it names (`filmTitled`). It reads the
 * indexes of whole titles, and the trigrams, whose cost on every title of the
 * cinemas held the site for seconds (#5154), only for a rare one
 * (`comesNext`), and keeps the answer until
 * the Catálogo changes. */
export const filmsTitled = (titles: readonly string[]) =>
  Effect.flatMap(Sqlite, (sqlite) =>
    sqlite.read((db) =>
      db.memo(
        `films-titled:${JSON.stringify(titles)}`,
        // Other requests run between two titles.
        Effect.forEach(titles, (title) =>
          Effect.andThen(Effect.yieldNow, filmTitled(db, title)),
        ),
        'untilJoin',
      ),
    ),
  )

/** The query and the limit of a search; `invalid_usage` on a query too
 * short or a limit out of range. */
const checked = (request: { query: string; limit?: number }) =>
  Effect.gen(function* () {
    const query = request.query.trim()
    if (searchKey(query).length < SEARCH_MIN_LENGTH)
      return yield* engineError(
        'invalid_usage',
        `buscar precisa de pelo menos ${SEARCH_MIN_LENGTH} letras ou números`,
      )
    const limit = request.limit ?? SEARCH_LIMIT
    if (!Number.isInteger(limit) || limit < 1 || limit > SEARCH_LIMIT_MAX)
      return yield* engineError(
        'invalid_usage',
        `o limite da busca vai de 1 a ${SEARCH_LIMIT_MAX}`,
      )
    return { query, limit }
  })

/** The Títulos with `query` in a title, films, séries and anime in one list
 * (#3189), the best match first and then the most voted: the search of a
 * field that takes any title. Fails as `searchCatalog`. */
export const searchTitles = (request: {
  readonly query: string
  readonly limit?: number
}): Effect.Effect<
  TitleSearch,
  EngineError | SqliteError,
  Sqlite | PlaceholderServices
> =>
  Effect.gen(function* () {
    const { query, limit } = yield* checked(request)
    return yield* (yield* Sqlite).read((db) =>
      Effect.gen(function* () {
        const found = yield* findTitles(db, query, ANY_TITLE, limit)
        const titles = yield* Effect.forEach(found, (one) =>
          Effect.gen(function* () {
            const kind = titleKindOf(one.row)
            const film = yield* filmMatch(db, one)
            const seasons =
              kind.kind === 'show' ? yield* showSeasons(db, film.id) : null
            return { ...film, ...kind, seasons } satisfies TitleMatch
          }),
        )
        return { query, titles }
      }),
    )
  })

/** Searches the Catálogo for `query` (a name, "Título (ano)", a tt… or a
 * Q…). Fails `invalid_usage` on a query too short or a limit out of range. */
export const searchStored = (
  request: CatalogSearchRequest,
  voices: Voices = new Map(),
): Effect.Effect<
  CatalogSearch,
  EngineError | SqliteError,
  Sqlite | PlaceholderServices
> =>
  Effect.gen(function* () {
    const { query, limit } = yield* checked(request)
    const kinds = new Set<SearchKind>(
      request.kinds === undefined || request.kinds.length === 0
        ? SEARCH_KINDS
        : request.kinds,
    )
    const sqlite = yield* Sqlite
    return yield* sqlite.read((db) =>
      Effect.gen(function* () {
        const entities = (kind: EntityKind) =>
          kinds.has(kind)
            ? searchEntities(db, query, kind, limit)
            : Effect.succeed([])
        const found = (kind: 'film' | 'show') =>
          kinds.has(kind) || kinds.has('anime')
        return {
          query,
          films: found('film')
            ? yield* searchFilms(db, query, limit, !kinds.has('film'))
            : [],
          shows: found('show')
            ? yield* searchShows(db, query, limit, !kinds.has('show'))
            : [],
          people:
            kinds.has('person') && request.onlyCatalog !== true
              ? yield* searchPeople(db, query, limit, voices)
              : yield* entities('person'),
          genres: yield* entities('genre'),
          series: yield* entities('series'),
        }
      }),
    )
  })

export const searchCatalog = Effect.fnUntraced(function* (
  request: CatalogSearchRequest,
) {
  const people =
    !request.onlyCatalog &&
    (!request.kinds?.length || request.kinds.includes('person'))
  return yield* searchStored(request, people ? yield* voiceIndex : undefined)
})
