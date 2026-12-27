import { type Kind, FILM_ACTIONS, FILM_PAGE } from './film-declared'
import { SECTION_IDS } from './film-sections'
import { AppLink } from './ds/button'
import { buttonClass } from './ds/button-class'
import { FilmCover } from './ds/film-cover'
import { TITLE_PAGE, type TitleAbout } from '@filmes/finder/title-page'
import { type WatchOffers as WatchProviders } from '@filmes/finder/watch-offers'
import { useId, useState } from 'react'
import {
  WATCH,
  offerGroups,
  type OfferGroup,
} from '@filmes/finder/watch-offers'
import { WatchFoot } from './watch-foot'
import { ServiceLogo } from './explore-tabs'
import type { FilmPage, RelatedFilm } from '@filmes/engine'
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

/** The film elsewhere: its trailer, the IMDb, for a film, Letterboxd, and each connected service that brought it. */
export function FilmLinks({
  film,
  kind = 'film',
  trailer = null,
  services = [],
}: {
  film: string
  kind?: Kind
  trailer?: string | null
  /** Its page on the services that brought it to her: "Simkl" (#4197). */
  services?: readonly { readonly name: string; readonly page: string }[]
}) {
  const id = encodeURIComponent(film)
  const links = [
    ...(trailer ? [[FILM_ACTIONS.trailer, trailer] as const] : []),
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

/** The prizes, the critics, and the films it goes with. */
export function FilmCollectionsAndReviews({
  page,
  related = [],
}: {
  page: FilmPage
  /** The same films as cards, which bring their posters. */
  related?: TitleAbout['related']
}) {
  const posters = new Map(
    related.flatMap(({ films }) => films.map((film) => [film.id, film.poster])),
  ).set(page.id, page.poster ?? undefined)
  return (
    <>
      <Lines
        heading={FILM_PAGE.distinctions}
        lines={[...page.awards, ...page.curatedLists]}
      />
      <Lines heading={FILM_PAGE.critics} lines={page.critics} />
      {page.series.map((series) => (
        <RelatedFilms
          key={series.id}
          heading={FILM_PAGE.series(series.name)}
          films={series.films}
          posters={posters}
        />
      ))}
      {page.tmdbCollection && (
        <RelatedFilms
          heading={FILM_PAGE.tmdbCollection(page.tmdbCollection.name)}
          films={page.tmdbCollection.films}
          posters={posters}
        />
      )}
    </>
  )
}

/** The films of a series or a TMDB collection, in release order, each with
 * its poster. */
function RelatedFilms({
  heading,
  films,
  posters,
}: {
  heading: string
  films: ReadonlyArray<RelatedFilm & { readonly current?: boolean }>
  posters: ReadonlyMap<string, string | undefined>
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="text-title-m">
        {heading}
      </h2>
      <ol className="flex flex-col">
        {films.map((film, n) => {
          const label = `${film.title}${film.year ? ` (${film.year})` : ''}`
          return (
            <li
              key={film.id}
              className="flex items-center gap-3 border-b border-line py-2 last:border-b-0"
            >
              <span className="w-5 shrink-0 text-caption text-fg-2 tabular-nums">
                {n + 1}
              </span>
              <FilmCover
                poster={posters.get(film.id) ?? null}
                title={film.title}
                sizes="40px"
                small
              />
              {film.current ? (
                <span aria-current="page" className="text-control-m">
                  {label}
                </span>
              ) : (
                <AppLink
                  href={titlePath(film.id, 'film')}
                  className="flex min-h-11 flex-1 items-center text-body-m text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
                >
                  {label}
                </AppLink>
              )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}

/** Awards and curated lists, or the critics' score; nothing when the film has none. */
function Lines({
  heading,
  lines,
}: {
  heading: string
  lines: readonly string[]
}) {
  const id = useId()
  if (lines.length === 0) return null
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="text-title-m">
        {heading}
      </h2>
      <ul className="flex flex-col gap-1 text-body-m">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </section>
  )
}
