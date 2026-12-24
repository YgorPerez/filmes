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
import { cachedRead } from '../runtime/Run.ts'
import { engineError } from '../runtime/EngineError.ts'
import { publicProfile } from '../social/profile.ts'
import type { Viewer } from '../social/visibility.ts'
import {
  asJson,
  statsSet,
  titleRowsSql,
  type FilmSet,
  type StatsAudience,
  type StatsKind,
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
  readonly streak: StatsStreak | null
  readonly ratings: {
    readonly count: number
    /** 1 to 10; null without Notas. */
    readonly mean: number | null
    /** One per Nota from 1 to 10; none without Notas. */
    readonly bars: ReadonlyArray<StatsBar>
  }
}

/** A title behind a value. */
export interface StatsTitle extends TitleKindMark {
  readonly id: string
  /** Null for one the Catálogo no longer has. */
  readonly title: string | null
  readonly year: number | null
  /** Her Nota, 1 to 10. */
  readonly rating: number | null
  /** The day of the value she last saw it on; null without one. */
  readonly day: string | null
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

type TitleRow = Omit<StatsTitle, 'day'>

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
  readonly values: StatsValues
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
      ...(rating === null ? [] : [`rating:${rating}`]),
      ...releaseOf(released, year),
    ]
    for (const key of keys) add(groups, key, id, day)
  }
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
    mean: given.reduce((sum, rating) => sum + rating, 0) / given.length,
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
    year: numOrNull(row, 'ano'),
    rating: rating === null ? null : outOfTen(rating),
  }
}

const titlesOf = (db: Connection, set: FilmSet, ids: ReadonlyArray<string>) =>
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
  groups: Groups,
  episodes: Episodes,
  year: number | null,
) =>
  Effect.gen(function* () {
    const within = (day: string) => year === null || day.startsWith(`${year}-`)
    for (const [show, day] of startedOn(episodes))
      if (within(day)) add(groups, 'started', show, day)
    const shows = [...new Set(episodes.map((episode) => episode.show))]
    for (const { show, seen } of yield* finishedOn(db, shows, episodes))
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
    const seen = yield* seenIn(db, set, kind)
    const { titles, minutes } = yield* titlesOf(db, set, seen.titles)
    const groups: Groups = {}
    groupWatches(groups, seen.watches, year)
    const busy = groupBusy(groups, seen.watches)
    const streak = groupStreak(groups, seen.watches)
    groupTitles(groups, titles, year)
    const linked = yield* groupLinks(db, groups, seen.titles)
    yield* groupShows(db, groups, seen.episodes, year)
    const { total = NOTHING, first = NOTHING, repeats = NOTHING } = groups
    const values: StatsValues = {
      ...timeSpent(seen.watches, minutes),
      titles: size(groups, 'total'),
      viewings: total.viewings,
      undated: Object.values(total.days).filter((day) => day === null).length,
      numbers: numbersOf(groups, {
        ...linked,
        episodes: total.episodes,
        streak: streak?.weeks ?? 0,
        busy,
        first: first.viewings,
        repeats: repeats.viewings,
      }),
      ...calendarOf(groups, year),
      streak,
      ratings: ratingsOf(groups, titles),
    }
    return {
      titles: Object.fromEntries(titles.map((title) => [title.id, title])),
      groups,
      values,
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
  /** "total", a number's key or a bar's. */
  readonly of: string
  readonly offset?: number
  /** At most `MOST_TITLES`, the default. */
  readonly limit?: number
}

export const MOST_TITLES = 60

/** Everything of the period in its groups, kept while the data is the
 * same: the page and each tap on it read one count. */
const counted = (
  { person, period, kind = 'all' }: StatsValuesRequest,
  audience: StatsAudience,
) =>
  cachedRead(
    'statsTitles',
    { person, period, kind, audience },
    { perViewer: true, scope: { people: [person], sessions: true } },
    Effect.gen(function* () {
      const { slug } = yield* resolvePerson(person)
      return yield* (yield* Sqlite).read((connection) =>
        Effect.gen(function* () {
          const db = batchReads(connection)
          const set = yield* statsSet(db, slug, period, audience, kind)
          return yield* countSet(db, set, kind)
        }),
      )
    }),
  )

type Order = (a: StatsTitle, b: StatsTitle) => number

const byRating: Order = (a, b) => (b.rating ?? 0) - (a.rating ?? 0)
const byDay: Order = (a, b) => (b.day ?? '').localeCompare(a.day ?? '')
const byName: Order = (a, b) =>
  (a.title ?? a.id).localeCompare(b.title ?? b.id, 'pt-BR')

/** Her highest Notas first in the whole list, which the page opens over;
 * her latest first behind any other value. */
const orderOf = (of: string): Order => {
  const [first, then] = of === 'total' ? [byRating, byDay] : [byDay, byRating]
  return (a, b) => first(a, b) || then(a, b) || byName(a, b)
}

const BAR =
  /^(month:(0[1-9]|1[0-2])|year:\d{4}|weekday:[1-7]|day:\d{4}-\d{2}-\d{2}|rating:([1-9]|10))$/

const isValue = (of: string) =>
  of === 'total' || BAR.test(of) || NUMBERS.some((key) => key === of)

const pageOf = (
  { titles, groups }: Counted,
  { of, offset = 0, limit = MOST_TITLES }: StatsTitlesPage,
) => {
  const days = groups[of]?.days ?? {}
  const all = Object.entries(days)
    .flatMap(([id, day]) => {
      const title = titles[id]
      return title === undefined ? [] : [{ ...title, day }]
    })
    .toSorted(orderOf(of))
  const from = Math.max(0, offset)
  const to = from + Math.min(MOST_TITLES, Math.max(1, limit))
  return { of, total: all.length, titles: all.slice(from, to) }
}

const titlesFor = (
  request: StatsValuesRequest & StatsTitlesPage,
  audience: StatsAudience,
) =>
  Effect.gen(function* () {
    if (!isValue(request.of))
      return yield* engineError(
        'invalid_usage',
        `as Estatísticas não têm '${request.of}'`,
      )
    return pageOf(yield* counted(request, audience), request)
  })

/** What the page of her Estatísticas counts. Fails `unknown_person` on a
 * name of no one. */
export const statsValues = (request: StatsValuesRequest) =>
  Effect.map(counted(request, 'self'), ({ values }) => values)

/** The titles behind one value of it, a page at a time. Fails
 * `invalid_usage` on what is no value of the page. */
export const statsTitles = (request: StatsValuesRequest & StatsTitlesPage) =>
  titlesFor(request, 'self')

export interface PublicStatsValuesRequest extends Omit<
  StatsValuesRequest,
  'person'
> {
  /** Her slug. */
  readonly handle: string
  /** Quem olha: the logged-in Pessoa, `null` for nobody. */
  readonly viewer: Viewer
}

/** `statsValues` as her Perfil shows it, without her "só eu" watches;
 * `not_found` where she has no Perfil for the viewer. */
export const publicStatsValues = (request: PublicStatsValuesRequest) =>
  Effect.gen(function* () {
    const { handle } = yield* publicProfile(request)
    const { values } = yield* counted({ ...request, person: handle }, 'public')
    return values
  })

/** `statsTitles` as her Perfil shows it. */
export const publicStatsTitles = (
  request: PublicStatsValuesRequest & StatsTitlesPage,
) =>
  Effect.gen(function* () {
    const { handle } = yield* publicProfile(request)
    return yield* titlesFor({ ...request, person: handle }, 'public')
  })
