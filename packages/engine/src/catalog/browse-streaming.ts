// The Galeria's streaming filter (#559, map #452). Where a film is offered
// in Brazil is asked per film, on demand and cached 7 days (#478), so it
// cannot be a WHERE over the whole Catálogo: the engine walks the other
// filters' result in the page's order, asks each film's offers and keeps
// the ones a service offers by subscription, free or with ads, as Só o que
// temos does (#496); rent and buy count only when the request's offer types
// ask for them (#1177). A page stops when it is
// full or after `[watch_providers] reach` films looked at, and the cursor
// goes on from the last film looked at. Without the TMDB key the filter is
// off, with a warning.

import { Effect, Schema } from 'effect'
import { Environment } from '../runtime/Environment.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { ON_DEMAND_CONCURRENCY } from '../sources/Source.ts'
import { Tmdb } from '../sources/Tmdb.ts'
import type { SqliteError } from '../sqlite/Sqlite.ts'
import {
  serviceWithId,
  type StreamingService,
  type WatchProviders,
} from '../sources/WatchProviders.ts'

/** A streaming service the Galeria can filter by. */
export interface BrowseService {
  /** TMDB's provider id. */
  readonly id: number
  readonly name: string
}

/** How far a page under the streaming filter looked. */
export interface BrowseStreaming {
  /** Films looked at from the first page to this one. */
  readonly looked: number
  /** Whether this page stopped at the reach before it was full: there may
   * be more on the next. */
  readonly stopped: boolean
}

const STREAMING_OFF =
  'O filtro de streaming não vale agora: sem a chave do TMDB (FILMES_TMDB_CHAVE), não há como saber onde cada filme está.'

/** The kinds of offer a service filter may count (#1177): by
 * subscription, free or with ads (TMDB's `free` and `ads`), for rent and
 * to buy. */
export const OFFER_TYPES = ['subscription', 'free', 'rent', 'buy'] as const
export type OfferType = (typeof OFFER_TYPES)[number]

/** What counts when the request names no offer type: as Só o que temos. */
const DEFAULT_OFFER_TYPES: ReadonlyArray<OfferType> = ['subscription', 'free']

/** The services part of the list filters (#988), for the caller that asks
 * TMDB. */
export interface ServiceFilter {
  readonly include: ReadonlySet<number> | null
  readonly exclude: ReadonlySet<number> | null
  /** The offers that count (#1177); the default ones when absent or
   * empty. */
  readonly types?: ReadonlyArray<OfferType>
}

const OFFERS_OF: Readonly<
  Record<OfferType, (offers: WatchProviders) => WatchProviders['flatrate']>
> = {
  subscription: (offers) => offers.flatrate,
  free: (offers) => [...offers.free, ...offers.ads],
  rent: (offers) => offers.rent,
  buy: (offers) => offers.buy,
}

const typesOf = (filter: ServiceFilter) =>
  filter.types === undefined || filter.types.length === 0
    ? DEFAULT_OFFER_TYPES
    : filter.types

const offered = (
  offers: WatchProviders,
  services: ReadonlySet<number>,
  types: ReadonlyArray<OfferType>,
) =>
  types.some((type) =>
    OFFERS_OF[type](offers).some((offer) => services.has(offer.id)),
  )

/** Whether a film with these Brazilian offers (null: unknown) passes the
 * services: on one included (when any is) and on none excluded, by an
 * offer of the filter's types. */
export const passesServices = (
  offers: WatchProviders | null,
  filter: ServiceFilter,
): boolean =>
  (filter.include === null ||
    (offers !== null && offered(offers, filter.include, typesOf(filter)))) &&
  (filter.exclude === null ||
    offers === null ||
    !offered(offers, filter.exclude, typesOf(filter)))

const aliased = (
  ids: ReadonlySet<number> | null,
  services: ReadonlyArray<StreamingService>,
): ReadonlySet<number> | null =>
  ids === null
    ? null
    : new Set(
        [...ids].flatMap((id) => {
          const service = serviceWithId(services, id)
          return service === undefined
            ? [id]
            : [id, service.id, ...service.aliases]
        }),
      )

/** The filter with each service's other TMDB ids (#1186): Apple's store
 * (2) is the Apple TV (350) a Pessoa picks, under one name in Brazil
 * (#938). Without TMDB's list of services the filter stays as asked. */
export const withAliases = (
  filter: ServiceFilter,
): Effect.Effect<ServiceFilter, never, Tmdb | Run> =>
  Effect.gen(function* () {
    const services = yield* Effect.orElseSucceed(
      (yield* Tmdb).streamingServices,
      () => null,
    )
    if (services === null) return filter
    return {
      ...filter,
      include: aliased(filter.include, services),
      exclude: aliased(filter.exclude, services),
    }
  })

/** Whether the filter can run: without the TMDB key it warns and is off. */
export const streamingOn: Effect.Effect<boolean, never, Environment | Run> =
  Effect.gen(function* () {
    const { sourceKeys } = yield* Environment
    if (sourceKeys.FILMES_TMDB_CHAVE !== undefined) return true
    yield* (yield* Run).warn(STREAMING_OFF)
    return false
  })

/** A film's place in the order, where the next page starts after. */
export interface Position {
  readonly key: number | string
  readonly id: string
}

/** A film the walk looks at, with its place in the order. */
export interface WalkRow {
  readonly id: string
  readonly position: Position
}

export interface Walk<Row> {
  readonly kept: ReadonlyArray<Row>
  /** Where the next page starts after, or null at the end. */
  readonly next: Position | null
  readonly looked: number
  readonly stopped: boolean
}

/** The films asked in one batch. */
const BATCH = 24

/** Looks at `rows` in order, keeping those whose `offers` pass
 * `services` (#988: on one included, on none excluded), until `room` are kept: the kept, how many were looked at,
 * and whether some were left unlooked. */
function scan<Row>(
  rows: ReadonlyArray<Row>,
  offers: ReadonlyArray<Parameters<typeof passesServices>[0]>,
  services: ServiceFilter,
  room: number,
) {
  const kept: Row[] = []
  let looked = 0
  while (looked < rows.length && kept.length < room) {
    const row = rows[looked]
    if (row !== undefined && passesServices(offers[looked] ?? null, services))
      kept.push(row)
    looked += 1
  }
  return { kept, looked, left: looked < rows.length }
}

/** Walks the films after `from` (`fetch` gives up to `n` of them in the
 * order) and keeps those that pass `services`, until `limit` are kept or
 * `reach` were looked at. */
export const walkServices = <Row extends WalkRow, E, R>(
  services: ServiceFilter,
  bounds: { readonly limit: number; readonly reach: number },
  from: Position | null,
  fetch: (after: Position | null, n: number) => Effect.Effect<Row[], E, R>,
): Effect.Effect<Walk<Row>, E | EngineError | SqliteError, R | Tmdb | Run> =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    const filter = yield* withAliases(services)
    const kept: Row[] = []
    let at = from
    let looked = 0
    let more = true
    while (more && kept.length < bounds.limit && looked < bounds.reach) {
      const n = Math.min(BATCH, bounds.reach - looked)
      const rows = yield* fetch(at, n)
      const offers = yield* Effect.forEach(
        rows,
        (row) => tmdb.watchProviders(row.id),
        { concurrency: ON_DEMAND_CONCURRENCY },
      )
      const batch = scan(rows, offers, filter, bounds.limit - kept.length)
      kept.push(...batch.kept)
      looked += batch.looked
      at = rows[batch.looked - 1]?.position ?? at
      more = rows.length === n || batch.left
    }
    return {
      kept,
      next: more ? at : null,
      looked,
      stopped: more && kept.length < bounds.limit,
    }
  })

const Services = Schema.Struct({
  only_ours: Schema.Struct({
    services: Schema.Record(Schema.String, Schema.Int),
  }),
})

/** The services the Leitura do pedido knows (`[only_ours.services]` of
 * `request_reading.toml`), by provider id, with the first name each has. */
export const browseServices: Effect.Effect<
  ReadonlyArray<BrowseService>,
  EngineError,
  Environment
> = Effect.gen(function* () {
  const file = yield* (yield* Environment).readConfig(
    'request_reading',
    Services,
  )
  const named = new Map<number, string>()
  for (const [name, id] of Object.entries(file.only_ours.services))
    if (!named.has(id)) named.set(id, name)
  return [...named].map(([id, name]) => ({ id, name }))
})
