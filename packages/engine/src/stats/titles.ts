import { secondOf } from '../catalog/title.ts'
import type { SecondTitle } from '../catalog/title.ts'
import type { StatsKind } from './kind.ts'
import { Effect } from 'effect'
import {
  batchReads,
  Sqlite,
  type Connection,
  type Row,
} from '../sqlite/Sqlite.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import { titleKindOf } from '../catalog/title-kind.ts'
import type { TitleKindMark } from '../catalog/title-kind.ts'
import { resolvePerson } from '../people/people.ts'
import { cachedWithAiring } from '../catalog/episode-calendar.ts'
import { Run } from '../runtime/Run.ts'
import { engineError, Environment } from '../runtime/EngineError.ts'
import { showsHistory } from '../social/history.ts'
import { publicProfile } from '../social/profile.ts'
import type { Viewer } from '../social/visibility.ts'
import {
  asJson,
  listsInView,
  NOT_SHOW,
  statsSet,
  titleRowsSql,
  type FilmSet,
  type StatsAudience,
  type StatsPeriod,
} from './film-set.ts'
import {
  finishedOn,
  herShows,
  outOfTen,
  scaleRatingOf,
  streakOf,
  weekdayOf,
  type StatsStreak,
} from './sections/index.ts'
import {
  isProgress,
  isRanking,
  ordered,
  progressKinds,
  progressOf,
  rankingOf,
  rankingsPresent,
  type Listed,
  type StatsEntry,
  type StatsListId,
  type StatsListOrder,
  type StatsProgressId,
  type StatsRankingId,
} from './lists.ts'
import { trendOf, type StatsTrendMonth } from './trend.ts'
import { withMarkdown } from '../data/DataStore.ts'
import { pyRound } from '../compat/text.ts'
import { highlightsOf, type YearHighlights } from './highlights.ts'

// What the Estatísticas count, and the titles behind each number (#3193, spec #3166, D26). Films and Séries de TV
// count together here: everything she saw in the period falls in groups (a month, a day, a Nota, "Reprises"), a bar
// says how many titles its group has, and the page asks for that same group's titles. A number and its list come from
// one group, so they cannot differ.

/** A number of the page that is no bar. */
export type StatsNumberKey =
  | 'films'
  | 'shows'
  | 'episodes'
  | 'directors'
  | 'creators'
  | 'countries'
  | 'started'
  | 'finished'
  | 'streak'
  | 'busy'
  | 'first'
  | 'repeats'
  | 'released'
  | 'earlier'
  | 'above'
  | 'below'
  | 'mostFilms'
  | 'mostShows'

export interface StatsNumber {
  readonly key: StatsNumberKey
  readonly value: number
  /** How many titles are behind it: 96 directors, of 187 titles. */
  readonly titles: number
}

/** A bar of a chart: `month:11`, `year:2025`, `weekday:1` (Monday),
 * `day:2025-11-03` or `rating:9`, which is what `statsTitles` takes. */
export interface StatsBar {
  readonly key: string
  /** Different titles, a Reprise and a second episode counting once. */
  readonly titles: number
  /** The times she saw a film. */
  readonly viewings: number
  readonly episodes: number
}

export interface StatsValues {
  /** Her time watching, films and episodes, each time again. */
  readonly minutes: number
  /** Films and episodes outside `minutes`, without a known runtime. */
  readonly withoutDuration: number
  readonly titles: number
  /** The times she saw a film, with and without a day. */
  readonly viewings: number
  /** Titles seen without a day only, in no bar of the calendar. */
  readonly undated: number
  /** Episodes without a day of the other Séries, in no bar either. */
  readonly undatedEpisodes: number
  /** Only the ones above 0. */
  readonly numbers: ReadonlyArray<StatsNumber>
  /** January to December, of the year or of every year together; none
   * without a day. */
  readonly months: ReadonlyArray<StatsBar>
  /** Every year from her first to her last; none in a year. */
  readonly years: ReadonlyArray<StatsBar>
  readonly weekdays: ReadonlyArray<StatsBar>
  /** A year's days with something; none all time. */
  readonly days: ReadonlyArray<StatsBar>
  /** Every month of the period, its films and its Séries apart; none
   * without a day. */
  readonly trend: ReadonlyArray<StatsTrendMonth>
  readonly streak: StatsStreak | null
  readonly ratings: {
    readonly count: number
    /** 1 to 10; null without Notas. */
    readonly mean: number | null
    /** One per Nota from 1 to 10; none without Notas. */
    readonly bars: ReadonlyArray<StatsBar>
  }
  /** `decade:1990`, every one from the oldest to the newest. */
  readonly decades: ReadonlyArray<StatsDecadeBar>
  /** The Notas an entry or a decade needs under the highest mean
   * (`[stats] min_films_highest_rated`). */
  readonly fewestRated: number
  readonly crowd: StatsAgainst
  /** The rankings with something in them. */
  readonly lists: ReadonlyArray<StatsRankingId>
  /** Every year with something seen, whatever the kind and the period, the
   * oldest first: what the page offers. */
  readonly periods: ReadonlyArray<number>
}

export interface StatsDecadeBar extends StatsBar {
  readonly rated: number
  /** The mean of her Notas, 1 to 10; null without any. */
  readonly mean: number | null
}

/** Her Notas against IMDb's, over the titles that have both. */
export interface StatsAgainst {
  readonly count: number
  /** Her Nota minus IMDb's, 1 to 10, in the mean; null without any. */
  readonly mean: number | null
  /** The share she rated above, 0 to 1; null without any. */
  readonly shareAbove: number | null
  /** By the difference in whole points, `crowd:-4` (4 or more below) to
   * `crowd:4`; none without any. */
  readonly bars: ReadonlyArray<StatsBar>
}

/** A title behind a value. */
export interface StatsTitle extends TitleKindMark, SecondTitle {
  readonly id: string
  /** Null for one the Catálogo no longer has. */
  readonly title: string | null
  readonly year: number | null
  /** Her Nota, 1 to 10. */
  readonly rating: number | null
  /** The day of the value she last saw it on; null without one. */
  readonly day: string | null
  /** IMDb's rating, 1 to 10. */
  readonly imdb: number | null
  /** How many times she saw the film in the period, or how many episodes
   * of the Série. */
  readonly times: number
}

export interface StatsTitles {
  readonly of: string
  readonly total: number
  readonly titles: ReadonlyArray<StatsTitle>
}

/** Something she saw once: a film, or an episode of a Série. */
interface Watch {
  readonly title: string
  readonly day: string | null
  readonly minutes: number | null
  readonly episode: boolean
  readonly repeat: boolean
}

/** A Série with neither (a Nota alone) is a title without a watch. */
interface Seen {
  readonly titles: ReadonlyArray<string>
  readonly watches: ReadonlyArray<Watch>
}

type TitleRow = Omit<StatsTitle, 'day' | 'times'>

/** What a value holds: each title at her latest day there. */
interface Group {
  readonly days: Record<string, string | null>
  viewings: number
  episodes: number
}

type Groups = Record<string, Group>

interface Counted {
  readonly titles: Readonly<Record<string, TitleRow>>
  readonly groups: Readonly<Groups>
  readonly times: Readonly<Record<string, number>>
  readonly values: StatsValues
  readonly highlights: YearHighlights
}

const LINKED = `
SELECT DISTINCT filme_id, predicado AS ligacao, entidade_id AS chave
FROM arestas WHERE predicado IN ('diretor', 'criador')
  AND filme_id IN (SELECT value FROM json_each(?1))
UNION ALL
SELECT film_id, 'pais', country_id FROM main_countries
WHERE film_id IN (SELECT value FROM json_each(?1))
`

const LINKS = {
  diretor: 'directors',
  criador: 'creators',
  pais: 'countries',
} as const satisfies Record<string, StatsNumberKey>

const add = (
  groups: Groups,
  key: string,
  title: string,
  day: string | null = null,
) => {
  const group = (groups[key] ??= { days: {}, viewings: 0, episodes: 0 })
  const last = group.days[title] ?? null
  group.days[title] = last === null || (day !== null && day > last) ? day : last
  return group
}

const size = (groups: Readonly<Groups>, key: string) =>
  Object.keys(groups[key]?.days ?? {}).length

/** The bars a day falls in. */
const barsOfDay = (day: string, year: number | null) => [
  `month:${day.slice(5, 7)}`,
  `weekday:${weekdayOf(day) + 1}`,
  year === null ? `year:${day.slice(0, 4)}` : `day:${day}`,
]

const tally = (group: Group, watch: Watch) => {
  if (watch.episode) group.episodes += 1
  else group.viewings += 1
}

/** The first time she saw a film, or a Reprise; only with a day. */
const timeOf = ({ episode, day, repeat }: Watch) => {
  if (episode) return ['episodes']
  if (day === null) return []
  return [repeat ? 'repeats' : 'first']
}

/** Each watch in the groups of its day and of what it is. */
const groupWatches = (
  groups: Groups,
  watches: ReadonlyArray<Watch>,
  year: number | null,
) => {
  for (const watch of watches) {
    const { title, day } = watch
    const bars = day === null ? [] : barsOfDay(day, year)
    for (const key of ['total', ...bars, ...timeOf(watch)])
      tally(add(groups, key, title, day), watch)
  }
}

/** Her days with two titles or more, and how many they were. */
const groupBusy = (groups: Groups, watches: ReadonlyArray<Watch>) => {
  const days: Record<string, Set<string>> = {}
  for (const { title, day } of watches)
    if (day !== null) (days[day] ??= new Set()).add(title)
  const busy = Object.entries(days).filter(([, titles]) => titles.size > 1)
  for (const [day, titles] of busy)
    for (const title of titles) add(groups, 'busy', title, day)
  return busy.length
}

/** Her longest run of weeks, with what she saw in it. */
const groupStreak = (groups: Groups, watches: ReadonlyArray<Watch>) => {
  const dated = watches.flatMap(({ title, day }) =>
    day === null ? [] : [{ title, date: day }],
  )
  const streak = streakOf(
    dated.toSorted((a, b) => a.date.localeCompare(b.date)),
  )
  if (streak !== null)
    for (const { title, date } of dated)
      if (date >= streak.start && date <= streak.end)
        add(groups, 'streak', title, date)
  return streak
}

/** Whether a title came out in the year she saw it or before. */
const releaseOf = (released: number | null, year: number | null) => {
  if (year === null || released === null || released > year) return []
  return [released === year ? 'released' : 'earlier']
}

/** Each title in the groups of its kind, its Nota and its release. */
const groupTitles = (
  groups: Groups,
  titles: ReadonlyArray<TitleRow>,
  year: number | null,
) => {
  for (const { id, kind, rating, year: released } of titles) {
    const day = groups['total']?.days[id] ?? null
    const keys = [
      'total',
      kind === 'show' ? 'shows' : 'films',
      ...(rating === null ? [] : ['top', `rating:${rating}`]),
      ...releaseOf(released, year),
    ]
    for (const key of keys) add(groups, key, id, day)
  }
}

/** The furthest a bar of the difference goes: past it, they join it. */
const FURTHEST = 4

/** Her Nota minus IMDb's; null where one is missing. */
const differenceOf = ({ rating, imdb }: Pick<StatsTitle, 'rating' | 'imdb'>) =>
  rating === null || imdb === null ? null : pyRound(rating - imdb, 1)

/** Her Notas against IMDb's: each title by how far apart they are. */
const groupCrowd = (
  groups: Groups,
  titles: ReadonlyArray<TitleRow>,
): StatsAgainst => {
  const apart: number[] = []
  for (const title of titles) {
    const difference = differenceOf(title)
    if (difference === null) continue
    apart.push(difference)
    // Half a point goes away from zero on both sides: `Math.round` takes -0,5 to 0.
    const points = Math.sign(difference) * Math.round(Math.abs(difference))
    const bar = Math.max(-FURTHEST, Math.min(FURTHEST, points))
    const day = groups['total']?.days[title.id] ?? null
    // `+ 0`: a difference of -0,3 rounds to -0.
    add(groups, `crowd:${bar + 0}`, title.id, day)
    if (difference !== 0)
      add(groups, difference > 0 ? 'above' : 'below', title.id, day)
  }
  const count = apart.length
  if (count === 0) return { count, mean: null, shareAbove: null, bars: [] }
  return {
    count,
    mean: apart.reduce((sum, difference) => sum + difference, 0) / count,
    shareAbove: size(groups, 'above') / count,
    bars: barsOf(groups, numbered('crowd', -FURTHEST, FURTHEST)),
  }
}

/** The titles of each decade of release. */
const groupDecades = (
  groups: Groups,
  titles: ReadonlyArray<TitleRow>,
): ReadonlyArray<StatsDecadeBar> => {
  const found = Map.groupBy(
    titles.filter(({ year }) => year !== null),
    ({ year }) => Math.floor((year ?? 0) / 10) * 10,
  )
  for (const [decade, seen] of found)
    for (const { id } of seen)
      add(groups, `decade:${decade}`, id, groups['total']?.days[id] ?? null)
  const decades = [...found.keys()].toSorted((a, b) => a - b)
  if (decades.length === 0) return []
  const all = Array.from(
    { length: (decades.at(-1)! - decades[0]!) / 10 + 1 },
    (_, i) => decades[0]! + i * 10,
  )
  return barsOf(
    groups,
    all.map((decade) => `decade:${decade}`),
  ).map((bar, i) => {
    const notas = (found.get(all[i]!) ?? []).flatMap((t) => t.rating ?? [])
    return { ...bar, rated: notas.length, mean: meanOf(notas) }
  })
}

const meanOf = (notas: ReadonlyArray<number>) =>
  notas.length === 0
    ? null
    : notas.reduce((sum, nota) => sum + nota, 0) / notas.length

/** The films she saw more than once, and the Séries with an episode. */
const groupMost = (groups: Groups, watches: ReadonlyArray<Watch>) => {
  const times: Record<string, number> = {}
  for (const { title } of watches) times[title] = (times[title] ?? 0) + 1
  for (const { title, day, episode } of watches)
    if (episode) add(groups, 'mostShows', title, day)
    else if (times[title]! > 1) add(groups, 'mostFilms', title, day)
  return times
}

const barsOf = (
  groups: Readonly<Groups>,
  keys: ReadonlyArray<string>,
): ReadonlyArray<StatsBar> =>
  keys.map((key) => ({
    key,
    titles: size(groups, key),
    viewings: groups[key]?.viewings ?? 0,
    episodes: groups[key]?.episodes ?? 0,
  }))

/** `key:1` to `key:n`, two digits when `pad`. */
const numbered = (key: string, from: number, to: number, pad = 0) =>
  Array.from(
    { length: to - from + 1 },
    (_, i) => `${key}:${String(from + i).padStart(pad, '0')}`,
  )

const calendarOf = (groups: Readonly<Groups>, year: number | null) => {
  const named = (kind: string) =>
    Object.keys(groups)
      .filter((key) => key.startsWith(`${kind}:`))
      .toSorted()
  if (named('month').length === 0)
    return { months: [], years: [], weekdays: [], days: [] }
  const years = named('year').map((key) => Number(key.slice(5)))
  return {
    months: barsOf(groups, numbered('month', 1, 12, 2)),
    years:
      year === null
        ? barsOf(groups, numbered('year', years[0]!, years.at(-1)!))
        : [],
    weekdays: barsOf(groups, numbered('weekday', 1, 7)),
    days: barsOf(groups, named('day')),
  }
}

const ratingsOf = (
  groups: Readonly<Groups>,
  titles: ReadonlyArray<TitleRow>,
): StatsValues['ratings'] => {
  const given = titles.flatMap(({ rating }) => (rating === null ? [] : rating))
  if (given.length === 0) return { count: 0, mean: null, bars: [] }
  return {
    count: given.length,
    mean: meanOf(given),
    bars: barsOf(groups, numbered('rating', 1, 10)),
  }
}

/** The films, episodes and Séries of the period. */
const seenIn = (db: Connection, set: FilmSet, kind: StatsKind) =>
  Effect.gen(function* () {
    const shows =
      kind === 'films'
        ? { all: [], episodes: [], ids: [] }
        : yield* herShows(db, set)
    const dated = new Set(set.viewings.map((viewing) => viewing.film))
    const watches: ReadonlyArray<Watch> = [
      ...set.viewings.map(({ film, date, repeat }) => ({
        title: film,
        day: date,
        minutes: null,
        episode: false,
        repeat,
      })),
      ...set.films
        .filter((film) => !dated.has(film))
        .map((film) => ({
          title: film,
          day: null,
          minutes: null,
          episode: false,
          repeat: false,
        })),
      ...shows.episodes.map((e) => ({
        title: e.show,
        day: e.undated ? null : e.date,
        minutes: e.minutes,
        episode: true,
        repeat: false,
      })),
    ]
    const seen: Seen = { titles: [...set.films, ...shows.ids], watches }
    return { ...seen, episodes: shows.all }
  })

const titleOf = (row: Row): TitleRow => {
  const rating = numOrNull(row, 'nota')
  return {
    id: text(row, 'id'),
    ...titleKindOf(row),
    title: text(row, 'titulo'),
    ...secondOf(row),
    year: numOrNull(row, 'ano'),
    rating: rating === null ? null : outOfTen(rating),
    imdb: numOrNull(row, 'nota_imdb'),
  }
}

const titlesOf = (
  db: Connection,
  set: Pick<FilmSet, 'audience' | 'person' | 'films'>,
  ids: ReadonlyArray<string>,
) =>
  Effect.map(
    db.all(titleRowsSql(scaleRatingOf(set, 'f.id')), set.person, asJson(ids)),
    (rows) => {
      const minutes = new Map(
        rows.map((row) => [text(row, 'id'), numOrNull(row, 'duracao_min')]),
      )
      const found = new Map(rows.map((row) => [text(row, 'id'), titleOf(row)]))
      const films = new Set(set.films)
      const outside = (id: string): TitleRow => ({
        id,
        kind: films.has(id) ? 'film' : 'show',
        title: null,
        year: null,
        rating: null,
        imdb: null,
      })
      return { titles: ids.map((id) => found.get(id) ?? outside(id)), minutes }
    },
  )

type Episodes = Effect.Success<ReturnType<typeof herShows>>['all']

/** Each Série with the day of her first episode of it. */
const startedOn = (episodes: Episodes) => {
  const started: Record<string, string> = {}
  for (const { show, date, undated } of episodes)
    if (!undated) started[show] ??= date
  return Object.entries(started)
}

/** The Séries she started and finished in the period, in the groups. */
const groupShows = (
  db: Connection,
  person: string,
  groups: Groups,
  episodes: Episodes,
  year: number | null,
) =>
  Effect.gen(function* () {
    const within = (day: string) => year === null || day.startsWith(`${year}-`)
    for (const [show, day] of startedOn(episodes))
      if (within(day)) add(groups, 'started', show, day)
    const shows = [...new Set(episodes.map((episode) => episode.show))]
    for (const { show, seen } of yield* finishedOn(db, person, shows, episodes))
      if (seen.undated ? year === null : within(seen.date))
        add(groups, 'finished', show, seen.undated ? null : seen.date)
  })

/** How many directors, creators and countries, with their titles. */
const groupLinks = (
  db: Connection,
  groups: Groups,
  ids: ReadonlyArray<string>,
) =>
  Effect.map(db.all(LINKED, asJson(ids)), (rows) => {
    const found: Record<string, Set<string>> = {}
    for (const row of rows) {
      const key = LINKS[text(row, 'ligacao') as keyof typeof LINKS]
      const id = text(row, 'filme_id')
      ;(found[key] ??= new Set()).add(text(row, 'chave'))
      add(groups, key, id, groups['total']?.days[id] ?? null)
    }
    const count = (key: string) => found[key]?.size ?? 0
    return {
      directors: count('directors'),
      creators: count('creators'),
      countries: count('countries'),
    }
  })

const NUMBERS: ReadonlyArray<StatsNumberKey> = [
  'films',
  'shows',
  'episodes',
  'directors',
  'creators',
  'countries',
  'started',
  'finished',
  'streak',
  'busy',
  'first',
  'repeats',
  'released',
  'earlier',
  'above',
  'below',
  'mostFilms',
  'mostShows',
]

/** The time watching, and how many watches have no known runtime. */
const timeSpent = (
  watches: ReadonlyArray<Watch>,
  minutes: ReadonlyMap<string, number | null>,
) => {
  const lengths = watches.map((watch) =>
    watch.episode ? watch.minutes : (minutes.get(watch.title) ?? null),
  )
  const known = lengths.filter((length) => length !== null)
  return {
    minutes: known.reduce((sum, length) => sum + length, 0),
    withoutDuration: lengths.length - known.length,
  }
}

/** Every year she saw something in; `?2` is 1 for the public set. */
const PERIODS = `
SELECT DISTINCT CAST(substr(data, 1, 4) AS INTEGER) AS ano FROM assistidas
WHERE pessoa = ?1 AND NOT (?2 AND privada) AND ${NOT_SHOW}
UNION
SELECT DISTINCT CAST(substr(data, 1, 4) AS INTEGER) FROM episodios_vistos
WHERE pessoa = ?1 AND NOT sem_data
ORDER BY ano
`

const periodsOf = (db: Connection, { person, audience }: FilmSet) =>
  Effect.map(db.all(PERIODS, person, audience === 'public' ? 1 : 0), (rows) =>
    rows.flatMap((row) => numOrNull(row, 'ano') ?? []),
  )

/** What she has of a day, left out: her Perfil without the Diário keeps the
 * months and the years (#3166). A title in any group gives no day, so no
 * list is in the order of her days either. */
const withoutDays = ({ groups, values, highlights, ...rest }: Counted) => {
  const named = /^(day|weekday):|^(streak|busy)$/
  return {
    ...rest,
    groups: Object.fromEntries(
      Object.entries(groups)
        .filter(([key]) => !named.test(key))
        .map(([key, group]) => [
          key,
          {
            ...group,
            days: Object.fromEntries(
              Object.keys(group.days).map((id) => [id, null]),
            ),
          },
        ]),
    ),
    values: {
      ...values,
      numbers: values.numbers.filter(({ key }) => !named.test(key)),
      weekdays: [],
      days: [],
      streak: null,
    },
    highlights: {
      top: highlights.top.map((title) => ({ ...title, day: null })),
      first: null,
      last: null,
      milestones: [],
    },
  } satisfies Counted
}

const NOTHING: Group = { days: {}, viewings: 0, episodes: 0 }

/** The numbers above 0: `counts` has the ones that do not count titles. */
const numbersOf = (
  groups: Readonly<Groups>,
  counts: Partial<Record<StatsNumberKey, number>>,
) =>
  NUMBERS.map((key) => {
    const titles = size(groups, key)
    return { key, value: counts[key] ?? titles, titles }
  }).filter(({ value }) => value > 0)

const countSet = (db: Connection, set: FilmSet, kind: StatsKind) =>
  Effect.gen(function* () {
    const { year } = set
    const { weights } = yield* Environment
    const { today } = yield* Run
    const seen = yield* seenIn(db, set, kind)
    const { titles, minutes } = yield* titlesOf(db, set, seen.titles)
    const groups: Groups = {}
    groupWatches(groups, seen.watches, year)
    const busy = groupBusy(groups, seen.watches)
    const streak = groupStreak(groups, seen.watches)
    groupTitles(groups, titles, year)
    const times = groupMost(groups, seen.watches)
    const crowd = groupCrowd(groups, titles)
    const decades = groupDecades(groups, titles)
    const linked = yield* groupLinks(db, groups, seen.titles)
    yield* groupShows(db, set.person, groups, seen.episodes, year)
    const { total = NOTHING, first = NOTHING, repeats = NOTHING } = groups
    const values: StatsValues = {
      ...timeSpent(seen.watches, minutes),
      titles: size(groups, 'total'),
      viewings: total.viewings,
      undated: Object.values(total.days).filter((day) => day === null).length,
      undatedEpisodes: seen.watches.filter(
        ({ title, day, episode }) =>
          episode && day === null && (total.days[title] ?? null) !== null,
      ).length,
      numbers: numbersOf(groups, {
        ...linked,
        episodes: total.episodes,
        streak: streak?.weeks ?? 0,
        busy,
        first: first.viewings,
        repeats: repeats.viewings,
      }),
      ...calendarOf(groups, year),
      trend: trendOf(seen.watches, { year, today }),
      streak,
      ratings: ratingsOf(groups, titles),
      decades,
      fewestRated: weights.stats.min_films_highest_rated,
      crowd,
      lists: yield* rankingsPresent(db, seen.titles),
      periods: yield* periodsOf(db, set),
    }
    return {
      titles: Object.fromEntries(titles.map((title) => [title.id, title])),
      groups,
      times,
      values,
      highlights: highlightsOf(titles, seen.watches, kind),
    } satisfies Counted
  })

/** Whose, when and what the page counts. */
export interface StatsValuesRequest {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  readonly period: StatsPeriod
  /** `all`, the default, counts films and Séries together. */
  readonly kind?: StatsKind
}

/** A page of the titles of one value. */
export interface StatsTitlesPage {
  /** "total", "top" (the ones she rated, the highest first), a number's key
   * or a bar's. */
  readonly of: string
  readonly offset?: number
  /** At most `MOST_TITLES`, the default. */
  readonly limit?: number
}

export const MOST_TITLES = 60

/** Who reads the page: her, or anyone, with her days or with only the
 * months where her Perfil does not show the Diário. */
export type StatsReader = StatsAudience | 'months'

const audienceOf = (reader: StatsReader): StatsAudience =>
  reader === 'self' ? 'self' : 'public'

/** How anyone reads the stats of her Perfil, herself too: they show what
 * the Perfil shows. */
export const publicReader = (handle: string) =>
  Effect.map(showsHistory(handle), (shown): StatsReader =>
    shown ? 'public' : 'months',
  )

/** Everything of the period in its groups, kept while the data is the
 * same: the page and each tap on it read one count. */
const counted = (
  { person, period, kind = 'all' }: StatsValuesRequest,
  reader: StatsReader,
) =>
  cachedWithAiring(
    'statsTitles',
    { person, period, kind, reader },
    { perViewer: true, scope: { people: [person], sessions: true } },
    Effect.gen(function* () {
      const { slug } = yield* resolvePerson(person)
      return yield* (yield* Sqlite).read((connection) =>
        Effect.gen(function* () {
          const db = batchReads(connection)
          const audience = audienceOf(reader)
          const set = yield* statsSet(db, slug, period, audience, kind)
          const found = yield* countSet(db, set, kind)
          return reader === 'months' ? withoutDays(found) : found
        }),
      )
    }),
  )

/** The story of a year for a kind, as `reader` may see it. */
export const yearHighlights = (
  request: StatsValuesRequest & { readonly period: { readonly year: number } },
  reader: StatsReader,
) => Effect.map(counted(request, reader), ({ highlights }) => highlights)

type Order = (a: StatsTitle, b: StatsTitle) => number

const byRating: Order = (a, b) => (b.rating ?? 0) - (a.rating ?? 0)
const byDay: Order = (a, b) => (b.day ?? '').localeCompare(a.day ?? '')
const byName: Order = (a, b) =>
  (a.title ?? a.id).localeCompare(b.title ?? b.id, 'pt-BR')

const byTimes: Order = (a, b) => b.times - a.times
/** By how far her Nota is from IMDb's, on `side` or on either. */
const byDifference =
  (side?: 1 | -1): Order =>
  (a, b) => {
    const [x, y] = [differenceOf(a) ?? 0, differenceOf(b) ?? 0]
    return side === undefined ? Math.abs(y) - Math.abs(x) : side * (y - x)
  }

const RATING_FIRST = [byRating, byDay]

/** Her highest Notas first in the whole list, which the page opens over,
 * and behind an entry of a list; her latest first behind most values. */
const ordersOf = (of: string): ReadonlyArray<Order> => {
  if (of === 'total' || of.startsWith('decade:')) return RATING_FIRST
  // As the first of them in the highlights: ties by the name.
  if (of === 'top') return [byRating]
  if (of === 'mostFilms' || of === 'mostShows') return [byTimes, byRating]
  if (of === 'above') return [byDifference(1), byDay]
  if (of === 'below') return [byDifference(-1), byDay]
  if (of.startsWith('crowd:')) return [byDifference(), byDay]
  return [byDay, byRating]
}

const sorted = (
  titles: ReadonlyArray<StatsTitle>,
  orders: ReadonlyArray<Order>,
) =>
  titles.toSorted((a, b) => {
    for (const order of orders) {
      const found = order(a, b)
      if (found !== 0) return found
    }
    return byName(a, b)
  })

const BAR =
  /^(month:(0[1-9]|1[0-2])|year:\d{4}|weekday:[1-7]|day:\d{4}-\d{2}-\d{2}|rating:([1-9]|10)|decade:\d{3}0|crowd:(-[1-4]|[0-4]))$/

const isValue = (of: string) =>
  of === 'total' ||
  of === 'top' ||
  BAR.test(of) ||
  NUMBERS.some((key) => key === of)

const sliceOf = <A>(
  all: ReadonlyArray<A>,
  { offset = 0, limit = MOST_TITLES }: Omit<StatsTitlesPage, 'of'>,
) => {
  const from = Math.max(0, offset)
  return all.slice(from, from + Math.min(MOST_TITLES, Math.max(1, limit)))
}

const titleIn = (
  { titles, times }: Counted,
  id: string,
  day: string | null,
): StatsTitle | undefined => {
  const title = titles[id]
  return title && { ...title, day, times: times[id] ?? 0 }
}

const valueTitles = (base: Counted, page: StatsTitlesPage): StatsTitles => {
  const all = Object.entries(base.groups[page.of]?.days ?? {}).flatMap(
    ([id, day]) => titleIn(base, id, day) ?? [],
  )
  return {
    of: page.of,
    total: all.length,
    titles: sliceOf(sorted(all, ordersOf(page.of)), page),
  }
}

/** Every entry of a list, kept as `counted` is: the whole progress is one
 * read, whatever kind of it is asked for. */
const listed = (
  request: StatsValuesRequest,
  reader: StatsReader,
  of: StatsListId,
) => {
  const { person, period, kind = 'all' } = request
  const list = isRanking(of) ? of : 'progress'
  return cachedWithAiring(
    'statsList',
    { person, period, kind, reader, list },
    // Her progress reads the Listas of whom she follows.
    {
      perViewer: true,
      scope: { people: [person], sessions: true, social: true },
    },
    withMarkdown(
      ['people', 'lists', 'blocks', 'moderation'],
      Effect.gen(function* () {
        const { slug } = yield* resolvePerson(person)
        const { titles } = yield* counted(request, reader)
        const notas = new Map(
          Object.values(titles).map(({ id, rating }) => [id, rating]),
        )
        const hers =
          reader === 'self' && !isRanking(list)
            ? { person: slug, lists: yield* listsInView(slug) }
            : null
        return yield* (yield* Sqlite).read((connection) => {
          const db = batchReads(connection)
          return isRanking(list)
            ? rankingOf(db, list, notas)
            : progressOf(db, notas, hers)
        })
      }),
    ),
  )
}

/** `directors/Q123`, or `lists/Q456/left`. */
const entryOf = (of: string) => {
  // `directors` alone is a number of the page.
  if (!of.includes('/')) return null
  const [list = ''] = of.split('/', 1)
  if (isRanking(list)) return { list, key: of, side: 'seen' as const }
  if (!isProgress(list) || list === 'progress') return null
  const side = /\/(seen|left)$/.exec(of)?.[1]
  return side === undefined
    ? null
    : {
        list,
        key: of.slice(0, -5),
        side: side === 'left' ? ('left' as const) : ('seen' as const),
      }
}

/** Titles she did not see, in the order they are given. */
const titlesLeft = (
  request: StatsValuesRequest,
  reader: StatsReader,
  ids: ReadonlyArray<string>,
) =>
  Effect.gen(function* () {
    const { slug } = yield* resolvePerson(request.person)
    const { titles } = yield* (yield* Sqlite).read((db) =>
      titlesOf(
        db,
        { audience: audienceOf(reader), person: slug, films: ids },
        ids,
      ),
    )
    return titles.map((title) => ({ ...title, day: null, times: 0 }))
  })

const entryTitles = (
  request: StatsValuesRequest & StatsTitlesPage,
  reader: StatsReader,
  { list, key, side }: NonNullable<ReturnType<typeof entryOf>>,
) =>
  Effect.gen(function* () {
    const all = yield* listed(request, reader, list)
    const ids = all.find(({ entry }) => entry.key === key)?.[side] ?? []
    const { of } = request
    if (side === 'left') {
      const titles = yield* titlesLeft(request, reader, sliceOf(ids, request))
      return { of, total: ids.length, titles }
    }
    const base = yield* counted(request, reader)
    const days = base.groups['total']?.days ?? {}
    const seen = ids.flatMap((id) => titleIn(base, id, days[id] ?? null) ?? [])
    return {
      of,
      total: seen.length,
      titles: sliceOf(sorted(seen, RATING_FIRST), request),
    }
  })

const titlesFor = (
  request: StatsValuesRequest & StatsTitlesPage,
  reader: StatsReader,
) =>
  Effect.gen(function* () {
    const entry = entryOf(request.of)
    if (entry !== null) return yield* entryTitles(request, reader, entry)
    if (!isValue(request.of))
      return yield* engineError(
        'invalid_usage',
        `as Estatísticas não têm '${request.of}'`,
      )
    return valueTitles(yield* counted(request, reader), request)
  })

/** A page of a list of the Estatísticas. */
export interface StatsEntriesPage {
  readonly of: StatsListId
  /** `watched`, the default. The progress has one order. */
  readonly order?: StatsListOrder
  readonly offset?: number
  /** At most `MOST_TITLES`, the default. */
  readonly limit?: number
}

export interface StatsEntries {
  readonly of: StatsListId
  readonly total: number
  readonly entries: ReadonlyArray<StatsEntry>
  /** Of the progress: its kinds with something to show. */
  readonly kinds: ReadonlyArray<Exclude<StatsProgressId, 'progress'>>
}

const entriesFor = (
  request: StatsValuesRequest & StatsEntriesPage,
  reader: StatsReader,
) =>
  Effect.gen(function* () {
    const { of, order = 'watched' } = request
    if (!isRanking(of) && !isProgress(of))
      return yield* engineError(
        'invalid_usage',
        `as Estatísticas não têm a lista '${String(of)}'`,
      )
    const { weights } = yield* Environment
    const all = yield* listed(request, reader, of)
    const chosen: ReadonlyArray<Listed> = isRanking(of)
      ? ordered(all, order, weights.stats.min_films_highest_rated)
      : of === 'progress'
        ? all
        : all.filter(({ entry }) => entry.progress?.kind === of)
    return {
      of,
      total: chosen.length,
      entries: sliceOf(chosen, request).map(({ entry }) => entry),
      kinds: isRanking(of) ? [] : progressKinds(all),
    } satisfies StatsEntries
  })

/** What the page of her Estatísticas counts. Fails `unknown_person` on a
 * name of no one. */
export const statsValues = (request: StatsValuesRequest) =>
  Effect.map(counted(request, 'self'), ({ values }) => values)

/** The titles behind one value of it, a page at a time. Fails
 * `invalid_usage` on what is no value of the page. */
export const statsTitles = (request: StatsValuesRequest & StatsTitlesPage) =>
  titlesFor(request, 'self')

/** One of her lists, a page at a time: who and what appears most, or her
 * progress. Fails `invalid_usage` on what is no list of the page. */
export const statsEntries = (request: StatsValuesRequest & StatsEntriesPage) =>
  entriesFor(request, 'self')

export interface PublicStatsValuesRequest extends Omit<
  StatsValuesRequest,
  'person'
> {
  /** Her slug. */
  readonly handle: string
  /** Quem olha: the logged-in Pessoa, `null` for nobody. */
  readonly viewer: Viewer
}

/** `statsValues` as her Perfil shows it, without her "só eu" watches and,
 * where it does not show the Diário, without a day of hers;
 * `not_found` where she has no Perfil for the viewer. */
export const publicStatsValues = (request: PublicStatsValuesRequest) =>
  Effect.gen(function* () {
    const { handle } = yield* publicProfile(request)
    const { values } = yield* counted(
      { ...request, person: handle },
      yield* publicReader(handle),
    )
    return values
  })

/** `statsTitles` as her Perfil shows it. */
export const publicStatsTitles = (
  request: PublicStatsValuesRequest & StatsTitlesPage,
) =>
  Effect.gen(function* () {
    const { handle } = yield* publicProfile(request)
    return yield* titlesFor(
      { ...request, person: handle },
      yield* publicReader(handle),
    )
  })

/** `statsEntries` as her Perfil shows it, without her Listas and her
 * watchlist. */
export const publicStatsEntries = (
  request: PublicStatsValuesRequest & StatsEntriesPage,
) =>
  Effect.gen(function* () {
    const { handle } = yield* publicProfile(request)
    return yield* entriesFor(
      { ...request, person: handle },
      yield* publicReader(handle),
    )
  })
