import type { StatsKind } from './kind.ts'
import { Effect } from 'effect'
import {
  type Connection,
  type SqliteError,
  Sqlite,
  otherReleases,
} from '../sqlite/Sqlite.ts'
import { isShownSql } from '../catalog/shown-entry.ts'
import { num, text, numOrNull, textOrNull } from '../sqlite/row.ts'
import {
  type SecondTitle,
  titlesSql,
  secondOf,
  portugueseLabelSql,
} from '../catalog/title.ts'
import { animeSql, titleKindSql } from '../catalog/title-kind.ts'
import type { RankingTuning } from './sections/index.ts'
import { casefold } from '../compat/text.ts'
import type { DataStore } from '../data/DataStore.ts'
import { readPersonBySlug } from '../people/people.ts'
import { AccountAccess } from '../runtime/Run.ts'
import {
  engineError,
  type EngineError,
  type Environment,
} from '../runtime/EngineError.ts'
import {
  readFilmList,
  readFilmLists,
  shownItems,
  type FilmList,
} from '../social/lists.ts'
import { visibilityFor, type SocialItem } from '../social/visibility.ts'

// The film set of the Estatísticas (#610, map #586): the period picks the films and the viewings a section counts, and every
// section reads only that. All time, the films are her Filmes vistos, those of her Histórico (`watch_facts`, #2959). A year
// (#614) is her Assistidas of that year: the films are the distinct ones. In both, every viewing after a film's first in the
// period is a repeat, so films and repeats together are the Vezes, and a Reprise of a film first seen before the year counts
// its runtime once there. A Lista (#631) narrows
// either to its films. The public set (#630) leaves out what only her "só eu" watches give (an app watch's, #1742, a former
// Diário entry's among them, or a Sessão's she hid, map #1740: `private_facts`): those Assistidas, and the films only they
// make Já vistos; a Reprise there is one of the times it shows.

/** The period a stats page covers: all time or one calendar year. */
export type StatsPeriod = 'all' | { readonly year: number }

/** One Assistida of the set. */
export interface Viewing {
  readonly film: string
  /** Her watch day, `YYYY-MM-DD`. */
  readonly date: string
  /** A Reprise: the Rewatch flag or an earlier Assistida of the film. */
  readonly repeat: boolean
}

/** Who reads the set: she herself, or anyone (no "só eu" watch). */
export type StatsAudience = 'self' | 'public'

export interface FilmSet {
  readonly person: string
  readonly audience: StatsAudience
  /** The year of the period; null all time. */
  readonly year: number | null
  /** Her films in the period, each once. */
  readonly films: ReadonlyArray<string>
  /** The film of each extra viewing counted in the time, once each. */
  readonly repeats: ReadonlyArray<string>
  /** Her Assistidas in the period, by day. */
  readonly viewings: ReadonlyArray<Viewing>
  /** The Lista's titles when the set was narrowed to one (#631), shows
   * included (#629); null for all of hers. */
  readonly within: ReadonlyArray<string> | null
}

/** Leaves out the Séries de TV (#507): the Estatísticas count films; a
 * Nota of a show is a Já visto too. Their own stats are #629's. A lookup
 * of each of her films by its key, not a list of every show of the
 * Catalog, which read the whole `filmes` table on each query (#1085). */
export const NOT_SHOW = `NOT EXISTS (SELECT 1 FROM filmes s
  WHERE s.id = filme_id AND s.kind = 'show')`

/** Only the Séries de TV, by the same lookup as `NOT_SHOW`. */
export const IS_SHOW = `EXISTS (SELECT 1 FROM filmes s
  WHERE s.id = filme_id AND s.kind = 'show')`

/** `?2` is 1 for the public set. */
const SEEN = `SELECT DISTINCT filme_id FROM watch_facts WHERE pessoa = ?1
  AND NOT (?2 AND privada)
  AND ${NOT_SHOW} ORDER BY filme_id`

/** Her Assistidas as anyone may see them: as the view, over the watches
 * that are not "só eu" alone, so what comes before one is a watch the
 * reader sees too. */
const PUBLIC_VIEWINGS = `(SELECT pessoa, filme_id, day AS data,
    max(marcada) = 1 OR row_number() OVER (
      PARTITION BY filme_id ORDER BY day) > 1 AS reprise
  FROM watch_facts WHERE pessoa = ?1 AND day IS NOT NULL AND NOT privada
  GROUP BY filme_id, day)`

/** The Assistidas of `?2`'s year (all when null). */
const viewingsSql = (audience: StatsAudience) => `
  SELECT filme_id, data, reprise
  FROM ${audience === 'self' ? 'assistidas' : PUBLIC_VIEWINGS}
  WHERE pessoa = ?1 AND (?2 IS NULL OR substr(data, 1, 4) = ?2)
    AND ${NOT_SHOW}
  ORDER BY data, filme_id`

const allViewings = (
  db: Connection,
  person: string,
  year: number | null,
  audience: StatsAudience,
): Effect.Effect<ReadonlyArray<Viewing>, SqliteError> =>
  Effect.map(
    db.all(viewingsSql(audience), person, year === null ? null : String(year)),
    (rows) =>
      rows.map((row) => ({
        film: text(row, 'filme_id'),
        date: text(row, 'data'),
        repeat: num(row, 'reprise') === 1,
      })),
  )

/** Distinct films of the viewings, and every viewing after a film's first. */
const byFilm = (viewings: ReadonlyArray<Viewing>) => {
  const films = new Set<string>()
  const repeats: Array<string> = []
  for (const { film } of viewings)
    if (films.has(film)) repeats.push(film)
    else films.add(film)
  return { films: [...films].sort(), repeats }
}

/** Her film set for the period, as `audience` may see it. */
export const filmSet = (
  db: Connection,
  person: string,
  period: StatsPeriod,
  audience: StatsAudience = 'self',
): Effect.Effect<FilmSet, SqliteError> =>
  Effect.gen(function* () {
    const year = period === 'all' ? null : period.year
    const viewings = yield* allViewings(db, person, year, audience)
    const base = { person, audience, year, viewings, within: null }
    const dated = byFilm(viewings)
    if (year !== null) return { ...base, ...dated }
    const films = (yield* db.all(
      SEEN,
      person,
      audience === 'public' ? 1 : 0,
    )).map((row) => text(row, 'filme_id'))
    return { ...base, films, repeats: dated.repeats }
  })

/** The set with only `films`: a Lista's films she saw in the period, and
 * their viewings and repeats. */
export const narrowTo = (
  set: FilmSet,
  films: ReadonlyArray<string>,
): FilmSet => {
  const already = set.within === null ? null : new Set(set.within)
  const within = films.filter((film) => already?.has(film) ?? true)
  const kept = new Set(within)
  return {
    ...set,
    within,
    films: set.films.filter((film) => kept.has(film)),
    repeats: set.repeats.filter((film) => kept.has(film)),
    viewings: set.viewings.filter((viewing) => kept.has(viewing.film)),
  }
}

/** Her set with no film, read from nothing: the film sections of a page
 * that counts only the Séries de TV, whose section reads her episodes. */
const noFilms = (
  person: string,
  period: StatsPeriod,
  audience: StatsAudience,
): FilmSet => ({
  person,
  audience,
  year: period === 'all' ? null : period.year,
  films: [],
  repeats: [],
  viewings: [],
  within: null,
})

/** The anime among the films and the Séries she saw. */
const ANIME_SEEN = `SELECT id FROM (
  SELECT f.id, ${animeSql('f')} FROM filmes f WHERE f.id IN (
    SELECT filme_id FROM watch_facts WHERE pessoa = ?1
    UNION SELECT serie_id FROM episodios_vistos WHERE pessoa = ?1)
) WHERE anime`

/** Her set for what the page counts: no film for the Séries, her anime
 * alone, films and Séries, for Anime. */
export const statsSet = (
  db: Connection,
  person: string,
  period: StatsPeriod,
  audience: StatsAudience,
  kind: StatsKind,
): Effect.Effect<FilmSet, SqliteError> =>
  Effect.gen(function* () {
    if (kind === 'shows') return noFilms(person, period, audience)
    const set = yield* filmSet(db, person, period, audience)
    if (kind !== 'anime') return set
    const rows = yield* db.all(ANIME_SEEN, person)
    return narrowTo(
      set,
      rows.map((row) => text(row, 'id')),
    )
  })

/** `films`, bound as one parameter for `IN (SELECT value FROM
 * json_each(?))`. */
export const asJson = (films: ReadonlyArray<string>): string =>
  JSON.stringify(films)

// "The 250 highest IMDb ratings of the Catalog" (#617) and the watchlist of the progress.

// Each progress item keeps its full counts. Read the display titles of just the two previews, in one batch for the
// whole section (#1693).

interface ProgressFilm extends SecondTitle {
  readonly filmId: string
  /** Null for a film the Catálogo no longer has. */
  readonly title: string | null
  readonly year: number | null
  /** In the period's film set, with the same audience as the counts. */
  readonly seen: boolean
}

const withProgress = <A>(
  db: Connection,
  set: FilmSet,
  groups: readonly { item: A; films: readonly string[] }[],
  maxFilms: number,
) =>
  Effect.gen(function* () {
    const watched = new Set(set.films)
    const previews = groups.map(({ item, films }) => {
      const seen = films.filter((id) => watched.has(id))
      const missing = films.filter((id) => !watched.has(id))
      return {
        item,
        seen: seen.length,
        total: films.length,
        ids: [...missing.slice(0, 10), ...seen.slice(0, maxFilms)],
      }
    })
    const ids = [...new Set(previews.flatMap((p) => p.ids))]
    const rows =
      ids.length === 0
        ? []
        : yield* db.all(
            `SELECT f.id, ${titlesSql('f')}, f.ano
     FROM filmes f WHERE f.id IN (SELECT value FROM json_each(?))`,
            asJson(ids),
          )
    const catalog = new Map(rows.map((row) => [text(row, 'id'), row]))
    return previews.map(({ item, seen, total, ids }) => ({
      ...item,
      seen,
      total,
      titles: ids.map((filmId): ProgressFilm => {
        const row = catalog.get(filmId)
        return {
          filmId,
          seen: watched.has(filmId),
          title: row ? text(row, 'titulo') : null,
          ...(row && secondOf(row)),
          year: row ? numOrNull(row, 'ano') : null,
        }
      }),
    }))
  })

interface TopRatedProgress {
  readonly seen: number
  readonly titles: readonly ProgressFilm[]
  /** `[stats] top_rated_size`, or fewer when the Catalog has fewer. */
  readonly total: number
}

interface WatchlistProgress {
  /** Films on her watchlist now, not Já visto. */
  readonly current: number
  /** Films on the watchlists kept, seen or not. */
  readonly listed: number
  /** How many of those are in the set. */
  readonly seen: number
  readonly titles: readonly ProgressFilm[]
}

const TOP_RATED = `
SELECT id FROM filmes
WHERE kind = 'film' AND votos >= ?1 AND nota_imdb IS NOT NULL
  AND ${isShownSql('id')}
ORDER BY nota_imdb DESC, votos DESC, id
LIMIT ?2
`

/** The films of the list, from the Catálogo alone: kept for as long as
 * the database file is the same (`Connection.memo`, #1085), since the
 * query reads every row of `filmes`. */
export const topRated = (
  db: Connection,
  tuning: RankingTuning,
): Effect.Effect<ReadonlyArray<string>, SqliteError> =>
  db.memo(
    `stats-top-rated:${tuning.top_rated_min_votes}:${tuning.top_rated_size}`,
    Effect.map(
      db.allAlone(TOP_RATED, tuning.top_rated_min_votes, tuning.top_rated_size),
      (rows) => rows.map((row) => text(row, 'id')),
    ),
  )

/** The highest IMDb ratings among the films with `[stats]
 * top_rated_min_votes` votes, ties by votes. */
export const topRatedProgress = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
): Effect.Effect<TopRatedProgress, SqliteError> =>
  Effect.gen(function* () {
    const films = yield* topRated(db, tuning)
    const result = yield* withProgress(
      db,
      set,
      [{ item: {}, films }],
      tuning.max_films,
    )
    return result[0]!
  })

const WATCHLIST = `
SELECT DISTINCT w.filme_id, NOT EXISTS (
  SELECT 1 FROM ja_vistos j WHERE j.pessoa = w.pessoa AND j.filme_id = w.filme_id
) AS atual
FROM watchlist w WHERE w.pessoa = ?1
  AND NOT EXISTS (SELECT 1 FROM filmes s
    WHERE s.id = w.filme_id AND s.kind = 'show')
ORDER BY w.filme_id
`

/** The films on her watchlists, seen or not, and how many are on it now. */
export const watchlistFilms = (db: Connection, person: string) =>
  Effect.map(db.all(WATCHLIST, person), (rows) => ({
    films: rows.map((row) => text(row, 'filme_id')),
    current: rows.filter((row) => row['atual'] === 1).length,
  }))

/** Her watchlist: each source keeps the list of its latest export (#280),
 * so "listed" is every film on those lists. */
export const watchlistProgress = (
  db: Connection,
  set: FilmSet,
  maxFilms: number,
): Effect.Effect<WatchlistProgress, SqliteError> =>
  Effect.gen(function* () {
    const { films, current } = yield* watchlistFilms(db, set.person)
    const result = yield* withProgress(db, set, [{ item: {}, films }], maxFilms)
    const { seen, total, titles } = result[0]!
    return { current, listed: total, seen, titles }
  })

// The official lists of the progress (#617): each curated list of `config/curated_lists.toml` and the winners of
// each award of `config/awards.toml`, seen against the Catalog's films on them. A film with a festival's top prize,
// won or nominated, competed there too (#411).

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
WHERE ${isShownSql('a.filme_id')}
ORDER BY alvo.chave, a.filme_id
`

/** A list of the config with its films in the Catalog. */
export interface ListFilms {
  readonly item: { readonly key: string; readonly label: string }
  readonly films: ReadonlyArray<string>
}

/** Each label's list, in the order of `labels`; a list without a film in
 * the Catalog is out. */
const listed = (
  db: Connection,
  labels: ReadonlyArray<readonly [string, string]>,
  targets: ReadonlyArray<Target>,
): Effect.Effect<ReadonlyArray<ListFilms>, SqliteError> =>
  Effect.map(db.all(FILMS, JSON.stringify(targets)), (rows) => {
    const byKey = Map.groupBy(rows, (row) => text(row, 'chave'))
    return labels.flatMap(([key, label]) => {
      const films = byKey.get(key)?.map((row) => text(row, 'filme_id'))
      return films === undefined ? [] : [{ item: { key, label }, films }]
    })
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
export const curatedListFilms = (db: Connection, config: ProgressConfig) => {
  const lists = Object.entries(config.curatedLists)
  return listed(
    db,
    lists.map(([key, list]) => [key, list.label]),
    lists.flatMap(([key, list]) => listTargets(key, list.top_prize)),
  )
}

/** The winners of each award; a nomination is not a win. */
export const awardWinners = (db: Connection, config: ProgressConfig) => {
  const awards = Object.entries(config.awards)
  return listed(
    db,
    awards.map(([key, award]) => [key, award.win]),
    awards.map(([key]) => [key, 'premio', key]),
  )
}

/** `lists` with how many of each she saw. */
export const listsProgress = (
  db: Connection,
  set: FilmSet,
  lists: Effect.Effect<ReadonlyArray<ListFilms>, SqliteError>,
  maxFilms: number,
): Effect.Effect<ReadonlyArray<ProgressList>, SqliteError> =>
  Effect.flatMap(lists, (groups) => withProgress(db, set, groups, maxFilms))

// Her own Listas in the progress (#631, map #586): seen / total for each Lista she made and each one of whom she
// follows, as Letterboxd gives for any list. A Lista counts only when both she and whoever asks may see it (the
// visibility rule, #591): a private Lista of hers never reaches a keeper's page, and one of whom she follows only
// while it is public.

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
    const releases = yield* otherReleases
    return lists
      .map((list) => ({ ...list, items: shownItems(releases, list.items) }))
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
): Effect.Effect<
  FilmList,
  EngineError | SqliteError,
  DataStore | Environment | Sqlite
> =>
  Effect.gen(function* () {
    const list = yield* readFilmList(id)
    const counts = yield* canCount(person)
    if (list === null || !counts(list))
      return yield* engineError('not_found', `nenhuma Lista '${id}'`)
    return { ...list, items: shownItems(yield* otherReleases, list.items) }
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

// The Séries de filmes of the progress (#617): each film series she started (a film of it in her set), complete
// when she saw every film of it in the Catalog, almost complete when one is missing. Only a series of films counts,
// as in the Série na ordem (#165); a franchise does not, nor a series with a single film in the Catalog. A series
// is named in Portuguese, Wikidata's `pt-br` or `pt`; without one, by its first film: "O Poderoso Chefão e
// sequências" (#1362), never Wikidata's English.

const FILM_SERIES = 'Q24856'

interface SeriesFilm extends SecondTitle {
  readonly filmId: string
  readonly title: string
  readonly year: number | null
}

interface SeriesProgress {
  /** The series' QID. */
  readonly key: string
  readonly label: string
  readonly seen: number
  readonly total: number
  readonly titles: readonly ProgressFilm[]
}

interface StatsSeries {
  readonly complete: ReadonlyArray<SeriesProgress>
  readonly almostComplete: ReadonlyArray<
    SeriesProgress & { readonly missing: SeriesFilm }
  >
}

const SERIES = `
SELECT DISTINCT a.entidade_id AS serie,
       CASE WHEN ${portugueseLabelSql('e')}
            THEN COALESCE(NULLIF(r.pt_br, ''), NULLIF(r.pt, ''), e.rotulo) END AS rotulo,
       a.filme_id, ${titlesSql('f')}, f.ano,
       a.filme_id IN (SELECT value FROM json_each(?1)) AS visto
FROM arestas a
JOIN filmes f ON f.id = a.filme_id
JOIN entidades e ON e.id = a.entidade_id
LEFT JOIN rotulos_wikidata r ON r.item = e.id
WHERE a.predicado = 'serie' AND ${isShownSql('a.filme_id')}
  AND a.entidade_id IN (SELECT item FROM series_de_filmes WHERE raiz = ?2)
  AND a.entidade_id IN (
    SELECT entidade_id FROM arestas
    WHERE predicado = 'serie' AND filme_id IN (SELECT value FROM json_each(?1)))
ORDER BY a.entidade_id, f.ano, a.filme_id
`

interface Series {
  readonly key: string
  readonly label: string
  readonly seen: Array<SeriesFilm>
  readonly missing: Array<SeriesFilm>
}

const byLabel = (a: SeriesProgress, b: SeriesProgress): number =>
  a.label.localeCompare(b.label, 'pt-BR')

const progressOf = (series: Series, maxFilms: number): SeriesProgress => ({
  key: series.key,
  label: series.label,
  seen: series.seen.length,
  titles: [
    ...series.missing.map((f) => ({ ...f, seen: false })),
    ...series.seen.slice(0, maxFilms).map((f) => ({ ...f, seen: true })),
  ],
  total: series.seen.length + series.missing.length,
})

const summary = (
  started: ReadonlyArray<Series>,
  maxFilms: number,
): StatsSeries => {
  return {
    complete: started
      .filter((s) => s.missing.length === 0)
      .map((s) => progressOf(s, maxFilms))
      .toSorted(byLabel),
    almostComplete: started
      .flatMap((s) =>
        s.missing.length === 1
          ? [{ ...progressOf(s, maxFilms), missing: s.missing[0]! }]
          : [],
      )
      .toSorted(byLabel),
  }
}

/** The Séries de filmes with a film among `films`, each with all its
 * films by year. */
export const startedSeries = (db: Connection, films: ReadonlyArray<string>) =>
  Effect.map(db.all(SERIES, asJson(films), FILM_SERIES), (rows) => {
    const series = new Map<string, Series>()
    for (const row of rows) {
      const key = text(row, 'serie')
      // The rows come by year: the first is the series' first film.
      const entry: Series = series.get(key) ?? {
        key,
        label:
          textOrNull(row, 'rotulo') ?? `${text(row, 'titulo')} e sequências`,
        seen: [],
        missing: [],
      }
      const found = row['visto'] === 1 ? entry.seen : entry.missing
      found.push({
        filmId: text(row, 'filme_id'),
        title: text(row, 'titulo'),
        ...secondOf(row),
        year: numOrNull(row, 'ano'),
      })
      series.set(key, entry)
    }
    return [...series.values()].filter(
      (s) => s.seen.length + s.missing.length > 1,
    )
  })

export const seriesProgress = (
  db: Connection,
  set: FilmSet,
  maxFilms: number,
): Effect.Effect<StatsSeries, SqliteError> =>
  Effect.map(startedSeries(db, set.films), (all) => summary(all, maxFilms))

/** The titles in the JSON list `?2` as the page draws them, with the Nota
 * of `rating`, which reads the Pessoa from `?1`. */
export const titleRowsSql = (rating: string) => `
SELECT f.id, ${titlesSql('f')}, f.ano, f.duracao_min,
       f.nota_imdb, ${titleKindSql('f')}, ${rating} AS nota
FROM json_each(?2) j JOIN filmes f ON f.id = j.value
`
