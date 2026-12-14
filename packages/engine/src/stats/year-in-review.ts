// The Retrospectiva [year in review] of a Pessoa (#624, map #586): her year
// as a story, over her Assistidas of the year (the film set of `{ year }`)
// and the Sessions she was among the Presentes of. Offered for a past year
// always and for the current one from December 1st, by `Run.today`.

import { Effect } from 'effect'
import { resolvePerson } from '../people/people.ts'
import { REPORT_LEVELS } from '../sessions/facts.ts'
import { engineError } from '../runtime/EngineError.ts'
import { Environment } from '../runtime/Environment.ts'
import { Run } from '../runtime/Run.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { num } from '../sqlite/row.ts'
import {
  asJson,
  filmSet,
  NOT_SHOW,
  type FilmSet,
  type StatsAudience,
} from './film-set.ts'
import {
  groupStats,
  type ChosenReaction,
  type GroupChosenFilm,
} from './group/group-stats.ts'
import {
  filmRows,
  statsFilm,
  type StatsFilm,
  type StatsItem,
} from './ranking.ts'
import { calendar, type StatsCalendar } from './sections/calendar.ts'
import { crew } from './sections/crew.ts'
import { shows, type StatsShows } from './sections/shows.ts'

/** Every this-many Assistidas of the year is a milestone, as Letterboxd. */
const MILESTONE_EVERY = 50
/** How many of her films the top of the year has. */
const TOP_SIZE = 5
/** The month the current year's Retrospectiva opens in. */
const OPENS_ON = '-12-01'

export interface YearInReviewRequest {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  readonly year: number
}

/** One Assistida of the year, with its place in it. */
export interface ReviewViewing extends StatsFilm {
  /** 1 for her first Assistida of the year. */
  readonly count: number
  /** `YYYY-MM-DD`. */
  readonly date: string
  readonly repeat: boolean
}

export interface ReviewChoice extends Omit<GroupChosenFilm, 'reactions'> {
  /** Her Nota from 1 to 10, or null with a Relato. */
  readonly rating: number | null
  readonly reaction: ChosenReaction['reaction']
}

export interface YearInReview {
  readonly person: string
  readonly year: number
  readonly totals: {
    /** Distinct films. */
    readonly films: number
    /** Assistidas, Reprises included. */
    readonly viewings: number
    /** Each film once and each later Assistida of it in the year again. */
    readonly minutes: number
    readonly withoutDuration: number
  }
  readonly first: ReviewViewing | null
  readonly last: ReviewViewing | null
  /** Her 50th, 100th... Assistida of the year. */
  readonly milestones: ReadonlyArray<ReviewViewing>
  /** Her 5 films of the year with the highest Notas. */
  readonly top: ReadonlyArray<StatsFilm>
  /** The most watched director and actor of the year, null with none
   * seen in 2 films or more: at 1, the first of a tie names no one (#1106). */
  readonly director: StatsItem | null
  readonly actor: StatsItem | null
  readonly repeats: StatsCalendar['repeats']
  readonly released: NonNullable<StatsCalendar['released']>
  readonly streak: StatsCalendar['streak']
  /** Her Séries de TV of the year (#629), apart from the films above. */
  readonly shows: StatsShows
  /** Sessions of the year she was among the Presentes of. */
  readonly sessions: number
  /** The Filme escolhido of the year she liked most; null when she liked
   * none above neutral. */
  readonly favouriteChoice: ReviewChoice | null
}

/** Whether the year's Retrospectiva is offered on `today`. */
export const offered = (year: number, today: string): boolean =>
  `${year}` < today.slice(0, 4) || today >= `${year}${OPENS_ON}`

/** Her story of the year: the Retrospectiva without her Sessions, which
 * is what her Perfil shows (#627). */
export type YearStory = Omit<YearInReview, 'sessions' | 'favouriteChoice'>

/** Her years with a film's Assistida or a dated episode (#629). */
const YEARS = `SELECT DISTINCT CAST(substr(data, 1, 4) AS INTEGER) AS ano FROM (
    SELECT data FROM assistidas WHERE pessoa = ?1 AND ${NOT_SHOW}
    UNION ALL
    SELECT data FROM episodios_vistos WHERE pessoa = ?1 AND NOT sem_data
  ) ORDER BY ano DESC`

/** The years on offer for her slug. */
export const yearsOnOffer = (slug: string) =>
  Effect.gen(function* () {
    const today = (yield* Run).today
    const rows = yield* (yield* Sqlite).read((db) => db.all(YEARS, slug))
    return rows
      .map((row) => num(row, 'ano'))
      .filter((year) => offered(year, today))
  })

/** The years of her Retrospectivas on offer, the latest first: every year
 * she has an Assistida or a dated episode in, the current one from December 1st. */
export const yearsInReview = (request: { readonly person: string }) =>
  Effect.flatMap(resolvePerson(request.person), (person) =>
    yearsOnOffer(person.slug),
  )

/** The viewings of the set, as her story tells them. */
const viewingsOf = (
  set: FilmSet,
  films: ReadonlyMap<string, StatsFilm>,
): ReadonlyArray<ReviewViewing> =>
  set.viewings.map((viewing, i) => ({
    ...(films.get(viewing.film) ?? {
      filmId: viewing.film,
      title: null,
      year: null,
      rating: null,
    }),
    count: i + 1,
    date: viewing.date,
    repeat: viewing.repeat,
  }))

/** The most watched of a role, if in 2 films or more of the year. */
const seenAgain = (item: StatsItem | undefined): StatsItem | null =>
  item !== undefined && item.films >= 2 ? item : null

const byRating = (a: StatsFilm, b: StatsFilm): number =>
  (b.rating ?? 0) - (a.rating ?? 0) ||
  (a.title ?? a.filmId).localeCompare(b.title ?? b.filmId, 'pt-BR')

const RUNTIME = `SELECT coalesce(sum(f.duracao_min), 0) AS minutos,
  count(*) - count(f.duracao_min) AS sem_duracao
  FROM json_each(?1) j LEFT JOIN filmes f ON f.id = j.value`

const runtime = (db: Connection, films: ReadonlyArray<string>) =>
  Effect.map(db.get(RUNTIME, asJson(films)), (row) => ({
    minutes: row === undefined ? 0 : num(row, 'minutos'),
    withoutDuration: row === undefined ? 0 : num(row, 'sem_duracao'),
  }))

const fromDatabase = (
  db: Connection,
  slug: string,
  year: number,
  tuning: Parameters<typeof crew>[2],
  audience: StatsAudience,
): Effect.Effect<YearStory, SqliteError> =>
  Effect.gen(function* () {
    const set = yield* filmSet(db, slug, { year }, audience)
    const rows = yield* filmRows(db, set)
    const films = new Map(
      rows.map((row) => {
        const film = statsFilm(row)
        return [film.filmId, film] as const
      }),
    )
    const viewings = viewingsOf(set, films)
    const { minutes } = yield* runtime(db, set.repeats)
    const once = yield* runtime(db, set.films)
    const days = yield* calendar(db, set, tuning)
    const people = yield* crew(db, set, tuning)
    return {
      person: slug,
      year,
      totals: {
        films: set.films.length,
        viewings: viewings.length,
        minutes: once.minutes + minutes,
        withoutDuration: once.withoutDuration,
      },
      first: viewings[0] ?? null,
      last: viewings.at(-1) ?? null,
      milestones: viewings.filter((v) => v.count % MILESTONE_EVERY === 0),
      top: [...films.values()]
        .filter((f) => f.rating !== null)
        .toSorted(byRating)
        .slice(0, TOP_SIZE),
      director: seenAgain(people.directors.mostWatched[0]),
      actor: seenAgain(people.cast.mostWatched[0]),
      repeats: days.repeats,
      released: days.released ?? { inYear: 0, earlier: 0 },
      streak: days.streak,
      shows: yield* shows(db, set, tuning),
    }
  })

/** How much she liked a Filme escolhido, 0 to 1: her Nota out of 10, or
 * her Relato as the Satisfação reads it. */
export const liking = ({ rating, reaction }: ChosenReaction): number | null =>
  rating !== null
    ? rating / 10
    : reaction === null
      ? null
      : REPORT_LEVELS[reaction].value

/** The Filme escolhido she liked most, above neutral; the latest Session
 * on a tie. */
const favourite = (
  slug: string,
  chosen: ReadonlyArray<GroupChosenFilm>,
): ReviewChoice | null => {
  let best: { choice: ReviewChoice; score: number } | null = null
  // `chosen` comes the latest Session first: a tie keeps the latest.
  for (const { reactions, ...choice } of chosen) {
    const mine = reactions.find((r) => r.person === slug)
    const score = mine === undefined ? null : liking(mine)
    if (mine === undefined || score === null || score <= 0.5) continue
    if (best === null || score > best.score)
      best = {
        choice: { ...choice, rating: mine.rating, reaction: mine.reaction },
        score,
      }
  }
  return best?.choice ?? null
}

/** Her story of the year as `audience` may see it; `invalid_usage` on a year not
 * offered yet. */
export const yearStory = (
  slug: string,
  year: number,
  audience: StatsAudience,
) =>
  Effect.gen(function* () {
    if (!offered(year, (yield* Run).today))
      return yield* engineError(
        'invalid_usage',
        `a Retrospectiva de ${year} abre em 1º de dezembro de ${year}`,
        'not_offered',
      )
    const tuning = (yield* Environment).weights.stats
    return yield* (yield* Sqlite).read((db) =>
      fromDatabase(db, slug, year, tuning, audience),
    )
  })

/** Her Retrospectiva of the year. Fails `unknown_person` on a name of no
 * one, and `invalid_usage` on a year not offered yet. */
export const yearInReview = (request: YearInReviewRequest) =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(request.person)
    const { year } = request
    const story = yield* yearStory(person.slug, year, 'self')
    const group = yield* groupStats({
      people: [person.slug],
      period: { year },
    })
    return {
      ...story,
      sessions: group.sessions,
      favouriteChoice: favourite(person.slug, group.chosen),
    } satisfies YearInReview
  })
