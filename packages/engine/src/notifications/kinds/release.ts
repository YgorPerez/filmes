import { Effect, Schema } from 'effect'
import { displayTitleSql } from '../../catalog/title.ts'
import { addDays } from '../../compat/days.ts'
import { DataStore, ENGINE_AUTHOR } from '../../data/DataStore.ts'
import { required } from '../../people/actions.ts'
import { personFile } from '../../people/people.ts'
import { namesPerson, sortedHouseholds } from '../../households/Household.ts'
import { WANTED } from '../../recommendation/signals/index.ts'
import { engineError, Environment } from '../../runtime/EngineError.ts'
import {
  brCinemaDate,
  brDigitalDate,
  Tmdb,
  type DatedReleases,
} from '../../sources/Tmdb.ts'
import { text } from '../../sqlite/row.ts'
import { Sqlite, type Connection } from '../../sqlite/Sqlite.ts'

// Who hears today that a film of her Watchlist opened in Brazil (#3834): once per Pessoa, film and type of release,
// ever. An Aviso cannot be taken back, so whatever is in doubt stays silent:
//
// - Only a date TMDB gave today sends. The cached dates, however long the cache keeps them, only say whom to ask about
//   first; a film TMDB did not answer for waits for the next run, while it is at most `LATE_DAYS` late.
// - `release-notices/<slug>.json` keeps, for each recent film on her list, the day it was there from (`since`) and what
//   was settled of each type: the day she was told, or `out` when it is not to be told (it was out already, came too
//   late, or a Chegou was first). A settled type never sends again, wherever its date moves. A film that left the list
//   or that she has seen loses its `since`, and keeps what she was told.
// - Whoever is named in a Casa that cannot be read waits for a run that reads it (#4246): only the Casa says what its
//   Chegou told her. Her films keep their `since`, and nothing is settled.
// - `notifications/last-release-check.json` has the day of the last check. A film new to the list since then counts from
//   the day she added it, never from before that check. The first check of all counts every film from that day, so it
//   sends nothing.
//
// It is all settled in one transaction, before anything is sent: a run that stops halfway loses an Aviso, and never
// repeats one. TMDB may take minutes before it, so who takes the kind, what each wants and what she was told are read
// again there, and only what it settles is sent.

/** How late a run that missed days still sends, as the Lembrete. */
const LATE_DAYS = 3
/** How old a cached date may be before its film is asked about again. Not
 * over `LATE_DAYS`, so a date moved to an earlier day is found in time. */
const RECHECK_DAYS = 3
/** The films asked about in a day, at most: one TMDB request each, and one
 * more the first time, for the film's TMDB id. */
const FILMS_A_DAY = 100
/** After this many films in a row without an answer TMDB is down, and the
 * rest wait for the next run. */
const DOWN_AFTER = 3
/** TMDB refuses the film, and not the key or the pace. */
const REFUSED = /^HTTP 4(?!01|03|29)/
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

export const readJson = <A>(path: string, schema: Schema.Decoder<A>) =>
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

const wantedBy = (
  db: Connection,
  people: ReadonlyArray<string>,
  today: string,
) =>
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

/** A film to ask TMDB about. */
interface Asked {
  readonly film: string
  /** Whether its Aviso looks due today. */
  readonly due: boolean
  /** The day of the dates known; empty with none. */
  readonly fetched: string
}

/** Whether TMDB is to be asked about the film today for this Pessoa. */
const askFor = (
  film: string,
  notice: Notice | undefined,
  dates: DatedReleases | undefined,
  today: string,
): Asked | null => {
  const fetched = dates?.fetchedOn ?? ''
  if (fetched === today || !awaited(notice, dates, today)) return null
  const due = looksDue(notice, dates, today)
  return due || fetched <= addDays(today, -RECHECK_DAYS)
    ? { film, due, fetched }
    : null
}

/** Those due first, then those asked longest ago. */
const byNeed = (a: Asked, b: Asked) =>
  Number(b.due) - Number(a.due) ||
  a.fetched.localeCompare(b.fetched) ||
  a.film.localeCompare(b.film)

/** The films never answered for start from another one each day, so the same
 * few that TMDB does not answer for cannot hide the rest for good. */
const turned = (asked: ReadonlyArray<Asked>, today: string) => {
  const films = [...new Set(asked.map(({ film }) => film))]
  const start = (Date.parse(today) / 86_400_000) % Math.max(films.length, 1)
  return [...films.slice(start), ...films.slice(0, start)]
}

/** The films to ask TMDB about today, each once. */
const toAsk = (
  wanted: ReadonlyArray<Wanted>,
  before: ReadonlyMap<string, Notices>,
  known: ReadonlyMap<string, DatedReleases | null>,
  today: string,
) => {
  const asked = wanted.flatMap(({ person, film }) => {
    const dates = known.get(film)
    // TMDB does not have the film.
    if (dates === null) return []
    return askFor(film, before.get(person)?.[film], dates, today) ?? []
  })
  const sorted = asked.toSorted(byNeed)
  const films = (some: ReadonlyArray<Asked>) => some.map(({ film }) => film)
  return [
    ...new Set([
      ...films(sorted.filter(({ due }) => due)),
      ...turned(
        sorted.filter(({ fetched }) => fetched === ''),
        today,
      ),
      ...films(sorted),
    ]),
  ].slice(0, FILMS_A_DAY)
}

/** The dates TMDB gave today, by film. */
const todaysDates = (
  wanted: ReadonlyArray<Wanted>,
  before: ReadonlyMap<string, Notices>,
  today: string,
) =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    const known = yield* tmdb.cachedReleaseDates([
      ...new Set(wanted.map(({ film }) => film)),
    ])
    const dates = new Map(
      [...known].flatMap(([film, answer]) =>
        answer?.fetchedOn === today ? [[film, datesOf(answer)] as const] : [],
      ),
    )
    let silent = 0
    for (const film of toAsk(wanted, before, known, today)) {
      const answer = yield* tmdb.todaysReleases(film)
      if (answer === null || 'releases' in answer) {
        silent = 0
        if (answer !== null) dates.set(film, datesOf(answer))
        continue
      }
      yield* Effect.logWarning(
        `notifications: release passed over ${film}, TMDB did not answer: ${answer.failed}`,
      )
      silent = REFUSED.test(answer.failed) ? 0 : silent + 1
      if (silent === DOWN_AFTER) {
        yield* Effect.logWarning('notifications: release stopped, TMDB is down')
        break
      }
    }
    return dates
  })

/** The films a Chegou already told each Pessoa of; null for one named in a
 * Casa that cannot be read, which is logged by its slug and the error's code. */
const arrivedFor = Effect.gen(function* () {
  const { readable, unreadable } = yield* sortedHouseholds
  for (const { slug, error } of unreadable)
    yield* Effect.logWarning(
      `notifications: release waits for whoever is in Casa ${slug}, which cannot be read: ${error.code}`,
    )
  return (person: string): ReadonlySet<string> | null =>
    unreadable.some((casa) => namesPerson(casa, person))
      ? null
      : new Set(
          readable
            .filter(({ members }) => members.includes(person))
            .flatMap(({ arrivals }) => [...arrivals.keys()]),
        )
})

/** What a day's check knows. */
interface Check {
  readonly today: string
  /** The day of the check before; null on the first of all. */
  readonly last: string | null
  readonly dates: ReadonlyMap<string, Readonly<Record<Type, string | null>>>
}

/** The later of two days. */
const later = (a: string, b: string) => (a > b ? a : b)

/** The day the film counts as on her list from: the one kept or, new to the
 * list, not before the last check. Put there after it, she had taken it off
 * and it is back. */
const sinceOf = (
  added: string,
  kept: string | undefined,
  { today, last }: Check,
) => (added > today ? today : later(added, kept ?? last ?? today))

/** The types of one film that are out and not settled yet, each with whether
 * she is to hear of it. */
const newlyOut = (
  { person, film, title }: Wanted,
  notice: Notice & { readonly since: string },
  arrived: boolean,
  { today, dates }: Check,
) =>
  TYPES.flatMap((type) => {
    const date = dates.get(film)?.[type] ?? null
    if (notice[type] !== undefined || date === null || date > today) return []
    const tells =
      !arrived && date > notice.since && date >= addDays(today, -LATE_DAYS)
    return [{ tells, release: { person, film, title, type, date } }]
  })

/** What she was told of, ever, without the days the films were listed from. */
const toldOf = (before: Notices) => {
  const told: Record<string, Notice> = {}
  for (const [film, { since: _, ...types }] of Object.entries(before))
    if (Object.values(types).some((day) => day !== OUT)) told[film] = types
  return told
}

/** Her notices after the check, and what she is to hear: nothing yet when what
 * `arrived` for her is not known. */
const settle = (
  before: Notices,
  wanted: ReadonlyArray<Wanted>,
  arrived: ReadonlySet<string> | null,
  check: Check,
) => {
  const after = { ...toldOf(before) }
  const due: DueRelease[] = []
  for (const one of wanted) {
    const notice = {
      ...before[one.film],
      since: sinceOf(one.added, before[one.film]?.since, check),
    }
    const out =
      arrived === null
        ? []
        : newlyOut(one, notice, arrived.has(one.film), check)
    after[one.film] = {
      ...notice,
      ...Object.fromEntries(
        out.map(({ tells, release }) => [
          release.type,
          tells ? check.today : OUT,
        ]),
      ),
    }
    due.push(...out.filter(({ tells }) => tells).map(({ release }) => release))
  }
  return { after, due }
}

const written = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`

/** What she was told so far; null, and logged, when her file cannot be read:
 * then nothing says what she has heard, and only she hears nothing. */
const noticesOf = (person: string) =>
  readJson(noticesFile(person), Notices).pipe(
    Effect.map((notices) => notices ?? {}),
    Effect.catchIf(
      ({ code }) => code === 'invalid_data',
      ({ code }) =>
        Effect.as(
          Effect.logWarning(
            `notifications: release skipped ${person}, her notices cannot be read: ${code}`,
          ),
          null,
        ),
    ),
  )

/** The notices of those of `people` who still have a file of their own. */
const readable = (people: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const notices = new Map<string, Notices>()
    for (const person of people) {
      if ((yield* store.read(personFile(person))) === null) continue
      const hers = yield* noticesOf(person)
      if (hers !== null) notices.set(person, hers)
    }
    return notices
  })

/** Settles the day for everyone, in one transaction, by what it reads. */
const settleAll = <E, R>(
  takers: Effect.Effect<ReadonlyArray<string>, E, R>,
  dates: Check['dates'],
  today: string,
) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    return yield* store.transactionFiles(
      { author: ENGINE_AUTHOR, message: `releases ${today}` },
      (db) =>
        Effect.gen(function* () {
          const notices = yield* readable(yield* takers)
          const wanted = yield* wantedBy(
            yield* required(db),
            [...notices.keys()],
            today,
          )
          const last = (yield* readJson(LAST_CHECK, LastCheck))?.date ?? null
          const arrived = yield* arrivedFor
          const all: DueRelease[] = []
          for (const [person, before] of notices) {
            const path = noticesFile(person)
            const { after, due } = settle(
              before,
              wanted.filter((one) => one.person === person),
              arrived(person),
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

/** The Avisos of releases due `today` to the `takers` of the kind, remembered
 * as told. */
export const releasesDue = <E, R>(
  takers: Effect.Effect<ReadonlyArray<string>, E, R>,
  today: string,
) =>
  Effect.gen(function* () {
    const { sourceKeys } = yield* Environment
    if (sourceKeys.FILMES_TMDB_CHAVE === undefined) {
      yield* Effect.logWarning(
        'notifications: release skipped, FILMES_TMDB_CHAVE is not set',
      )
      return []
    }
    const before = yield* readable(yield* takers)
    const wanted = yield* (yield* Sqlite).read((db) =>
      wantedBy(db, [...before.keys()], today),
    )
    const dates = yield* todaysDates(wanted, before, today)
    return yield* settleAll(takers, dates, today)
  })
