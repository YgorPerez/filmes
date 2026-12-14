import { AppLink } from '#/ui/app-link'
import type { WatchProvider, WatchProviders } from '@filmes/engine'
import { useId } from 'react'
import { dayAndMonth } from './dates'
import { SECTION_IDS, SECTION_SCROLL } from './film-sections'
import { ServiceLogo } from './service-logo'
import { WATCH } from './watch-providers.copy'

// "Onde assistir" on the film page (#990), in the design system: the
// services that offer the film in Brazil (#482, TMDB's watch providers,
// JustWatch's data), the kinds of offer side by side, each service by its logo
// with its name under it, so nobody has to know a logo; the link out to
// TMDB's watch page and "dados: JustWatch", which its terms ask for. TMDB
// knows the film with no offer in Brazil: one line says so. Beside the
// attribution, the day TMDB gave the offers (#1175), the cache's. No value
// (TMDB off or does not know it): nothing.

type Group = { key: string; label: string; offers: readonly WatchProvider[] }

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

export function FilmViewWatch({
  providers,
}: {
  /** null or absent: TMDB did not answer or does not know the film. */
  providers: WatchProviders | null | undefined
}) {
  const heading = useId()
  if (providers == null) return null
  const groups = groupsOf(providers)
  return (
    <section
      id={SECTION_IDS.watch}
      aria-labelledby={heading}
      className={`flex flex-col gap-3 ${SECTION_SCROLL}`}
    >
      <h2 id={heading} className="text-title-m">
        {WATCH.title}
      </h2>
      {groups.length === 0 ? (
        <p className="text-body-m text-fg-2">{WATCH.none}</p>
      ) : (
        <div className="flex flex-wrap gap-x-6 gap-y-3">
          {groups.map((group) => (
            <Offers key={group.key} group={group} />
          ))}
        </div>
      )}
      <p className="flex flex-wrap items-center gap-x-3 text-caption text-fg-2">
        {groups.length > 0 && providers.link !== null && (
          <AppLink
            href={providers.link}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center text-control-s text-brand-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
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

function Offers({ group }: { group: Group }) {
  const label = useId()
  return (
    <div className="flex flex-col gap-1.5">
      <p id={label} className="text-caption text-fg-2">
        {group.label}
      </p>
      <ul aria-labelledby={label} className="flex flex-wrap gap-3">
        {group.offers.map((offer) => (
          <li
            key={offer.id}
            className="flex w-16 shrink-0 flex-col items-center gap-1 text-center"
          >
            <ServiceLogo
              name={offer.name}
              logo={offer.logo}
              className="size-12 rounded-md"
            />
            <span className="line-clamp-2 text-caption text-fg">
              {offer.name}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
