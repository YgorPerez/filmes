import { type Kind, FILM_ACTIONS } from './film-declared'
import { SECTION_IDS } from './film-sections'
import { AppLink } from './ds/button'
import { buttonClass } from './ds/button-class'
import { titlePrizes, titleScores } from '@filmes/finder/prizes'
import { TITLE_PAGE } from '@filmes/finder/title-page'
import { type WatchOffers as WatchProviders } from '@filmes/finder/watch-offers'
import { useId, useState } from 'react'
import {
  WATCH,
  offerGroups,
  type OfferGroup,
} from '@filmes/finder/watch-offers'
import { TitlePrizes } from './film-prizes'
import { WatchFoot } from './watch-foot'
import { ServiceLogo } from './explore-tabs'
import type { FilmPage } from '@filmes/engine'
import { titlePath } from '#/content/paths'

/** The same work under its other IMDb id (#3377): the other release, or the original from its page. */
export function OtherRelease({
  page: { otherRelease, kind },
}: {
  page: Pick<FilmPage, 'otherRelease' | 'kind'>
}) {
  return (
    otherRelease && (
      <AppLink
        href={titlePath(otherRelease.id, kind)}
        className={`${buttonClass({ variant: 'quiet' })} -mx-2 self-start`}
      >
        {TITLE_PAGE.otherRelease(otherRelease)}
      </AppLink>
    )
  )
}

/** The film elsewhere: the IMDb, for a film, Letterboxd, and each connected service that brought it. */
export function FilmLinks({
  film,
  kind = 'film',
  services = [],
}: {
  film: string
  kind?: Kind
  /** Its page on the services that brought it to her: "Simkl" (#4197). */
  services?: readonly { readonly name: string; readonly page: string }[]
}) {
  const id = encodeURIComponent(film)
  const links = [
    [FILM_ACTIONS.imdb, `https://www.imdb.com/title/${id}/`] as const,
    ...(kind === 'film'
      ? [
          [
            FILM_ACTIONS.letterboxd,
            `https://letterboxd.com/imdb/${id}/`,
          ] as const,
        ]
      : []),
    ...services.map(({ name, page }) => [name, page] as const),
  ]
  return (
    <ul
      aria-label={FILM_ACTIONS.elsewhere}
      className="-mx-2 flex flex-wrap gap-x-2"
    >
      {links.map(([label, href]) => (
        <li key={href}>
          <AppLink
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClass({ variant: 'quiet' })}
          >
            {label}
            <span className="sr-only"> {FILM_ACTIONS.newTab}</span>
          </AppLink>
        </li>
      ))}
    </ul>
  )
}

// "Onde assistir" on the film page (#990), in the design system: the services that offer the film in Brazil (#482,
// TMDB's watch providers, JustWatch's data), the kinds of offer side by side, each service by its logo with its name
// under it, so nobody has to know a logo; the link out to TMDB's watch page and "dados: JustWatch", which its terms
// ask for. TMDB knows the film with no offer in Brazil: one line says so. Beside the attribution, the day TMDB gave
// the offers (#1175), the cache's. Missing data differs from a confirmed empty list.

export function FilmViewWatch({
  providers,
}: {
  /** null or absent: TMDB did not answer or does not know the film. */
  providers: WatchProviders | null | undefined
}) {
  const heading = useId()
  if (providers == null)
    return (
      <section id={SECTION_IDS.watch} className="flex flex-col gap-2">
        <h2 className="text-title-m">{WATCH.title}</h2>
        <p className="text-body-m text-fg-2">{WATCH.unavailable}</p>
      </section>
    )
  const groups = offerGroups(providers)
  return (
    <section
      id={SECTION_IDS.watch}
      aria-labelledby={heading}
      className="flex flex-col gap-3"
    >
      <h2 id={heading} className="text-title-m">
        {WATCH.title}
      </h2>
      {groups.length === 0 ? (
        <p className="text-body-m text-fg-2">{WATCH.none}</p>
      ) : (
        <div className="flex flex-wrap gap-x-6 gap-y-3">
          {groups.map((group) => (
            <Offers key={group.label} group={group} />
          ))}
        </div>
      )}
      <WatchFoot
        link={groups.length > 0 ? providers.link : null}
        checkedOn={providers.checkedOn}
      />
    </section>
  )
}

function Offers({ group }: { group: OfferGroup }) {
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

export function FilmSynopsis({ page }: { page: FilmPage }) {
  const [expanded, expand] = useState(false)
  if (!page.synopsis) return null
  return (
    <p
      id={SECTION_IDS.synopsis}
      lang={page.synopsisLanguage === 'en' ? 'en' : undefined}
      className="max-w-[65ch] text-body-l text-pretty"
    >
      {!expanded && page.synopsis.length > 300 ? (
        <>
          {page.synopsis.slice(0, 300).replace(/\s+\S*$/, '')}…{' '}
          <button
            type="button"
            className="text-brand-ink underline"
            onClick={() => expand(true)}
          >
            Ler sinopse completa
          </button>
        </>
      ) : (
        page.synopsis
      )}
    </p>
  )
}

/** The prizes and the critics. */
export const FilmPrizes = ({ page }: { page: FilmPage }) => (
  <TitlePrizes prizes={titlePrizes(page)} scores={titleScores(page)} />
)
