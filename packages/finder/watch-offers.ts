// Onde assistir (#482): the offers TMDB gives for Brazil, in groups, and their
// words, the same on the site, the phone and the TV. Apart from
// `title-page.ts`, which brings the whole page.

import { dayAndMonth } from './dates.ts'

/** One service that offers the title: TMDB's id, its name, its logo. */
export type WatchOffer = {
  readonly id: number
  readonly name: string
  readonly logo: string | null
}

/** Onde assistir in Brazil, by kind of offer, empty with none of it. */
export type WatchOffers = {
  /** TMDB's watch page for Brazil. */
  readonly link: string | null
  /** `YYYY-MM-DD`, the day TMDB answered. */
  readonly checkedOn: string
  readonly flatrate: readonly WatchOffer[]
  readonly free: readonly WatchOffer[]
  readonly ads: readonly WatchOffer[]
  readonly rent: readonly WatchOffer[]
  readonly buy: readonly WatchOffer[]
}

export const WATCH = {
  title: 'Onde assistir',
  /** TMDB knows the title and has no offer of it in Brazil. */
  none: 'Não achei onde assistir no Brasil.',
  unavailable: 'Ofertas indisponíveis agora.',
  /** The link out to TMDB's watch page, which sends to JustWatch. */
  more: 'Ver onde assistir',
  /** For a screen reader: the link opens another site in a new tab. */
  newTab: '(abre em outra aba)',
  /** The day TMDB answered (#1175), `YYYY-MM-DD`: "conferido em 8 dez". */
  checked: (iso: string) => `conferido em ${dayAndMonth(iso)}`,
  /** JustWatch's terms ask for it wherever the data shows. */
  attribution: 'dados: JustWatch',
} as const

/** The kinds of offer, in the order the page shows them, and their words. */
const OFFER_GROUPS = [
  { label: 'assinatura', kinds: ['flatrate'] },
  { label: 'grátis ou com anúncios', kinds: ['free', 'ads'] },
  { label: 'aluguel', kinds: ['rent'] },
  { label: 'compra', kinds: ['buy'] },
] as const

/** The offers grouped as Onde assistir shows them, each service once per
 * group, the empty groups left out. */
export function offerGroups(watch: WatchOffers) {
  return OFFER_GROUPS.flatMap(({ label, kinds }) => {
    const seen = new Set<number>()
    const offers = kinds
      .flatMap((kind) => watch[kind])
      .filter((offer) => !seen.has(offer.id) && seen.add(offer.id))
    return offers.length ? [{ label, offers }] : []
  })
}

export type OfferGroup = ReturnType<typeof offerGroups>[number]
