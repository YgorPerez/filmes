import { AppLink } from '#/ui/app-link'
import type { WatchProvider, WatchProviders } from '@filmes/engine'
import { useId } from 'react'
import { dayAndMonth } from './dates'
import { WATCH } from './watch-providers.copy'
import { ServiceLogo } from './service-logo'

// "Onde assistir" (#482): the services that offer the film in Brazil, from
// TMDB's watch providers (JustWatch's data, #478), on the Cartaz's card,
// the film's sheet and Hoje é este. A row per kind of offer, assinatura,
// grátis ou com anúncios, aluguel and compra, each service by its logo
// (its name for a screen reader, and written when TMDB has no logo); one
// link out to TMDB's watch page, which sends to JustWatch; and "dados:
// JustWatch", which its terms ask for wherever the data shows, the one
// notice on a card (#292). TMDB knows the film with no offer in Brazil:
// one line says so. No value (TMDB off or does not know it): nothing.

type Group = { key: string; label: string; offers: readonly WatchProvider[] }

/** The groups with an offer, free and with ads together, each service
 * once. */
const groupsOf = (providers: WatchProviders): Group[] => {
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

export function WatchProvidersBlock({
  providers,
}: {
  /** The engine's; absent when TMDB did not answer or does not know the
   * film. */
  providers: WatchProviders | undefined
}) {
  const heading = useId()
  if (providers === undefined) return null
  const groups = groupsOf(providers)
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-xs">
      <p id={heading} className="font-display text-label text-ink-2 uppercase">
        {WATCH.title}
      </p>
      {groups.length === 0 ? (
        <p className="text-meta text-ink-2">{WATCH.none}</p>
      ) : (
        groups.map((group) => <Offers key={group.key} group={group} />)
      )}
      <p className="flex flex-wrap items-center gap-x-sm text-source text-ink-2">
        {groups.length > 0 && providers.link !== null && (
          <AppLink
            href={providers.link}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-touch items-center text-meta text-ink underline"
          >
            {WATCH.more}
            <span className="sr-only"> {WATCH.newTab}</span>
          </AppLink>
        )}
        <span>{WATCH.attribution}</span>
        <span>{WATCH.checked(dayAndMonth(providers.checkedOn))}</span>
      </p>
    </section>
  )
}

/** One kind of offer: its name, then the services' logos. */
function Offers({ group }: { group: Group }) {
  const label = useId()
  return (
    <div className="flex flex-wrap items-center gap-x-sm gap-y-2xs">
      <span id={label} className="min-w-[9ch] text-meta text-ink-2">
        {group.label}
      </span>
      <ul aria-labelledby={label} className="flex flex-wrap gap-xs">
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
      <span className="inline-flex h-8 items-center rounded-pill bg-surface-2 px-2.25 font-display text-chip text-ink">
        {offer.name}
      </span>
    )
  return <ServiceLogo name={offer.name} logo={offer.logo} labelled />
}
