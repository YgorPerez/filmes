// Where to watch a film in Brazil (#478): TMDB's `/movie/<id>/watch/providers`,
// whose data is JustWatch's. Only `results.BR` counts. The offers keep
// TMDB's kinds (`flatrate` is a subscription, `free`, `ads` free with ads,
// `rent`, `buy`), each in TMDB's `display_priority` order. The link is the
// TMDB watch page, which sends to JustWatch: TMDB gives no deep link to
// the provider. JustWatch's terms ask for `JUSTWATCH_ATTRIBUTION` wherever
// this shows, beside TMDB's.

import { field, list, jsonText } from './json.ts'

export const JUSTWATCH_NAME = 'JustWatch'
export const JUSTWATCH_ATTRIBUTION = {
  source: JUSTWATCH_NAME,
  text: 'Dados de onde assistir: JustWatch.',
} as const

const LOGOS = 'https://image.tmdb.org/t/p/w92'

export const WATCH_PROVIDER_KINDS = [
  'flatrate',
  'free',
  'ads',
  'rent',
  'buy',
] as const

export type WatchProviderKind = (typeof WATCH_PROVIDER_KINDS)[number]

/** One service that offers the film. */
export interface WatchProvider {
  /** TMDB's provider id. */
  readonly id: number
  readonly name: string
  /** The logo's URL, at w92; null when TMDB has none. */
  readonly logo: string | null
}

/** Where to watch a film in Brazil. Every kind is there, empty with no
 * offer of it; a film TMDB has with no entry for Brazil has them all
 * empty and no link. */
export type WatchProviders = {
  /** TMDB's watch page for Brazil. */
  readonly link: string | null
  /** `YYYY-MM-DD`: the day TMDB gave this answer, the cache's (#1175). */
  readonly checkedOn: string
} & { readonly [K in WatchProviderKind]: ReadonlyArray<WatchProvider> }

const priority = (offer: unknown) => {
  const value = field(offer, 'display_priority')
  return typeof value === 'number' ? value : Number.POSITIVE_INFINITY
}

/** TMDB's names that are not what the service calls itself in Brazil
 * (#938): one name per service, so "Disney Plus" on one list and
 * "Disney+" on another read the same. Apple TV+ became Apple TV in 2025,
 * which TMDB lists apart from Apple's store under the same name: on the
 * Casa's list the two are one service (`streamingServicesOf`). */
const SERVICE_NAMES: Readonly<Record<string, string>> = {
  'Disney Plus': 'Disney+',
  'Paramount Plus': 'Paramount+',
  'Star Plus': 'Star+',
  'Apple TV Plus': 'Apple TV',
  'Apple TV+': 'Apple TV',
  'Apple iTunes': 'Apple TV',
  'Claro tv+': 'Claro TV+',
  'Google Play Movies': 'Google Play Filmes',
}

/** The name the service goes by. */
const serviceName = (tmdb: string) => SERVICE_NAMES[tmdb] ?? tmdb

/** Two names of one service: case and spacing aside. */
const nameKey = (name: string) => name.toLowerCase().replace(/\s+/g, '')

/** The first of each name, in the order given. */
const onePerName = <T extends WatchProvider>(
  providers: ReadonlyArray<T>,
): T[] =>
  providers.filter(
    (provider, i) =>
      providers.findIndex((p) => nameKey(p.name) === nameKey(provider.name)) ===
      i,
  )

const providerOf = (offer: unknown): WatchProvider | undefined => {
  const id = field(offer, 'provider_id')
  const name = serviceName(jsonText(field(offer, 'provider_name')))
  if (!Number.isSafeInteger(id) || name === '') return undefined
  const logo = jsonText(field(offer, 'logo_path'))
  return {
    id: id as number,
    name,
    logo: logo.startsWith('/') ? `${LOGOS}${logo}` : null,
  }
}

const offersOf = (country: unknown, kind: WatchProviderKind) =>
  onePerName(
    [...list(field(country, kind))]
      .sort((a, b) => priority(a) - priority(b))
      .map(providerOf)
      .filter((provider) => provider !== undefined),
  )

/** The Brazilian offers of a watch/providers answer, fetched on
 * `checkedOn`. */
export const watchProvidersOf = (
  body: unknown,
  checkedOn: string,
): WatchProviders => {
  const brazil = field(field(body, 'results'), 'BR')
  const link = jsonText(field(brazil, 'link'))
  return {
    link: link.startsWith('https://') ? link : null,
    checkedOn,
    flatrate: offersOf(brazil, 'flatrate'),
    free: offersOf(brazil, 'free'),
    ads: offersOf(brazil, 'ads'),
    rent: offersOf(brazil, 'rent'),
    buy: offersOf(brazil, 'buy'),
  }
}

/** A streaming service of Brazil, as a Casa says it has one (#494). */
export interface StreamingService extends WatchProvider {
  /** TMDB's other ids under the same name (#938), the least common
   * first: one a Casa stored before is this service. */
  readonly aliases: ReadonlyArray<number>
}

const brazilPriority = (offer: unknown) => {
  const value = field(field(offer, 'display_priorities'), 'BR')
  return typeof value === 'number' ? value : priority(offer)
}

/** The services of a `/watch/providers/movie?watch_region=BR` answer, the
 * most common in Brazil first (TMDB's Brazilian display priority), each
 * once: the ids under one name are one service, the most common's id with
 * the others as its aliases. */
export const streamingServicesOf = (
  body: unknown,
): ReadonlyArray<StreamingService> => {
  const all = [...list(field(body, 'results'))]
    .sort((a, b) => brazilPriority(a) - brazilPriority(b))
    .map(providerOf)
    .filter((provider) => provider !== undefined)
    .filter(
      (provider, i, all) => all.findIndex((p) => p.id === provider.id) === i,
    )
  return onePerName(all).map((service) => ({
    ...service,
    aliases: all
      .filter(
        (p) => p.id !== service.id && nameKey(p.name) === nameKey(service.name),
      )
      .map((p) => p.id),
  }))
}

/** The service of `id`, by its own id or an alias. */
export const serviceWithId = <T extends StreamingService>(
  services: ReadonlyArray<T>,
  id: number,
): T | undefined => services.find((s) => s.id === id || s.aliases.includes(id))

/** The ids that are the same service as each of `ids` (#1186): its own id
 * and its aliases, so Apple's store (2) is the Apple TV (350) asked. An id
 * no service has stays as it is. */
export const sameServiceIds = (
  services: ReadonlyArray<StreamingService>,
  ids: ReadonlySet<number>,
): ReadonlySet<number> =>
  new Set(
    [...ids].flatMap((id) => {
      const service = serviceWithId(services, id)
      return service === undefined ? [id] : [id, service.id, ...service.aliases]
    }),
  )

/** All the TMDB ids of the service a Casa stored as `id` (#1696); without
 * TMDB's list of services (`known` null), just `id`. */
export const serviceIds = (
  known: ReadonlyArray<StreamingService> | null,
  id: number,
): ReadonlySet<number> =>
  known === null ? new Set([id]) : sameServiceIds(known, new Set([id]))
