import type { WatchProvider, WatchProviders } from '@filmes/engine'

export const WATCH = {
  title: 'Onde assistir',
  /** Each group of offers, as the engine's kinds go: `free` and `ads`
   * share one. */
  flatrate: 'assinatura',
  free: 'grátis ou com anúncios',
  rent: 'aluguel',
  buy: 'compra',
  /** TMDB knows the film and has no offer of it in Brazil. */
  none: 'Não achei onde assistir no Brasil.',
  /** The link out to TMDB's watch page, which sends to JustWatch. */
  more: 'ver onde assistir',
  /** For a screen reader: the link opens another site in a new tab. */
  newTab: '(abre em outra aba)',
  /** The day TMDB gave the offers (#1175): "conferido em 8 dez". */
  checked: (day: string) => `conferido em ${day}`,
  /** JustWatch's terms ask for it wherever the data shows. */
  attribution: 'dados: JustWatch',
} as const

// TMDB lists some services under two ids (#938): Apple TV+ and Apple's
// store are one Apple TV. The engine names each service once, under its
// most common id, with the others as `aliases`; a form that toggles TMDB's
// list shows the service under the id the Casa or the Session already
// holds, so saving keeps the id it stored.

type Listed = { id: number; aliases?: readonly number[] }

/** The list, each service under the id `held` has of it. */
export const asHeld = <T extends Listed>(
  services: readonly T[],
  held: ReadonlySet<number>,
): T[] =>
  services.map((service) => {
    if (held.has(service.id)) return service
    const id = service.aliases?.find((alias) => held.has(alias))
    return id === undefined ? service : { ...service, id }
  })

export type ProviderGroup = {
  key: string
  label: string
  offers: readonly WatchProvider[]
}

/** The groups with an offer, free and with ads together, each service
 * once. */
export const providerGroups = (providers: WatchProviders): ProviderGroup[] => {
  const free = [...providers.free, ...providers.ads].filter(
    (offer, i, all) => all.findIndex((o) => o.id === offer.id) === i,
  )
  return [
    { key: 'flatrate', label: WATCH.flatrate, offers: providers.flatrate },
    { key: 'free', label: WATCH.free, offers: free },
    { key: 'rent', label: WATCH.rent, offers: providers.rent },
    { key: 'buy', label: WATCH.buy, offers: providers.buy },
  ].filter((group) => group.offers.length > 0)
}
