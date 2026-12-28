import { stillAiring } from '../../catalog/episode-calendar.ts'
import { Effect } from 'effect'
import type { Connection, SqliteError, Row } from '../../sqlite/Sqlite.ts'
import { num, numOrNull, text, textOrNull } from '../../sqlite/row.ts'
import {
  asJson,
  IS_SHOW,
  type FilmSet,
  NOT_SHOW,
  type Viewing,
  filmListsProgress,
  type ListInView,
  awardWinners,
  curatedListFilms,
  listsProgress,
  type ProgressConfig,
  topRatedProgress,
  watchlistProgress,
  seriesProgress,
} from '../film-set.ts'
import {
  type SecondTitle,
  titlesSql,
  secondOf,
  displayTitleSql,
  genreInPortuguese,
  tagLabels,
} from '../../catalog/title.ts'
import {
  type Weights,
  type EngineError,
  Environment,
} from '../../runtime/EngineError.ts'

import { TOP_BILLED } from '../../people/taste-analysis.ts'
import { GENOME_MIN_RELEVANCE } from '../../evidence/ruler.ts'
import { moodFilms } from '../../recommendation/constraints/filters.ts'
import { readMoods } from '../../recommendation/preferences.ts'
import { pyRound } from '../../compat/text.ts'
import { shownEpisodes } from '../../episodes/actions.ts'
import { timedPart } from '../../runtime/timing.ts'

// Ratings spread (#610): her Notas on the films of the set, on 1 to 10 in steps of 1, with their count and mean.
// Only the Notas of her Escala (Tipo nota, in force, not pairwise), as the Análise do gosto reads them.

export interface RatingBucket {
  /** 1 to 10. */
  readonly rating: number
  readonly count: number
}

export interface StatsRatings {
  readonly count: number
  /** The mean on 1 to 10; null without Notas. */
  readonly mean: number | null
  /** One per rating from 1 to 10; none without Notas. */
  readonly buckets: ReadonlyArray<RatingBucket>
  /** Her Escala's Notas of Séries de TV, out of this count: all time and
   * unnarrowed only, so the page can say why the other screens, which count
   * every Nota, count more (#1106); 0 otherwise. */
  readonly showRatings: number
}

/** Her Escala's Notas of the set, 0,5 to 5. */
const SCALE_RATINGS = `SELECT filme_id, nota FROM notas_vigentes
  WHERE pessoa = ?1 AND tipo = 'nota' AND NOT par_a_par
    AND filme_id IN (SELECT value FROM json_each(?2))`

/** The Fatos of her "só eu" watches (#1742; a private Diário entry since #1744). */
const PRIVATE_DIARY = `SELECT fato_id FROM private_facts`

/** The same without her "só eu" watches: the Nota in force among the others, as `notas_vigentes` picks it. */
const PUBLIC_SCALE_RATINGS = `SELECT filme_id, nota FROM (
    SELECT filme_id, nota, tipo, par_a_par, row_number() OVER (
      PARTITION BY filme_id ORDER BY data DESC, fato_id) AS ordem
    FROM notas WHERE pessoa = ?1 AND fato_id NOT IN (${PRIVATE_DIARY})
  ) WHERE ordem = 1 AND tipo = 'nota' AND NOT par_a_par
    AND filme_id IN (SELECT value FROM json_each(?2))`

/** Her Escala's Notas of Séries de TV as `scaleRatings` picks them, over
 * no set: the count Avaliar and Meu gosto add to the films' (#1106). */
const SHOW_RATINGS = `SELECT count(*) AS n FROM notas_vigentes
  WHERE pessoa = ?1 AND tipo = 'nota' AND NOT par_a_par AND ${IS_SHOW}`

const PUBLIC_SHOW_RATINGS = `SELECT count(*) AS n FROM (
    SELECT filme_id, tipo, par_a_par, row_number() OVER (
      PARTITION BY filme_id ORDER BY data DESC, fato_id) AS ordem
    FROM notas WHERE pessoa = ?1 AND fato_id NOT IN (${PRIVATE_DIARY})
  ) WHERE ordem = 1 AND tipo = 'nota' AND NOT par_a_par AND ${IS_SHOW}`

/** Her Escala's Notas of the set as its audience may see them, with her slug
 * bound as `?1` and the films as `?2`. */
const scaleRatings = (set: Pick<FilmSet, 'audience'>): string =>
  set.audience === 'self' ? SCALE_RATINGS : PUBLIC_SCALE_RATINGS

/** Her Escala's Nota of the film `film` (a column of the outer query), as
 * `audience` may see it, 0,5 to 5, or NULL: the Nota in force of the film,
 * as `scaleRatings` picks it, read through the index on (pessoa,
 * filme_id). A section that joins her Notas to many rows reads them this
 * way: the join to `scaleRatings` read every Nota of hers again for each
 * row, its subquery having no index (#1085). */
export const scaleRatingOf = (
  set: Pick<FilmSet, 'audience'>,
  film: string,
): string => `(SELECT CASE WHEN n.tipo = 'nota' AND NOT n.par_a_par
                    THEN n.nota END
  FROM notas n WHERE n.pessoa = ?1 AND n.filme_id = ${film}${
    set.audience === 'self' ? '' : ` AND n.fato_id NOT IN (${PRIVATE_DIARY})`
  }
  ORDER BY n.data DESC, n.fato_id LIMIT 1)`

/** A Nota of 0,5 to 5 on 1 to 10. */
export const outOfTen = (rating: number): number =>
  Math.min(10, Math.max(1, Math.round(rating * 2)))

export const ratings = (
  db: Connection,
  set: FilmSet,
): Effect.Effect<StatsRatings, SqliteError> =>
  Effect.gen(function* () {
    const rows = yield* db.all(scaleRatings(set), set.person, asJson(set.films))
    const showRatings =
      set.year === null && set.within === null
        ? num(
            (yield* db.all(
              set.audience === 'self' ? SHOW_RATINGS : PUBLIC_SHOW_RATINGS,
              set.person,
            ))[0]!,
            'n',
          )
        : 0
    const notes = rows.map((row) => outOfTen(num(row, 'nota')))
    if (notes.length === 0)
      return { count: 0, mean: null, buckets: [], showRatings }
    const buckets = Array.from({ length: 10 }, (_, i) => ({
      rating: i + 1,
      count: notes.filter((n) => n === i + 1).length,
    }))
    const sum = notes.reduce((total, n) => total + n, 0)
    return {
      count: notes.length,
      mean: sum / notes.length,
      buckets,
      showRatings,
    }
  })

// A ranking of the Estatísticas (#615, map #586): the items her films link to (a genre, a country, a director...),
// the most watched by how many of her films each has, and the highest rated by the mean of her Notas on them, among
// the items with at least `[stats] min_films_highest_rated` rated films. Each item keeps the films behind it.

/** A film of the set behind an item. */
export interface StatsFilm extends SecondTitle {
  readonly filmId: string
  readonly title: string | null
  readonly year: number | null
  /** Her Nota on 1 to 10; null when she gave none. */
  readonly rating: number | null
}

export interface StatsItem {
  /** The IMDb genre, the entity's QID or the language's QID. */
  readonly key: string
  readonly label: string
  /** How many films of the set it has. */
  readonly films: number
  /** How many of them she rated. */
  readonly rated: number
  /** The mean of those Notas on 1 to 10; null when she rated none. */
  readonly mean: number | null
  /** Its films, her highest Notas first, at most `[stats] max_films`. */
  readonly titles: ReadonlyArray<StatsFilm>
}

export interface StatsRanking {
  /** The `[stats] top` items with the most films. */
  readonly mostWatched: ReadonlyArray<StatsItem>
  /** The `[stats] top` items with the highest mean, ties by films. */
  readonly highestRated: ReadonlyArray<StatsItem>
}

export type RankingTuning = Weights['stats']

/** A query of (filme_id, chave, rotulo), one row per film and item, over
 * the films bound as `?2` (`?1` is her slug). */
type Links = string

const linked = (set: FilmSet, links: Links) => `
SELECT l.filme_id, l.chave, l.rotulo, ${titlesSql('f')}, f.ano,
       ${scaleRatingOf(set, 'l.filme_id')} AS nota
FROM (${links}) l
LEFT JOIN filmes f ON f.id = l.filme_id
`

interface Group {
  readonly key: string
  readonly label: string
  readonly films: Array<StatsFilm>
}

/** A row of (filme_id, titulo, ano, nota) as a film of the set. */
export const statsFilm = (row: Row): StatsFilm => {
  const rating = numOrNull(row, 'nota')
  return {
    filmId: text(row, 'filme_id'),
    title: textOrNull(row, 'titulo'),
    ...secondOf(row),
    year: numOrNull(row, 'ano'),
    rating: rating === null ? null : rating * 2,
  }
}

/** Turns the stored label into the one shown; undefined leaves the item
 * out. */
type Label = (raw: string) => string | undefined

/** By key; with `byShown`, by the label shown, so two keys of one label
 * are one item, each film once (the themes' tags, #1239), keyed by the
 * first. */
const grouped = (
  rows: ReadonlyArray<Row>,
  label: Label,
  byShown = false,
): ReadonlyArray<Group> => {
  const groups = new Map<string, Group>()
  for (const row of rows) {
    const raw = text(row, 'chave')
    const shown = byShown
      ? label(text(row, 'rotulo'))
      : (groups.get(raw)?.label ?? label(text(row, 'rotulo')))
    if (shown === undefined) continue
    const at = byShown ? shown : raw
    const group = groups.get(at) ?? { key: raw, label: shown, films: [] }
    const film = statsFilm(row)
    if (byShown && group.films.some((f) => f.filmId === film.filmId)) continue
    group.films.push(film)
    groups.set(at, group)
  }
  return [...groups.values()]
}

const highestFirst = (a: StatsFilm, b: StatsFilm): number =>
  (b.rating ?? -1) - (a.rating ?? -1) ||
  (a.title ?? a.filmId).localeCompare(b.title ?? b.filmId, 'pt-BR')

const filmSummary = (films: readonly StatsFilm[], maxFilms: number) => {
  const ratings = films.flatMap((f) => (f.rating === null ? [] : [f.rating]))
  const sum = ratings.reduce((total, r) => total + r, 0)
  return {
    films: films.length,
    rated: ratings.length,
    mean: ratings.length === 0 ? null : sum / ratings.length,
    titles: films.toSorted(highestFirst).slice(0, maxFilms),
  }
}

const byLabel = (a: StatsItem, b: StatsItem): number =>
  a.label.localeCompare(b.label, 'pt-BR')

/** The ranking of rows of (filme_id, chave, rotulo, titulo, ano, nota),
 * one per film and item. */
const rankRows = (
  rows: ReadonlyArray<Row>,
  tuning: RankingTuning,
  label: Label = (raw) => raw,
  byShown = false,
): StatsRanking => {
  const items = grouped(rows, label, byShown).map(({ key, label, films }) => ({
    key,
    label,
    ...filmSummary(films, tuning.max_films),
  }))
  return {
    mostWatched: items
      .toSorted((a, b) => b.films - a.films || byLabel(a, b))
      .slice(0, tuning.top),
    highestRated: items
      .filter((i) => i.rated >= tuning.min_films_highest_rated)
      .toSorted(
        (a, b) =>
          (b.mean ?? 0) - (a.mean ?? 0) || b.films - a.films || byLabel(a, b),
      )
      .slice(0, tuning.top),
  }
}

/** Every film of the set as a row of (filme_id, titulo, ano, nota), for
 * items the engine finds outside SQL. */
export const filmRows = (
  db: Connection,
  set: FilmSet,
): Effect.Effect<ReadonlyArray<Row>, SqliteError> =>
  db.all(
    linked(
      set,
      'SELECT value AS filme_id, NULL AS chave, NULL AS rotulo FROM json_each(?2)',
    ),
    set.person,
    asJson(set.films),
  )

/** The ranking of the items `links` ties her films to. */
const ranking = (
  db: Connection,
  set: FilmSet,
  links: Links,
  tuning: RankingTuning,
  label?: Label,
  byShown = false,
): Effect.Effect<StatsRanking, SqliteError> =>
  Effect.map(
    db.all(linked(set, links), set.person, asJson(set.films)),
    (rows) => rankRows(rows, tuning, label, byShown),
  )

// Calendar (#614): her Assistidas of the set per month, ISO week and weekday, the days with 2 or more films, the
// longest streak of ISO weeks in a row with one, Reprises against first viewings, films released in the year
// against older ones, and every year she has an Assistida in (the tabs of her page). Já vistos without a day are in
// no calendar.

export interface StatsMonth {
  /** `YYYY-MM`. */
  readonly month: string
  readonly viewings: number
}

export interface StatsWeek {
  /** ISO week, `YYYY-Www`. */
  readonly week: string
  readonly viewings: number
}

export interface StatsDay {
  /** `YYYY-MM-DD`. */
  readonly date: string
  readonly viewings: number
}

export interface StatsStreak {
  readonly weeks: number
  /** Her first and last Assistida in it, `YYYY-MM-DD`. */
  readonly start: string
  readonly end: string
}

export interface StatsCalendar {
  /** Every month of the year, or all time from her first to her last;
   * none without Assistidas. */
  readonly months: ReadonlyArray<StatsMonth>
  /** Only the weeks with an Assistida. */
  readonly weeks: ReadonlyArray<StatsWeek>
  /** Monday to Sunday; none without Assistidas. */
  readonly weekdays: ReadonlyArray<number>
  /** Each day with an Assistida, the oldest first: the calendar heat. */
  readonly days: ReadonlyArray<StatsDay>
  /** Days with 2 or more films. */
  readonly busyDays: number
  /** The longest, the earliest on a tie; null without Assistidas. */
  readonly streak: StatsStreak | null
  readonly repeats: { readonly first: number; readonly repeats: number }
  /** Films of a year released in it or before it; null all time. */
  readonly released: {
    readonly inYear: number
    readonly earlier: number
  } | null
  /** Every year she has an Assistida in, the oldest first. */
  readonly years: ReadonlyArray<number>
  /** The films behind each bar (#1724): per year (`YYYY`), per month
   * (`YYYY-MM`, only those with an Assistida) and per weekday (Monday
   * first): every film of her Assistidas there, each once, the most
   * recently watched first. */
  readonly titles: StatsCalendarTitles
}

export interface StatsCalendarTitles {
  readonly years: Readonly<Record<string, ReadonlyArray<StatsFilm>>>
  readonly months: Readonly<Record<string, ReadonlyArray<StatsFilm>>>
  readonly weekdays: ReadonlyArray<ReadonlyArray<StatsFilm>>
}

const RELEASED = `
SELECT coalesce(sum(f.ano = ?2), 0) AS no_ano, coalesce(sum(f.ano < ?2), 0) AS antes
FROM json_each(?1) j JOIN filmes f ON f.id = j.value
`

const YEARS = `SELECT DISTINCT CAST(substr(data, 1, 4) AS INTEGER) AS ano
  FROM assistidas WHERE pessoa = ?1 AND NOT (?2 AND privada) AND ${NOT_SHOW}
  ORDER BY ano`

const tally = <K>(keys: ReadonlyArray<K>): Map<K, number> => {
  const counts = new Map<K, number>()
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1)
  return counts
}

/** Each month from `first` to `last`, both `YYYY-MM`. */
export const monthRange = (first: string, last: string): Array<string> => {
  const months: Array<string> = []
  let [year, month] = first.split('-').map(Number) as [number, number]
  for (let key = first; key <= last;) {
    months.push(key)
    ;[year, month] = month === 12 ? [year + 1, 1] : [year, month + 1]
    key = `${year}-${String(month).padStart(2, '0')}`
  }
  return months
}

const months = (set: FilmSet): ReadonlyArray<StatsMonth> => {
  const keys = set.viewings.map((v) => v.date.slice(0, 7))
  const [first, last] = [keys[0], keys.at(-1)]
  if (first === undefined || last === undefined) return []
  const range =
    set.year === null
      ? monthRange(first, last)
      : monthRange(`${set.year}-01`, `${set.year}-12`)
  const counts = tally(keys)
  return range.map((month) => ({ month, viewings: counts.get(month) ?? 0 }))
}

const weeks = (viewings: ReadonlyArray<Viewing>): ReadonlyArray<StatsWeek> =>
  [...tally(viewings.map((v) => isoWeek(v.date)))].map(([week, n]) => ({
    week,
    viewings: n,
  }))

const weekdays = (viewings: ReadonlyArray<Viewing>): ReadonlyArray<number> => {
  if (viewings.length === 0) return []
  const counts = tally(viewings.map((v) => weekdayOf(v.date)))
  return Array.from({ length: 7 }, (_, day) => counts.get(day) ?? 0)
}

interface Run extends StatsStreak {
  readonly monday: number
}

/** The run after `viewing`, which is in `run`'s week or starts another. */
const extend = (run: Run | null, { date }: Pick<Viewing, 'date'>): Run => {
  const monday = mondayOf(date)
  if (run !== null && run.monday === monday) return { ...run, end: date }
  if (run !== null && followsWeek(run.monday, monday))
    return { ...run, weeks: run.weeks + 1, end: date, monday }
  return { weeks: 1, start: date, end: date, monday }
}

/** The longest run of weeks in a row, of days in order. */
export const streakOf = (
  viewings: ReadonlyArray<Pick<Viewing, 'date'>>,
): StatsStreak | null => {
  let run: Run | null = null
  let best: Run | null = null
  for (const viewing of viewings) {
    run = extend(run, viewing)
    if (best === null || run.weeks > best.weeks || run.start === best.start)
      best = run
  }
  return best === null
    ? null
    : { weeks: best.weeks, start: best.start, end: best.end }
}

const released = (db: Connection, set: FilmSet) =>
  set.year === null
    ? Effect.succeed(null)
    : Effect.map(db.get(RELEASED, asJson(set.films), set.year), (row) => ({
        inYear: row === undefined ? 0 : num(row, 'no_ano'),
        earlier: row === undefined ? 0 : num(row, 'antes'),
      }))

/** Every year she has an Assistida in, the oldest first: the year tabs. */
const viewingYears = (
  db: Connection,
  set: FilmSet,
): Effect.Effect<ReadonlyArray<number>, SqliteError> =>
  Effect.map(
    db.all(YEARS, set.person, set.audience === 'public' ? 1 : 0),
    (rows) => rows.map((row) => num(row, 'ano')),
  )

/** Each key's films, once each, at her latest watch day there, the most
 * recent first (ties by title): every film behind the bar, none cut. */
const calendarGrouped = (
  viewings: ReadonlyArray<Viewing>,
  keyOf: (viewing: Viewing) => string,
  films: ReadonlyMap<string, StatsFilm>,
): Record<string, ReadonlyArray<StatsFilm>> => {
  const groups = new Map<string, Map<string, string>>()
  for (const viewing of viewings) {
    const key = keyOf(viewing)
    const latest = groups.get(key) ?? new Map<string, string>()
    const date = latest.get(viewing.film)
    if (date === undefined || viewing.date > date)
      latest.set(viewing.film, viewing.date)
    groups.set(key, latest)
  }
  return Object.fromEntries(
    [...groups].map(([key, latest]) => [
      key,
      [...latest]
        .flatMap(([id, date]) => {
          const film = films.get(id)
          return film === undefined ? [] : [{ film, date }]
        })
        .toSorted(
          (a, b) =>
            b.date.localeCompare(a.date) ||
            (a.film.title ?? '').localeCompare(b.film.title ?? '', 'pt-BR'),
        )
        .map(({ film }) => film),
    ]),
  )
}

const titles = (
  db: Connection,
  set: FilmSet,
): Effect.Effect<StatsCalendarTitles, SqliteError> => {
  const { viewings } = set
  if (viewings.length === 0)
    return Effect.succeed({ years: {}, months: {}, weekdays: [] })
  return Effect.map(filmRows(db, set), (rows) => {
    const films = new Map(
      rows.map((row) => {
        const film = statsFilm(row)
        return [film.filmId, film] as const
      }),
    )
    const days = calendarGrouped(
      viewings,
      (v) => String(weekdayOf(v.date)),
      films,
    )
    return {
      years: calendarGrouped(viewings, (v) => v.date.slice(0, 4), films),
      months: calendarGrouped(viewings, (v) => v.date.slice(0, 7), films),
      weekdays: Array.from({ length: 7 }, (_, day) => days[day] ?? []),
    }
  })
}

export const calendar = (
  db: Connection,
  set: FilmSet,
): Effect.Effect<StatsCalendar, SqliteError> =>
  Effect.gen(function* () {
    const { viewings } = set
    const repeats = viewings.filter((v) => v.repeat).length
    const days = [...tally(viewings.map((v) => v.date))]
    return {
      months: months(set),
      weeks: weeks(viewings),
      weekdays: weekdays(viewings),
      days: days.map(([date, n]) => ({ date, viewings: n })),
      busyDays: days.filter(([, n]) => n >= 2).length,
      streak: streakOf(viewings),
      repeats: { first: viewings.length - repeats, repeats },
      released: yield* released(db, set),
      years: yield* viewingYears(db, set),
      titles: yield* titles(db, set),
    }
  })

// Countries (#615): the País do filme of each of her films (#1155, one country per film), as a ranking.

const COUNTRIES = `
SELECT m.film_id AS filme_id, e.id AS chave, e.rotulo
FROM main_countries m JOIN entidades e ON e.id = m.country_id
WHERE m.film_id IN (SELECT value FROM json_each(?2))
`

const countries = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
): Effect.Effect<StatsRanking, SqliteError> =>
  ranking(db, set, COUNTRIES, tuning)

// Genres (#615): the IMDb genres of her films, in Portuguese, as a ranking. The key stays the IMDb genre.

const GENRES = `
SELECT DISTINCT filme_id, genero AS chave, genero AS rotulo FROM generos_imdb
WHERE filme_id IN (SELECT value FROM json_each(?2))
`

export const genres = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
): Effect.Effect<StatsRanking, SqliteError> =>
  ranking(db, set, GENRES, tuning, genreInPortuguese)

// Languages (#615): the original languages of her films (P364, as the language Restrição reads them), as a ranking.

const LANGUAGES = `
SELECT filme_id, idioma_id AS chave, min(rotulo) AS rotulo
FROM idiomas_originais
WHERE filme_id IN (SELECT value FROM json_each(?2))
GROUP BY filme_id, idioma_id
`

const languages = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
): Effect.Effect<StatsRanking, SqliteError> =>
  ranking(db, set, LANGUAGES, tuning)

// Crew (#615): the directors, cast, writers, cinematographers, producers, composers and studios of her films, each
// a ranking. The cast is read as the content path reads it: an actor outside the film's first 3 IMDb credits does
// not count, unless IMDb credits no one on the film.

export interface StatsCrew {
  readonly directors: StatsRanking
  readonly cast: StatsRanking
  readonly writers: StatsRanking
  readonly cinematographers: StatsRanking
  readonly producers: StatsRanking
  readonly composers: StatsRanking
  readonly studios: StatsRanking
}

const edges = (predicate: string, filter = '') => `
SELECT DISTINCT a.filme_id, e.id AS chave, e.rotulo
FROM arestas a JOIN entidades e ON e.id = a.entidade_id
WHERE a.predicado = '${predicate}'
  AND a.filme_id IN (SELECT value FROM json_each(?2))${filter}
`

/** Her directors alone, for the comparison of two Pessoas (#622). */
export const directors = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
): Effect.Effect<StatsRanking, SqliteError> =>
  ranking(db, set, edges('diretor'), tuning)

export const crew = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
): Effect.Effect<StatsCrew, SqliteError> => {
  const rank = (predicate: string, filter?: string) =>
    ranking(db, set, edges(predicate, filter), tuning)
  return Effect.all(
    {
      directors: directors(db, set, tuning),
      cast: rank('elenco', ` AND ${TOP_BILLED}`),
      writers: rank('roteiro'),
      cinematographers: rank('fotografia'),
      producers: rank('produtor'),
      composers: rank('musica'),
      studios: rank('estudio'),
    },
    { concurrency: 'unbounded' },
  )
}

// Themes (#618): the Tag Genome tags of her films and the Climas, each a ranking. A film counts for a tag only when
// it is one of its own, as the Clima reads it (#439): relevance of at least 0.6 and among the film's `[mood]
// genome_own_tags` tags most above the tag's mean. The tag shows by its pt-BR label (`config/tag_labels.toml`,
// #560); one without a label, or hidden, is left out, and tags of the same label are one theme, each film once
// (#1239). A Clima has the films "só de um Clima" keeps (#444); one of popularity has none to count.

interface StatsThemes {
  /** Her films' own genome tags; the key is the tag, in English. */
  readonly tags: StatsRanking
  /** The Climas; the key is the Clima's name. */
  readonly moods: StatsRanking
}

export const ownTags = (positions: number) => `
SELECT DISTINCT g.filme_id, g.tag AS chave, g.tag AS rotulo
FROM genoma g JOIN posicoes_das_tags p
  ON p.fonte = 'genoma' AND p.filme_id = g.filme_id AND p.tag = g.tag
WHERE g.relevancia >= ${GENOME_MIN_RELEVANCE} AND p.posicao <= ${positions}
  AND g.filme_id IN (SELECT value FROM json_each(?2))
`

/** How the entries of a ranking are called; a theme without a label is
 * left out. */
export const rankingLabels = (id: string) =>
  id === 'themes'
    ? Effect.map(
        tagLabels,
        ({ labels }) =>
          (tag: string) =>
            labels.get(tag),
      )
    : Effect.succeed(id === 'genres' ? genreInPortuguese : (raw: string) => raw)

const tags = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
  weights: Weights,
): Effect.Effect<StatsRanking, EngineError | SqliteError, Environment> =>
  Effect.gen(function* () {
    const { labels } = yield* tagLabels
    return yield* ranking(
      db,
      set,
      ownTags(weights.mood.genome_own_tags),
      tuning,
      (tag) => labels.get(tag),
      // Two tags of one label ("kids", "children": crianças) are one theme.
      true,
    )
  })

/** Each of `films` with each Clima that has it. */
export const moodLinks = (
  db: Connection,
  films: ReadonlyArray<string>,
  weights: Weights,
) =>
  Effect.gen(function* () {
    const vocabulary = (yield* readMoods).filter((m) => m.popularity === null)
    const found = yield* Effect.forEach(
      vocabulary,
      (mood) =>
        Effect.map(moodFilms(db, [mood], weights, asJson(films), 'few'), (of) =>
          films
            .filter((film) => of.has(film))
            .map((film) => ({
              filme_id: film,
              chave: mood.name,
              rotulo: mood.name,
            })),
        ),
      { concurrency: 'unbounded' },
    )
    return found.flat()
  })

const moods = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
  weights: Weights,
): Effect.Effect<StatsRanking, EngineError | SqliteError, Environment> =>
  Effect.gen(function* () {
    const films = new Map(
      (yield* filmRows(db, set)).map((row) => [text(row, 'filme_id'), row]),
    )
    const links = yield* moodLinks(db, [...films.keys()], weights)
    return rankRows(
      links.map((link) => ({ ...films.get(link.filme_id), ...link })),
      tuning,
    )
  })

const themes = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
): Effect.Effect<StatsThemes, EngineError | SqliteError, Environment> =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    return yield* Effect.all(
      {
        tags: tags(db, set, tuning, weights),
        moods: moods(db, set, tuning, weights),
      },
      { concurrency: 'unbounded' },
    )
  })

// Totals (#610): how many films, how many times, how long, by how many directors and from how many countries. A later
// viewing adds its runtime again; a film without `duracao_min` counts as a film, not in the time, and apart.

export interface StatsTotals {
  readonly films: number
  /** The Vezes: each film once and each later viewing of it again (#2959). */
  readonly viewings: number
  /** Her time watching, in minutes, over the Vezes. */
  readonly minutes: number
  /** Films of the set without a runtime, outside `minutes`. */
  readonly withoutDuration: number
  readonly directors: number
  readonly countries: number
}

const RUNTIME = `
SELECT coalesce(sum(f.duracao_min), 0) AS minutos,
       count(*) - count(f.duracao_min) AS sem_duracao
FROM json_each(?1) j LEFT JOIN filmes f ON f.id = j.value
`

const ENTITIES = `
SELECT count(DISTINCT entidade_id) AS n FROM arestas
WHERE predicado = ?2 AND filme_id IN (SELECT value FROM json_each(?1))
`

/** One country per film: the País do filme (#1155). */
const ViewingsCOUNTRIES = `
SELECT count(DISTINCT country_id) AS n FROM main_countries
WHERE film_id IN (SELECT value FROM json_each(?1))
`

const totals = (
  db: Connection,
  set: FilmSet,
): Effect.Effect<StatsTotals, SqliteError> =>
  Effect.gen(function* () {
    const films = asJson(set.films)
    const runtime = yield* db.get(RUNTIME, films)
    const repeats = yield* db.get(RUNTIME, asJson(set.repeats))
    const count = (predicate: string) =>
      Effect.map(db.get(ENTITIES, films, predicate), (row) =>
        row === undefined ? 0 : num(row, 'n'),
      )
    return {
      films: set.films.length,
      viewings: set.films.length + set.repeats.length,
      minutes:
        (runtime === undefined ? 0 : num(runtime, 'minutos')) +
        (repeats === undefined ? 0 : num(repeats, 'minutos')),
      withoutDuration: runtime === undefined ? 0 : num(runtime, 'sem_duracao'),
      directors: yield* count('diretor'),
      countries: yield* Effect.map(db.get(ViewingsCOUNTRIES, films), (row) =>
        row === undefined ? 0 : num(row, 'n'),
      ),
    }
  })

// Decades (#610): her films of the set per decade of release, the oldest first, with the mean of her Escala's Notas
// on them. A film without a year is in no decade.

export interface StatsDecade {
  /** Its first year: 1990 for the 1990s. */
  readonly decade: number
  readonly films: number
  /** How many of them she rated. */
  readonly rated: number
  /** The mean of those Notas on 1 to 10; null when she rated none. */
  readonly mean: number | null
  readonly titles: ReadonlyArray<StatsFilm>
}

export const decades = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
): Effect.Effect<ReadonlyArray<StatsDecade>, SqliteError> =>
  Effect.map(filmRows(db, set), (rows) => {
    const groups = new Map<number, StatsFilm[]>()
    for (const row of rows) {
      const film = statsFilm(row)
      if (film.year === null) continue
      const decade = Math.floor(film.year / 10) * 10
      const films = groups.get(decade) ?? []
      films.push(film)
      groups.set(decade, films)
    }
    return [...groups]
      .toSorted(([a], [b]) => a - b)
      .map(([decade, films]) => ({
        decade,
        ...filmSummary(films, tuning.max_films),
      }))
  })

// Most watched films (#615): her films of the set she watched more than once, by viewings: each film once and each
// later viewing of the set again, as `totals` counts the Vezes. The most viewings first, then the title.

export interface WatchedFilm extends StatsFilm {
  readonly viewings: number
}

const MOST_WATCHED = (set: FilmSet) => `
SELECT j.value AS filme_id, ${titlesSql('f')}, f.ano,
       ${scaleRatingOf(set, 'j.value')} AS nota, 1 + count(*) AS vezes
FROM json_each(?3) j
LEFT JOIN filmes f ON f.id = j.value
WHERE j.value IN (SELECT value FROM json_each(?2))
GROUP BY j.value
ORDER BY vezes DESC, coalesce(${displayTitleSql('f')}, j.value)
LIMIT ?4
`

const mostWatchedFilms = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
): Effect.Effect<ReadonlyArray<WatchedFilm>, SqliteError> =>
  Effect.map(
    db.all(
      MOST_WATCHED(set),
      set.person,
      asJson(set.films),
      asJson(set.repeats),
      tuning.top,
    ),
    (rows) =>
      rows.map((row) => ({ ...statsFilm(row), viewings: num(row, 'vezes') })),
  )

// Her Notas against the crowd (#616): each Nota of her Escala on 1 to 10 minus the film's IMDb rating, the
// community average of Letterboxd's "rated higher / lower". A film without an IMDb rating is out.

export interface CrowdFilm extends SecondTitle {
  readonly film: string
  readonly title: string
  readonly year: number | null
  /** Her Nota on 1 to 10. */
  readonly rating: number
  readonly imdb: number
  /** `rating − imdb`, to one place. */
  readonly difference: number
}

export interface StatsCrowd {
  /** Her rated films that have an IMDb rating. */
  readonly count: number
  /** The mean difference; null without such films. */
  readonly mean: number | null
  /** The share of them she rated above IMDb (0 to 1); null without any. */
  readonly shareAbove: number | null
  /** Up to `[stats] top`, the largest difference first. */
  readonly mostAbove: ReadonlyArray<CrowdFilm>
  /** Up to `[stats] top`, the most negative difference first. */
  readonly mostBelow: ReadonlyArray<CrowdFilm>
}

const CROWD = (set: FilmSet) => `
SELECT f.id, ${titlesSql('f')}, f.ano, f.nota_imdb, r.nota
FROM (${scaleRatings(set)}) r JOIN filmes f ON f.id = r.filme_id
WHERE f.nota_imdb IS NOT NULL
`

const crowdFilm = (row: Row): CrowdFilm => {
  const rating = num(row, 'nota') * 2
  const imdb = num(row, 'nota_imdb')
  return {
    film: text(row, 'id'),
    title: text(row, 'titulo'),
    ...secondOf(row),
    year: numOrNull(row, 'ano'),
    rating,
    imdb,
    difference: pyRound(rating - imdb, 1),
  }
}

/** The larger `sign × difference` first, then by title. */
const ranked = (films: ReadonlyArray<CrowdFilm>, sign: 1 | -1, top: number) =>
  films
    .filter((f) => sign * f.difference > 0)
    .toSorted(
      (a, b) =>
        sign * (b.difference - a.difference) ||
        a.title.localeCompare(b.title, 'pt-BR'),
    )
    .slice(0, top)

const summary = (films: ReadonlyArray<CrowdFilm>, top: number): StatsCrowd => {
  const count = films.length
  const sum = films.reduce((total, f) => total + (f.rating - f.imdb), 0)
  const above = films.filter((f) => f.difference > 0).length
  return {
    count,
    mean: count === 0 ? null : sum / count,
    shareAbove: count === 0 ? null : above / count,
    mostAbove: ranked(films, 1, top),
    mostBelow: ranked(films, -1, top),
  }
}

const crowd = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
): Effect.Effect<StatsCrowd, SqliteError> =>
  Effect.map(db.all(CROWD(set), set.person, asJson(set.films)), (rows) =>
    summary(rows.map(crowdFilm), tuning.top),
  )

// Progress (#617): Letterboxd's "n of N" for her set. The official lists (curated lists, the top awards' winners,
// the highest IMDb ratings of the Catalog), the Séries de filmes she started and her watchlist.

const progress = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
  config: ProgressConfig,
  filmLists: ReadonlyArray<ListInView>,
) =>
  Effect.all(
    {
      lists: listsProgress(
        db,
        set,
        curatedListFilms(db, config),
        tuning.max_films,
      ),
      awards: listsProgress(
        db,
        set,
        awardWinners(db, config),
        tuning.max_films,
      ),
      topRated: topRatedProgress(db, set, tuning),
      series: seriesProgress(db, set, tuning.max_films),
      watchlist: watchlistProgress(db, set, tuning.max_films),
      filmLists: filmListsProgress(db, set, filmLists, tuning.max_films),
    },
    { concurrency: 'unbounded' },
  )

// Séries de TV [show] (#629, map #586): her shows in the period, apart from the films, which the other sections
// count alone. A period reads her episode history (#513): all time every Episódio visto, a year only those with a
// watch day in it (an episode marked "sem data" is in no year, as a Já visto without a day is in no calendar). An
// episode's time is its own runtime, else the show's, else it counts apart. All time, her shows are the Séries
// vistas of her Histórico (#2959; a Nota of the show alone counts); in a year, the shows of her episodes there. She started a show in
// the year of her first dated episode of it, and finished it on the day she watched its last numbered episode
// (specials out).

export interface StatsShow extends SecondTitle {
  readonly showId: string
  readonly title: string | null
  /** Its first and last years; `endYear` null while it runs. */
  readonly year: number | null
  readonly endYear: number | null
  /** Her episodes of it in the period. */
  readonly episodes: number
  readonly minutes: number
  /** Her Nota of the show on 1 to 10; null when she gave none. */
  readonly rating: number | null
}

export interface FinishedShowStat extends SecondTitle {
  readonly showId: string
  readonly title: string | null
  /** The day she watched its last episode, `YYYY-MM-DD`; null on a Perfil
   * that does not show the Diário. */
  readonly date: string | null
}

export interface StatsShows {
  /** Her shows: all time her Séries vistas (#2959), a year those with an
   * episode in it. */
  readonly shows: number
  /** Her Episódios vistos in the period. */
  readonly episodes: number
  /** The time of those episodes. */
  readonly minutes: number
  /** Episodes without a runtime of their own or of the show. */
  readonly withoutDuration: number
  /** Shows whose first dated episode is in the period. */
  readonly started: number
  /** Shows whose last numbered episode she watched in the period, the
   * latest first. */
  readonly finished: ReadonlyArray<FinishedShowStat>
  /** A year's 12 months; none all time. */
  readonly months: ReadonlyArray<{
    readonly month: string
    readonly episodes: number
  }>
  /** Every year with a dated episode, the oldest first, with its count:
   * all time's columns, and the year tabs. */
  readonly years: ReadonlyArray<{
    readonly year: number
    readonly episodes: number
  }>
  /** The `[stats] top` shows with the most episodes, ties by title. */
  readonly mostWatched: ReadonlyArray<StatsShow>
  readonly creators: StatsRanking
  readonly genres: StatsRanking
}

/** Her episodes, with the period's day and runtime. */
const EPISODES = `
SELECT v.serie_id, v.episodio_id, v.data, v.sem_data,
       coalesce(e.duracao_min, f.duracao_min) AS duracao
FROM episodios_vistos v
LEFT JOIN episodios e ON e.id = v.episodio_id
LEFT JOIN filmes f ON f.id = v.serie_id
WHERE v.pessoa = ?1
ORDER BY v.data, v.episodio_id
`

/** Her Séries vistas (#2959): a watch in the Histórico or an Episódio visto; `?2` is 1 for the public set. */
const SEEN_SHOWS = `SELECT filme_id FROM watch_facts WHERE pessoa = ?1
  AND NOT (?2 AND privada) AND ${IS_SHOW}
  UNION SELECT serie_id FROM episodios_vistos WHERE pessoa = ?1`

const showsOf = (set: FilmSet) => `
SELECT f.id, ${titlesSql('f')}, f.ano, f.ano_fim,
       ${scaleRatingOf(set, 'f.id')} AS nota
FROM json_each(?2) j JOIN filmes f ON f.id = j.value
`

const CREATORS = `
SELECT DISTINCT a.filme_id, e.id AS chave, e.rotulo
FROM arestas a JOIN entidades e ON e.id = a.entidade_id
WHERE a.predicado = 'criador'
  AND a.filme_id IN (SELECT value FROM json_each(?2))
`

/** What ties the titles in the JSON list `?2` to each ranking's items: rows
 * of (filme_id, chave, rotulo). */
export const RANKING_LINKS = {
  directors: edges('diretor'),
  creators: CREATORS,
  cast: edges('elenco', ` AND ${TOP_BILLED}`),
  writers: edges('roteiro'),
  cinematographers: edges('fotografia'),
  producers: edges('produtor'),
  composers: edges('musica'),
  studios: edges('estudio'),
  genres: GENRES,
  countries: COUNTRIES,
  languages: LANGUAGES,
} as const satisfies Record<string, Links>

interface Episode {
  readonly show: string
  readonly episode: string
  readonly date: string
  readonly undated: boolean
  readonly minutes: number | null
}

const MONTHS = Array.from({ length: 12 }, (_, i) =>
  String(i + 1).padStart(2, '0'),
)

const inPeriod = (set: FilmSet) => (e: Episode) =>
  set.year === null || (!e.undated && e.date.startsWith(`${set.year}-`))

const count = <K>(keys: ReadonlyArray<K>): Map<K, number> => {
  const counts = new Map<K, number>()
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1)
  return counts
}

/** The day she watched each show's last numbered episode, when she did. */
export const finishedOn = (
  db: Connection,
  person: string,
  shows: ReadonlyArray<string>,
  mine: ReadonlyArray<Episode>,
) =>
  Effect.flatMap(
    Effect.forEach(shows, (show) =>
      Effect.map(shownEpisodes(db, show, [person]), (episodes) => {
        const last = episodes.at(-1)
        const seen = mine.find(
          (e) => e.show === show && e.episode === last?.episode,
        )
        return seen === undefined ? [] : [{ show, seen }]
      }),
    ),
    (found) => {
      const candidates = found.flat()
      return Effect.map(
        stillAiring(candidates.map(({ show }) => show)),
        (active) => candidates.filter(({ show }) => !active.has(show)),
      )
    },
  )

/** Her episodes and shows of the period, kept to the set's Lista. */
export const herShows = (db: Connection, set: FilmSet) =>
  Effect.gen(function* () {
    const within = set.within === null ? null : new Set(set.within)
    const kept = (show: string) => within === null || within.has(show)
    const { shownEpisode } = db.releases()
    const marks = (yield* db.all(EPISODES, set.person))
      .map((row) => ({
        show: text(row, 'serie_id'),
        episode: shownEpisode(text(row, 'episodio_id')),
        date: text(row, 'data'),
        undated: num(row, 'sem_data') === 1,
        minutes: numOrNull(row, 'duracao'),
      }))
      .filter((e) => kept(e.show))
    // An episode she watched under both ids of its show counts once, on the last day.
    const last = new Map(marks.map((e, n) => [e.episode, n]))
    const all: ReadonlyArray<Episode> = marks.filter(
      (e, n) => last.get(e.episode) === n,
    )
    const episodes = all.filter(inPeriod(set))
    const ids =
      set.year === null
        ? (yield* db.all(
            SEEN_SHOWS,
            set.person,
            set.audience === 'public' ? 1 : 0,
          ))
            .map((row) => text(row, 'filme_id'))
            .filter(kept)
        : [...new Set(episodes.map((e) => e.show))]
    return { all, episodes, ids }
  })

/** The years of her dated episodes, the oldest first, with their count. */
const yearsOf = (all: ReadonlyArray<Episode>) =>
  [
    ...count(
      all.filter((e) => !e.undated).map((e) => Number(e.date.slice(0, 4))),
    ),
  ]
    .toSorted(([a], [b]) => a - b)
    .map(([year, n]) => ({ year, episodes: n }))

/** Whether she has an episode in the period (a Nota of a show alone
 * brings no Séries tab, #1106), and the years of her episodes:
 * what the page's tabs read when it counts only the films (#1085), without
 * the rest of the section. */
export const showsPresence = (
  db: Connection,
  set: FilmSet,
): Effect.Effect<
  { readonly any: boolean; readonly years: ReadonlyArray<number> },
  SqliteError
> =>
  Effect.map(herShows(db, set), ({ all, episodes }) => ({
    any: episodes.length > 0,
    years: yearsOf(all).map((y) => y.year),
  }))

/** The section of a set that counts no show: the page asked for the films
 * only (#1085). */
export const noShows = (set: FilmSet): StatsShows => ({
  shows: 0,
  episodes: 0,
  minutes: 0,
  withoutDuration: 0,
  started: 0,
  finished: [],
  months:
    set.year === null
      ? []
      : MONTHS.map((m) => ({ month: `${set.year}-${m}`, episodes: 0 })),
  years: [],
  mostWatched: [],
  creators: { mostWatched: [], highestRated: [] },
  genres: { mostWatched: [], highestRated: [] },
})

export const shows = (db: Connection, set: FilmSet, tuning: RankingTuning) =>
  Effect.gen(function* () {
    const { all, episodes, ids } = yield* herShows(db, set)
    const showSet = { ...set, films: ids.toSorted(), repeats: [] }
    const perShow = count(episodes.map((e) => e.show))
    const minutesOf = (list: ReadonlyArray<Episode>) =>
      list.reduce((sum, e) => sum + (e.minutes ?? 0), 0)

    const dated = all.filter((e) => !e.undated)
    const firstDay = new Map<string, string>()
    for (const e of dated)
      if (!firstDay.has(e.show)) firstDay.set(e.show, e.date)
    const started = [...firstDay.values()].filter(
      (date) => set.year === null || date.startsWith(`${set.year}-`),
    ).length

    const finished = (yield* finishedOn(
      db,
      set.person,
      [...new Set(all.map((e) => e.show))],
      all,
    ))
      .filter(({ seen }) => inPeriod(set)(seen))
      .toSorted(
        (a, b) =>
          b.seen.date.localeCompare(a.seen.date) ||
          a.show.localeCompare(b.show),
      )

    const rows = yield* db.all(
      showsOf(set),
      set.person,
      JSON.stringify(showSet.films),
    )
    const info = new Map(rows.map((row) => [text(row, 'id'), row] as const))
    const titleOf = (show: string) => {
      const row = info.get(show)
      return row === undefined
        ? { title: null }
        : { title: text(row, 'titulo'), ...secondOf(row) }
    }
    const mostWatched = [...perShow]
      .map(([showId, n]): StatsShow => {
        const row = info.get(showId)
        const rating = row === undefined ? null : numOrNull(row, 'nota')
        return {
          showId,
          ...titleOf(showId),
          year: row === undefined ? null : numOrNull(row, 'ano'),
          endYear: row === undefined ? null : numOrNull(row, 'ano_fim'),
          episodes: n,
          minutes: minutesOf(episodes.filter((e) => e.show === showId)),
          rating: rating === null ? null : rating * 2,
        }
      })
      .toSorted(
        (a, b) =>
          b.episodes - a.episodes ||
          (a.title ?? a.showId).localeCompare(b.title ?? b.showId, 'pt-BR'),
      )
      .slice(0, tuning.top)

    const byMonth = count(episodes.map((e) => e.date.slice(5, 7)))
    return {
      shows: ids.length,
      episodes: episodes.length,
      minutes: minutesOf(episodes),
      withoutDuration: episodes.filter((e) => e.minutes === null).length,
      started,
      finished: finished.map(({ show, seen }) => ({
        showId: show,
        ...titleOf(show),
        date: seen.date,
      })),
      months:
        set.year === null
          ? []
          : MONTHS.map((m) => ({
              month: `${set.year}-${m}`,
              episodes: byMonth.get(m) ?? 0,
            })),
      years: yearsOf(all),
      mostWatched,
      creators: yield* ranking(db, showSet, CREATORS, tuning),
      genres: yield* genres(db, showSet, tuning),
    }
  })

// The sections of the Estatísticas (#610): each is a function of (her film set). Related sections share a module
// and are registered below.

/** Every section of the films over the set, each a part of the call's
 * timing (#1085). */
export const filmSections = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
  config: ProgressConfig,
  filmLists: ReadonlyArray<ListInView>,
) => ({
  totals: timedPart('totals', totals(db, set)),
  ratings: timedPart('ratings', ratings(db, set)),
  decades: timedPart('decades', decades(db, set, tuning)),
  calendar: timedPart('calendar', calendar(db, set)),
  genres: timedPart('genres', genres(db, set, tuning)),
  countries: timedPart('countries', countries(db, set, tuning)),
  languages: timedPart('languages', languages(db, set, tuning)),
  crew: timedPart('crew', crew(db, set, tuning)),
  mostWatchedFilms: timedPart(
    'mostWatchedFilms',
    mostWatchedFilms(db, set, tuning),
  ),
  crowd: timedPart('crowd', crowd(db, set, tuning)),
  progress: timedPart('progress', progress(db, set, tuning, config, filmLists)),
  themes: timedPart('themes', themes(db, set, tuning)),
})

/** The section of her Séries de TV over the set, timed as a part. */
export const showSection = (
  db: Connection,
  set: FilmSet,
  tuning: RankingTuning,
) => timedPart('shows', shows(db, set, tuning))

// ISO weeks of the Estatísticas' calendar (#614): a week runs Monday to Sunday and belongs to the year of its
// Thursday, as Letterboxd counts its streaks.

const DAY = 86_400_000

const utc = (date: string): number => Date.parse(`${date}T00:00:00Z`)

/** 0 for Monday to 6 for Sunday. */
export const weekdayOf = (date: string): number =>
  (new Date(utc(date)).getUTCDay() + 6) % 7

/** The Monday of the day's week, in ms since the epoch. */
const mondayOf = (date: string): number => utc(date) - weekdayOf(date) * DAY

/** Whether `next` is the week right after `previous`, both Mondays. */
const followsWeek = (previous: number, next: number): boolean =>
  next - previous === 7 * DAY

/** `2024-W01` for 2024-01-01. */
const isoWeek = (date: string): string => {
  const thursday = new Date(mondayOf(date) + 3 * DAY)
  const year = thursday.getUTCFullYear()
  const jan4 = `${year}-01-04`
  const week = (mondayOf(date) - mondayOf(jan4)) / (7 * DAY) + 1
  return `${year}-W${String(week).padStart(2, '0')}`
}
