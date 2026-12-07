// The Chegou [arrival] (#657, map #461): a film someone in a Casa wants
// arrived on one of the Casa's Serviços. Once a day, for each Casa with
// Serviços, the films on its members' current Watchlists (less what each
// has seen, as Só das listas reads them) are checked against TMDB's
// Brazilian offers (#478, cached 7 days), at most `[watch_providers] reach`
// films a Casa a day, the oldest check first (never checked is oldest).
// What each check saw stays in `household-offers/<slug>.json`.
//
// A film that was on none of the Casa's Serviços at its last check and now
// is on one by subscription, free or with ads gives each member an Aviso,
// "Sal e Ferrugem chegou na Netflix", to the film's page. The first check
// of a film only records. Once per film and Casa, ever: the Casa keeps it
// in `arrivals:`, written with the checks in one commit when it is found,
// so the kind needs no Session field and a second run that day finds
// nothing new. A push that reaches none of her browsers is not tried
// again. Without the TMDB key nothing is checked; a TMDB failure stops
// that Casa's checks for the day, keeping the ones before it.

import { Effect, Result } from 'effect'
import { DataStore, ENGINE_AUTHOR } from '../../data/DataStore.ts'
import {
  readHouseholdFile,
  readHouseholds,
  writeHousehold,
  type Household,
} from '../../households/Household.ts'
import {
  readHouseholdOffers,
  writeHouseholdOffers,
  type StoredOffers,
} from '../../households/offers-file.ts'
import { readPeople } from '../../people/people.ts'
import { WANTED } from '../../recommendation/signals/watchlist.ts'
import { Environment } from '../../runtime/Environment.ts'
import { Tmdb } from '../../sources/Tmdb.ts'
import type { WatchProviders } from '../../sources/WatchProviders.ts'
import { Sqlite } from '../../sqlite/Sqlite.ts'
import { text } from '../../sqlite/row.ts'
import type { FilmNotification, NotificationKind } from '../Notification.ts'
import { displayTitleSql } from '../../catalog/title.ts'

const NAME = 'arrival'

/** A film on some member's list: its title and who wants it. */
interface Wanted {
  readonly title: string
  readonly by: ReadonlyArray<string>
}

/** The films the members want, by id, in id order. */
const wantedBy = (members: ReadonlyArray<string>) =>
  Effect.flatMap(Sqlite, (sqlite) =>
    sqlite.read((db) =>
      Effect.map(
        db.all(
          `SELECT x.pessoa, x.filme_id, ${displayTitleSql('f')} AS titulo FROM (
             SELECT DISTINCT w.pessoa, w.filme_id
             ${WANTED} AND w.pessoa IN (${members.map(() => '?').join(', ')})
           ) x JOIN filmes f ON f.id = x.filme_id
           ORDER BY x.filme_id, x.pessoa`,
          ...members,
        ),
        (rows) => {
          const films = new Map<string, Wanted>()
          for (const row of rows) {
            const id = text(row, 'filme_id')
            const before = films.get(id)
            films.set(id, {
              title: text(row, 'titulo'),
              by: [...(before?.by ?? []), text(row, 'pessoa')],
            })
          }
          return films
        },
      ),
    ),
  )

/** The services offering the film without paying for it alone. */
const freeToUs = (offers: WatchProviders | null) =>
  offers === null ? [] : [...offers.flatrate, ...offers.free, ...offers.ads]

/** "Está na sua lista e na de Iara", as `person` reads it. */
const whose = (
  person: string,
  by: ReadonlyArray<string>,
  names: ReadonlyMap<string, string>,
) => {
  const others = by.filter((p) => p !== person).map((p) => names.get(p) ?? p)
  const list =
    others.length <= 1
      ? others.join('')
      : `${others.slice(0, -1).join(', ')} e ${others.at(-1)}`
  if (!by.includes(person)) return `Está na lista de ${list}`
  return others.length === 0
    ? 'Está na sua lista'
    : `Está na sua lista e na de ${list}`
}

/** A film that arrived, and the Casa's service it arrived on. */
interface Arrival {
  readonly film: string
  readonly service: string
}

/** Today's checks of one Casa, and the films that arrived. */
const checkHousehold = (household: Household, today: string) =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    const tmdb = yield* Tmdb
    const wanted = yield* wantedBy(household.members)
    const before = yield* readHouseholdOffers(household.slug)
    const ours = new Set(household.services)
    const due = [...wanted.keys()]
      .filter((film) => !household.arrivals.has(film))
      .toSorted(
        (a, b) =>
          (before[a]?.checked ?? '').localeCompare(before[b]?.checked ?? '') ||
          a.localeCompare(b),
      )
      .slice(0, weights.watch_providers.reach)
    const checked: Record<string, StoredOffers[string]> = {}
    const arrived: Arrival[] = []
    for (const film of due) {
      const answer = yield* Effect.result(tmdb.watchProviders(film))
      if (Result.isFailure(answer)) {
        yield* Effect.logWarning(
          `notifications: arrival stopped for ${household.slug} at ${film}`,
        )
        break
      }
      const offers = freeToUs(answer.success)
      checked[film] = {
        checked: today,
        services: [...new Set(offers.map((o) => o.id))],
      }
      const last = before[film]
      if (last === undefined || last.services.some((id) => ours.has(id)))
        continue
      // The first of the Casa's services, in its order, that has it.
      const on = household.services
        .map((id) => offers.find((o) => o.id === id))
        .find((o) => o !== undefined)
      if (on !== undefined) arrived.push({ film, service: on.name })
    }
    // The films still wanted keep their last check; the others go.
    const kept = Object.fromEntries(
      [...wanted.keys()].flatMap((film) => {
        const seen = checked[film] ?? before[film]
        return seen === undefined ? [] : [[film, seen] as const]
      }),
    )
    return { wanted, kept, arrived }
  })

/** One Casa's Avisos today, its checks and `arrivals:` written in one
 * commit by the engine. */
const householdArrivals = (
  household: Household,
  today: string,
  names: ReadonlyMap<string, string>,
) =>
  Effect.gen(function* () {
    const { wanted, kept, arrived } = yield* checkHousehold(household, today)
    const store = yield* DataStore
    const told = yield* store.transactionFiles(
      {
        author: ENGINE_AUTHOR,
        message: `arrival ${household.slug} ${today}: ${arrived.length} arrived`,
      },
      () =>
        Effect.gen(function* () {
          yield* writeHouseholdOffers(household.slug, kept)
          if (arrived.length === 0) return []
          // Read again: another run may have told some of them since.
          const now = yield* readHouseholdFile(household.slug)
          if (now === null) return []
          const fresh = arrived.filter((a) => !now.arrivals.has(a.film))
          if (fresh.length === 0) return []
          const arrivals = new Map(now.arrivals)
          for (const a of fresh) arrivals.set(a.film, today)
          yield* writeHousehold({ ...now, arrivals })
          return fresh.map((a) => ({ ...a, members: now.members }))
        }),
    )
    return told.flatMap(({ film, service, members }) =>
      members.map((person): FilmNotification => ({
        kind: NAME,
        session: null,
        film,
        person,
        title: `${wanted.get(film)!.title} chegou na ${service}`,
        body: whose(person, wanted.get(film)!.by, names),
        target: 'film',
        tag: `${NAME}:${household.slug}:${film}`,
      })),
    )
  })

export const arrival: NotificationKind = {
  name: NAME,
  field: null,
  due: (today) =>
    Effect.gen(function* () {
      const { sourceKeys } = yield* Environment
      if (sourceKeys.FILMES_TMDB_CHAVE === undefined) return []
      const names = new Map(
        (yield* readPeople).map((p) => [p.slug, p.name] as const),
      )
      const due: FilmNotification[] = []
      for (const household of yield* readHouseholds)
        if (household.services.length > 0)
          due.push(...(yield* householdArrivals(household, today, names)))
      return due
    }),
}
