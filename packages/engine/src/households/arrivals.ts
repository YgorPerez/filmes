// The Chegou page's read (#1176, map #1173): what arrived on the Serviços
// of the Dono's Casas, the newest day first. It reads only what the daily
// check (#657, `notifications/kinds/arrival.ts`) already wrote: `arrivals:`
// of each Casa (film and day) and `household-offers/<slug>.json` (the
// services the film was on at that check); no film is asked of TMDB here.
// The service's name and logo come from the list of Brazil's services the
// Casa picks from (#494, 7 days in the cache); without it the service
// goes out by its id alone.
//
// A film shows while the Casa still wants it (a member's Watchlist, less
// what she has seen, or the Lista da Casa) and one of the Casa's Serviços
// of today had it at that check, under any of its TMDB ids (#1696): the
// first of them, in the Casa's order.
// A Casa the Dono is not in is not read. Pages by a cursor over the total
// order (day, newest first; then the Casa's slug and the film's id).

import { Effect, Result } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import { readPeople } from '../people/people.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { Run } from '../runtime/Run.ts'
import { Tmdb } from '../sources/Tmdb.ts'
import {
  serviceIds,
  serviceWithId,
  type StreamingService,
} from '../sources/WatchProviders.ts'
import type { Sqlite, SqliteError } from '../sqlite/Sqlite.ts'
import { readHouseholds, type Household } from './Household.ts'
import { requester } from './households.ts'
import { readHouseholdOffers } from './offers-file.ts'
import { wantedFilms, whoseList } from './wanted.ts'

export const ARRIVALS_PAGE_SIZE = 20
const ARRIVALS_PAGE_MAX = 60

/** A film that arrived on a Serviço of a Casa. */
export interface ArrivalItem {
  /** The Casa's slug and name. */
  readonly household: string
  readonly householdName: string
  /** The IMDb id. */
  readonly film: string
  readonly title: string
  readonly year: number | null
  /** The day the check found it: `YYYY-MM-DD`. */
  readonly day: string
  /** The Casa's service it arrived on; `name` and `logo` are null when
   * the list of services could not be read. */
  readonly service: {
    readonly id: number
    readonly name: string | null
    readonly logo: string | null
  }
  /** "Está na sua lista e na de Iara", as the Dono reads it. */
  readonly whose: string
}

export interface ArrivalsPage {
  readonly items: ReadonlyArray<ArrivalItem>
  /** The `before` of the next page; null on the last. */
  readonly next: string | null
  /** The Dono's Casas, and how many of them have Serviços: what an empty
   * page says is missing. */
  readonly households: number
  readonly withServices: number
}

export interface ArrivalsInput {
  /** One Casa's slug; all the Dono's Casas without it. */
  readonly household?: string
  /** The `next` of the page before. */
  readonly before?: string
  readonly limit?: number
}

const cursorOf = (item: ArrivalItem) =>
  `${item.day}|${item.household}|${item.film}`

/** Newest day first; then the Casa and the film, so no page repeats. */
const inOrder = (a: ArrivalItem, b: ArrivalItem) =>
  b.day.localeCompare(a.day) ||
  a.household.localeCompare(b.household) ||
  a.film.localeCompare(b.film)

/** Whether `item` comes after the cursor `before` in the page order. */
const after = (item: ArrivalItem, before: string) => {
  const [day = '', household = '', film = ''] = before.split('|')
  return inOrder(item, { ...item, day, household, film }) > 0
}

/** The first of the Casa's services, in its order, that had the film at
 * its check, under any of the service's TMDB ids (#1696). */
const firstServiceWith = (
  h: Household,
  had: ReadonlyArray<number>,
  services: ReadonlyArray<StreamingService> | null,
) =>
  h.services.find((service) =>
    had.some((offered) => serviceIds(services, service).has(offered)),
  )

/** One Casa's arrivals that still show, in no order. */
const arrivalsOf = (
  h: Household,
  viewer: string,
  names: ReadonlyMap<string, string>,
  services: ReadonlyArray<StreamingService> | null,
) =>
  Effect.gen(function* () {
    if (h.arrivals.size === 0 || h.services.length === 0) return []
    const wanted = yield* wantedFilms(h)
    const offers = yield* readHouseholdOffers(h.slug)
    return [...h.arrivals].flatMap(([film, day]): ArrivalItem[] => {
      const want = wanted.get(film)
      const had = offers[film]?.services ?? []
      const id = firstServiceWith(h, had, services)
      if (want === undefined || id === undefined) return []
      const service =
        services === null ? undefined : serviceWithId(services, id)
      return [
        {
          household: h.slug,
          householdName: h.name,
          film,
          title: want.title,
          year: want.year,
          day,
          service: {
            id,
            name: service?.name ?? null,
            logo: service?.logo ?? null,
          },
          whose: whoseList(viewer, want, names),
        },
      ]
    })
  })

/** A page of what arrived on the Serviços of the Dono's Casas. */
export const householdArrivals = (
  input: ArrivalsInput = {},
): Effect.Effect<
  ArrivalsPage,
  EngineError | SqliteError,
  DataStore | Sqlite | Run | Tmdb
> =>
  Effect.gen(function* () {
    const dono = yield* requester
    const mine = (yield* readHouseholds).filter((h) =>
      h.members.includes(dono.slug),
    )
    const read = mine.filter(
      (h) => input.household === undefined || h.slug === input.household,
    )
    if (input.household !== undefined && read.length === 0)
      return yield* engineError(
        'unknown_household',
        `nenhuma Casa '${input.household}'`,
      )
    const names = new Map(
      (yield* readPeople).map((p) => [p.slug, p.name] as const),
    )
    const listed = read.some((h) => h.arrivals.size > 0)
      ? yield* Effect.result((yield* Tmdb).streamingServices)
      : null
    const services =
      listed !== null && Result.isSuccess(listed) ? listed.success : null
    const all = (yield* Effect.forEach(read, (h) =>
      arrivalsOf(h, dono.slug, names, services),
    ))
      .flat()
      .filter((i) => input.before === undefined || after(i, input.before))
      .toSorted(inOrder)
    const limit = Math.min(
      Math.max(1, Math.trunc(input.limit ?? ARRIVALS_PAGE_SIZE)),
      ARRIVALS_PAGE_MAX,
    )
    const items = all.slice(0, limit)
    return {
      items,
      next: all.length > limit ? cursorOf(items.at(-1)!) : null,
      households: mine.length,
      withServices: mine.filter((h) => h.services.length > 0).length,
    }
  })
