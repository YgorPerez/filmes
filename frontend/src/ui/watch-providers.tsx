import {
  WATCH,
  offerGroups,
  type OfferGroup,
} from '@filmes/finder/watch-offers'
import { WatchFoot } from './watch-foot'
import type { WatchProvider, WatchProviders } from '@filmes/engine'
import { useId } from 'react'
import { ServiceLogo } from './explore-tabs'

// "Onde assistir" (#482): the services that offer the film in Brazil, from TMDB's watch providers (JustWatch's data,
// #478), on the Cartaz's card, the film's sheet and Hoje é este. A row per kind of offer, assinatura, grátis ou com
// anúncios, aluguel and compra, each service by its logo (its name for a screen reader, and written when TMDB has no
// logo); one link out to TMDB's watch page, which sends to JustWatch; and "dados: JustWatch", which its terms ask for
// wherever the data shows, the one notice on a card (#292). TMDB knows the film with no offer in Brazil: one line
// says so. No value (TMDB off or does not know it): nothing.

export function WatchProvidersBlock({
  providers,
}: {
  /** The engine's; absent when TMDB did not answer or does not know the
   * film. */
  providers: WatchProviders | undefined
}) {
  const heading = useId()
  if (providers === undefined) return null
  const groups = offerGroups(providers)
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-1.5">
      <p id={heading} className="text-overline text-fg-2 uppercase">
        {WATCH.title}
      </p>
      {groups.length === 0 ? (
        <p className="text-body-m text-fg-2">{WATCH.none}</p>
      ) : (
        groups.map((group) => <Offers key={group.label} group={group} />)
      )}
      <WatchFoot
        link={groups.length > 0 ? providers.link : null}
        checkedOn={providers.checkedOn}
      />
    </section>
  )
}

/** One kind of offer: its name, then the services' logos. */
function Offers({ group }: { group: OfferGroup }) {
  const label = useId()
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span id={label} className="min-w-[9ch] text-caption text-fg-2">
        {group.label}
      </span>
      <ul aria-labelledby={label} className="flex flex-wrap gap-1.5">
        {group.offers.map((offer) => (
          <li key={offer.id} className="flex">
            <Service offer={offer} />
          </li>
        ))}
      </ul>
    </div>
  )
}

/** A service: its logo, or its name on a pill when TMDB has none; a logo
 * that fails to load is its initials (#938). */
function Service({ offer }: { offer: WatchProvider }) {
  if (offer.logo === null)
    return (
      <span className="inline-flex h-8 items-center rounded-full bg-sunken px-2.25 text-caption text-fg">
        {offer.name}
      </span>
    )
  return <ServiceLogo name={offer.name} logo={offer.logo} labelled />
}
