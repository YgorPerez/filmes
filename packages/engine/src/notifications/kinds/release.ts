import { Effect, Schema } from 'effect'
import { displayTitleSql } from '../../catalog/title.ts'
import { addDays } from '../../compat/days.ts'
import { DataStore, ENGINE_AUTHOR } from '../../data/DataStore.ts'
import { readHouseholds } from '../../households/Household.ts'
import { WANTED } from '../../recommendation/signals/index.ts'
import { Environment } from '../../runtime/Environment.ts'
import { engineError } from '../../runtime/EngineError.ts'
import { Run } from '../../runtime/Run.ts'
import {
  brCinemaDate,
  brDigitalDate,
  Tmdb,
  type DatedReleases,
} from '../../sources/Tmdb.ts'
import { text } from '../../sqlite/row.ts'
import { Sqlite } from '../../sqlite/Sqlite.ts'

// Who hears today that a film of her Watchlist opened in Brazil (#3834): once per Pessoa, film and type of release,
// ever. An Aviso cannot be taken back, so whatever is in doubt stays silent:
//
// - Only a date TMDB gave today sends. The cached dates, however long the cache keeps them, only say whom to ask about
//   first; a film TMDB did not answer for waits for the next run, while it is at most `LATE_DAYS` late.
// - `release-notices/<slug>.json` keeps, for each recent film on her list, the day it was there from (`since`) and what
//   was settled of each type: the day she was told, or `out` when it is not to be told (it was out already, came too
//   late, or a Chegou was first). A settled type never sends again, wherever its date moves. A film that left the list
//   or that she has seen loses its `since`, and keeps what she was told.
// - `notifications/last-release-check.json` has the day of the last check. A film new to the list since then counts from
//   the day she added it, never from before that check. The first check of all counts every film from that day, so it
//   sends nothing.
//
// It is all written, in one commit, before anything is sent: a run that stops halfway loses an Aviso, and never
// repeats one.

/** How late a run that missed days still sends, as the Lembrete. */
const LATE_DAYS = 3
/** How old a cached date may be before its film is asked about again. Not
 * over `LATE_DAYS`, so a date moved to an earlier day is found in time. */
const RECHECK_DAYS = 3
/** The films asked about in a day, at most: one TMDB request each, and one
 * more the first time, for the film's TMDB id. */
const FILMS_A_DAY = 100
/** How many calendar years back a film may be from and still open here. */
const RECENT_YEARS = 2
/** After this many days in the cinemas a film with no digital date is no
 * longer asked about. */
const DIGITAL_WAIT_DAYS = 180

const LAST_CHECK = 'notifications/last-release-check.json'
const noticesFile = (slug: string) => `release-notices/${slug}.json`

const TYPES = ['cinema', 'digital'] as const
type Type = (typeof TYPES)[number]
const OUT = 'out'

const Notice = Schema.Struct({
  since: Schema.optionalKey(Schema.String),
  cinema: Schema.optionalKey(Schema.String),
  digital: Schema.optionalKey(Schema.String),
})
type Notice = typeof Notice.Type
const Notices = Schema.Record(Schema.String, Notice)
type Notices = typeof Notices.Type
const LastCheck = Schema.Struct({ date: Schema.String })

const readJson = <A>(path: string, schema: Schema.Decoder<A>) =>
  Effect.gen(function* () {
    const stored = yield* (yield* DataStore).read(path)
    if (stored === null) return null
    const invalid = (error: unknown) =>
      engineError(
        'invalid_data',
        `${path}: ${error instanceof Error ? error.message : String(error)}`,
      )
    const json = yield* Effect.try({
      try: (): unknown => JSON.parse(stored),
      catch: invalid,
    })
    return yield* Schema.decodeUnknownEffect(schema)(json).pipe(
      Effect.mapError(invalid),
    )
  })

/** An Aviso of a release, due now. */
export interface DueRelease {
  readonly person: string
  readonly film: string
  readonly title: string
  readonly type: Type
  /** `YYYY-MM-DD`: the day it opened. */
  readonly date: string
}

/** A recent film on her Watchlist that she has not seen. */
interface Wanted {
  readonly person: string
  readonly film: string
  readonly title: string
  /** The day she put it there. */
  readonly added: string
}

const wantedBy = (people: ReadonlyArray<string>, today: string) =>
  Effect.flatMap(Sqlite, (sqlite) =>
    sqlite.read((db) =>
      Effect.map(
        db.all(
          `SELECT x.pessoa, x.data, f.id, ${displayTitleSql('f')} AS titulo
             FROM (SELECT w.pessoa, w.filme_id, min(w.data) AS data ${WANTED}
                      AND w.pessoa IN (SELECT value FROM json_each(?1))
                    GROUP BY w.pessoa, w.filme_id) x
             JOIN filmes f ON f.id = x.filme_id
            WHERE f.kind <> 'show' AND (f.ano IS NULL OR f.ano >= ?2)
            ORDER BY x.pessoa, f.id`,
          JSON.stringify(people),
          Number(today.slice(0, 4)) - RECENT_YEARS,
        ),
        (rows) =>
          rows.map((row): Wanted => ({
            person: text(row, 'pessoa'),
            film: text(row, 'id'),
            title: text(row, 'titulo'),
            added: text(row, 'data').slice(0, 10),
          })),
      ),
    ),
  )

/** Brazil's days. A premiere (a festival, a session for guests) does not
 * open a film in the cinemas. */
const datesOf = ({ releases }: DatedReleases) => ({
  cinema: brCinemaDate(releases.filter(({ type }) => type !== 1)),
  digital: brDigitalDate(releases),
})

/** Whether some type she may still hear about can come, by the dates known. */
const awaited = (
  notice: Notice | undefined,
  known: DatedReleases | undefined,
  today: string,
) => {
  if (known === undefined)
    return TYPES.some((type) => notice?.[type] === undefined)
  const dates = datesOf(known)
  const over =
    dates.digital === null &&
    dates.cinema !== null &&
    dates.cinema < addDays(today, -DIGITAL_WAIT_DAYS)
  return notice?.cinema === undefined || (notice.digital === undefined && !over)
}

/** Whether a type she has not heard of is due by the date known. */
const looksDue = (
  notice: Notice | undefined,
  known: DatedReleases | undefined,
  today: string,
) => {
  if (known === undefined) return false
  const dates = datesOf(known)
  return TYPES.some((type) => {
    const date = dates[type]
    return (
      notice?.[type] === undefined &&
      date !== null &&
      date <= today &&
      date >= addDays(today, -LATE_DAYS)
    )
  })
}

/** The films to ask TMDB about today: those due by the dates known, then
 * those asked longest ago. */
const toAsk = (
  wanted: ReadonlyArray<Wanted>,
  before: ReadonlyMap<string, Notices>,
  known: ReadonlyMap<string, DatedReleases | null>,
  today: string,
) => {
  const films = new Map<string, { due: boolean; fetched: string }>()
  for (const { person, film } of wanted) {
    const dates = known.get(film)
    if (dates === null || dates?.fetchedOn === today) continue
    const notice = before.get(person)?.[film]
    if (!awaited(notice, dates, today)) continue
    const due = looksDue(notice, dates, today)
    const fetched = dates?.fetchedOn ?? ''
    if (due || fetched <= addDays(today, -RECHECK_DAYS))
      films.set(film, { due: due || films.get(film)?.due === true, fetched })
  }
  return [...films]
    .toSorted(
      ([a, x], [b, y]) =>
        Number(y.due) - Number(x.due) ||
        x.fetched.localeCompare(y.fetched) ||
        a.localeCompare(b),
    )
    .slice(0, FILMS_A_DAY)
    .map(([film]) => film)
}

/** The dates TMDB gave today, by film. */
const todaysDates = (
  wanted: ReadonlyArray<Wanted>,
  before: ReadonlyMap<string, Notices>,
  today: string,
) =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    const run = yield* Run
    const known = yield* tmdb.cachedReleaseDates([
      ...new Set(wanted.map(({ film }) => film)),
    ])
    const dates = new Map(
      [...known].flatMap(([film, answer]) =>
        answer?.fetchedOn === today ? [[film, datesOf(answer)] as const] : [],
      ),
    )
    for (const film of toAsk(wanted, before, known, today)) {
      const answer = yield* tmdb.todaysReleases(film)
      if (answer === undefined) {
        yield* Effect.logWarning(
          `notifications: release stopped, TMDB did not answer: ${(yield* run.failure) ?? 'no reason'}`,
        )
        break
      }
      if (answer !== null) dates.set(film, datesOf(answer))
    }
    return dates
  })

/** The films a Chegou already told of, by member of the Casa. */
const arrivedFor = Effect.map(readHouseholds, (households) => {
  const arrived = new Map<string, Set<string>>()
  for (const { members, arrivals } of households)
    for (const member of members)
      arrived.set(
        member,
        new Set([...(arrived.get(member) ?? []), ...arrivals.keys()]),
      )
  return arrived
})

/** What a day's check knows. */
interface Check {
  readonly today: string
  /** The day of the check before; null on the first of all. */
  readonly last: string | null
  readonly dates: ReadonlyMap<string, Readonly<Record<Type, string | null>>>
}

/** The day the film counts as on her list from, when it is new to it. */
const sinceOf = (added: string, { today, last }: Check) => {
  if (last === null || added > today) return today
  return added > last ? added : last
}

/** Her notices after the check, and what she is to hear. */
const settle = (
  before: Notices,
  wanted: ReadonlyArray<Wanted>,
  arrived: ReadonlySet<string>,
  check: Check,
) => {
  const after: Record<string, Notice> = {}
  const due: DueRelease[] = []
  for (const [film, { since: _, ...told }] of Object.entries(before))
    if (Object.values(told).some((day) => day !== OUT)) after[film] = told
  for (const { person, film, title, added } of wanted) {
    const since = before[film]?.since ?? sinceOf(added, check)
    const notice: { -readonly [K in keyof Notice]: Notice[K] } = {
      ...before[film],
      since,
    }
    for (const type of TYPES) {
      const date = check.dates.get(film)?.[type] ?? null
      if (notice[type] !== undefined || date === null || date > check.today)
        continue
      const tells =
        date > since &&
        date >= addDays(check.today, -LATE_DAYS) &&
        !arrived.has(film)
      notice[type] = tells ? check.today : OUT
      if (tells) due.push({ person, film, title, type, date })
    }
    after[film] = notice
  }
  return { after, due }
}

const written = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`

/** Settles the day for everyone, in one commit. What each was told is read
 * again inside it: another run may have told some since. */
const settleAll = (
  people: ReadonlyArray<string>,
  wanted: ReadonlyArray<Wanted>,
  dates: Check['dates'],
  today: string,
) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    return yield* store.transactionFiles(
      { author: ENGINE_AUTHOR, message: `releases ${today}` },
      () =>
        Effect.gen(function* () {
          const last = (yield* readJson(LAST_CHECK, LastCheck))?.date ?? null
          const arrived = yield* arrivedFor
          const all: DueRelease[] = []
          for (const person of people) {
            const path = noticesFile(person)
            const before = (yield* readJson(path, Notices)) ?? {}
            const { after, due } = settle(
              before,
              wanted.filter((one) => one.person === person),
              arrived.get(person) ?? new Set(),
              { today, last, dates },
            )
            all.push(...due)
            if (written(after) === written(before)) continue
            if (Object.keys(after).length === 0) yield* store.remove(path)
            else yield* store.write(path, written(after))
          }
          if (last !== today)
            yield* store.write(LAST_CHECK, written({ date: today }))
          return all
        }),
    )
  })

/** The Avisos of releases due `today` to `people`, remembered as told. */
export const releasesDue = (people: ReadonlyArray<string>, today: string) =>
  Effect.gen(function* () {
    const { sourceKeys } = yield* Environment
    if (sourceKeys.FILMES_TMDB_CHAVE === undefined) {
      yield* Effect.logWarning(
        'notifications: release skipped, FILMES_TMDB_CHAVE is not set',
      )
      return []
    }
    const wanted = yield* wantedBy(people, today)
    const before = new Map<string, Notices>()
    for (const person of people)
      before.set(person, (yield* readJson(noticesFile(person), Notices)) ?? {})
    const dates = yield* todaysDates(wanted, before, today)
    return yield* settleAll(people, wanted, dates, today)
  })
