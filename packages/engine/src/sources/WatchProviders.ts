// Where to watch a film in Brazil (#478): TMDB's `/movie/<id>/watch/providers`,
// whose data is JustWatch's. Only `results.BR` counts. The offers keep
// TMDB's kinds (`flatrate` is a subscription, `free`, `ads` free with ads,
// `rent`, `buy`), each in TMDB's `display_priority` order. The link is the
// TMDB watch page, which sends to JustWatch: TMDB gives no deep link to
// the provider. JustWatch's terms ask for `JUSTWATCH_ATTRIBUTION` wherever
// this shows, beside TMDB's.

import { field, list, text } from './json.ts'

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
} & { readonly [K in WatchProviderKind]: ReadonlyArray<WatchProvider> }

const priority = (offer: unknown) => {
  const value = field(offer, 'display_priority')
  return typeof value === 'number' ? value : Number.POSITIVE_INFINITY
}

const providerOf = (offer: unknown): WatchProvider | undefined => {
  const id = field(offer, 'provider_id')
  const name = text(field(offer, 'provider_name'))
  if (!Number.isSafeInteger(id) || name === '') return undefined
  const logo = text(field(offer, 'logo_path'))
  return {
    id: id as number,
    name,
    logo: logo.startsWith('/') ? `${LOGOS}${logo}` : null,
  }
}

const offersOf = (country: unknown, kind: WatchProviderKind) =>
  [...list(field(country, kind))]
    .sort((a, b) => priority(a) - priority(b))
    .map(providerOf)
    .filter((provider) => provider !== undefined)

/** The Brazilian offers of a watch/providers answer. */
export const watchProvidersOf = (body: unknown): WatchProviders => {
  const brazil = field(field(body, 'results'), 'BR')
  const link = text(field(brazil, 'link'))
  return {
    link: link.startsWith('https://') ? link : null,
    flatrate: offersOf(brazil, 'flatrate'),
    free: offersOf(brazil, 'free'),
    ads: offersOf(brazil, 'ads'),
    rent: offersOf(brazil, 'rent'),
    buy: offersOf(brazil, 'buy'),
  }
}

/** A streaming service of Brazil, as a Casa says it has one (#494). */
export type StreamingService = WatchProvider

const brazilPriority = (offer: unknown) => {
  const value = field(field(offer, 'display_priorities'), 'BR')
  return typeof value === 'number' ? value : priority(offer)
}

/** The services of a `/watch/providers/movie?watch_region=BR` answer, the
 * most common in Brazil first (TMDB's Brazilian display priority), each
 * once. */
export const streamingServicesOf = (
  body: unknown,
): ReadonlyArray<StreamingService> =>
  [...list(field(body, 'results'))]
    .sort((a, b) => brazilPriority(a) - brazilPriority(b))
    .map(providerOf)
    .filter((provider) => provider !== undefined)
    .filter(
      (provider, i, all) => all.findIndex((p) => p.id === provider.id) === i,
    )
