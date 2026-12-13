// The Chegou [arrival] (#657, map #461): a film someone in a Casa wants
// arrived on one of the Casa's Serviços. Once a day, for each Casa with
// Serviços, the films on its members' current Watchlists (less what each
// has seen, as Só das listas reads them) and on the Lista da Casa (#1176,
// `households/wanted.ts`) are checked against TMDB's
// Brazilian offers (#478, cached 7 days), at most `[watch_providers] reach`
// films a Casa a day, the oldest check first (never checked is oldest).
// What each check saw stays in `household-offers/<slug>.json`.
//
// A film that was on none of the Casa's Serviços at its last check and now
// is on one (under any of the service's TMDB ids, #1696) by subscription, free or with ads gives each member an Aviso,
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
import { wantedFilms, whoseList } from '../../households/wanted.ts'
import { Environment } from '../../runtime/Environment.ts'
import { Tmdb } from '../../sources/Tmdb.ts'
import {
  sameServiceIds,
  type StreamingService,
  type WatchProviders,
} from '../../sources/WatchProviders.ts'
import type { FilmNotification, NotificationKind } from '../Notification.ts'

const NAME = 'arrival'

/** The services offering the film without paying for it alone. */
const freeToUs = (offers: WatchProviders | null) =>
  offers === null ? [] : [...offers.flatrate, ...offers.free, ...offers.ads]

/** A film that arrived, and the Casa's service it arrived on. */
interface Arrival {
  readonly film: string
  readonly service: string
}

/** Each of the Casa's services, in its order, as all its TMDB ids
 * (#1696): a service TMDB lists under two ids is one service (#938).
 * Without TMDB's list of services, the ids as stored. */
const casaServices = (
  household: Household,
  known: ReadonlyArray<StreamingService> | null,
): ReadonlyArray<ReadonlySet<number>> =>
  household.services.map((id) =>
    known === null ? new Set([id]) : sameServiceIds(known, new Set([id])),
  )

/** Today's checks of one Casa, and the films that arrived. */
const checkHousehold = (
  household: Household,
  today: string,
  known: ReadonlyArray<StreamingService> | null,
) =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    const tmdb = yield* Tmdb
    const wanted = yield* wantedFilms(household)
    const before = yield* readHouseholdOffers(household.slug)
    const services = casaServices(household, known)
    const ours = new Set(services.flatMap((ids) => [...ids]))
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
      const on = services
        .map((ids) => offers.find((o) => ids.has(o.id)))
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
  known: ReadonlyArray<StreamingService> | null,
) =>
  Effect.gen(function* () {
    const { wanted, kept, arrived } = yield* checkHousehold(
      household,
      today,
      known,
    )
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
        body: whoseList(person, wanted.get(film)!, names),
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
      const households = (yield* readHouseholds).filter(
        (household) => household.services.length > 0,
      )
      if (households.length === 0) return []
      // A TMDB failure here leaves the ids as stored, as the checks below
      // stop a Casa's day rather than fail the run.
      const known = Result.getOrElse(
        yield* Effect.result((yield* Tmdb).streamingServices),
        () => null,
      )
      const due: FilmNotification[] = []
      for (const household of households)
        due.push(...(yield* householdArrivals(household, today, names, known)))
      return due
    }),
}
