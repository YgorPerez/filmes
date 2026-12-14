import { AppLink } from './ds/button'
import { FoldRow } from './ds/fold-row'
import { PERSON_IMPORTS } from './import-status'
import { useState, useId } from 'react'
import { cx } from './ds/cx'
import { initialsOf } from './initials'
import type { WatchProvider, WatchProviders } from '@filmes/engine'
import { dayAndMonth } from './dates'
import { WATCH, providerGroups, type ProviderGroup } from './service-ids'

// How to get the file of each site the Importar reads (IMDb, Simkl,
// Netflix, TV Time): on a Pessoa's import page and on the guest's "Traga
// o seu gosto" of the Link da Sessão (#1490).

/** How to get each site's file, one folded list per site; its first step
 * links to the site's data page (TV Time, closed, has none). `open`: the
 * site a card of the Guia de início named, open from the start (#1512). */
export function ServiceGuides({ open }: { open?: string } = {}) {
  const { other } = PERSON_IMPORTS
  return (
    <ul className="flex flex-col">
      {other.services.map(({ service, href, steps }, index) => (
        <li key={service}>
          <FoldRow
            summary={other.how(service)}
            rule={index > 0}
            open={service === open}
          >
            <ol className="flex list-decimal flex-col gap-2xs pl-3xl text-evidence">
              {steps.map((step, index) => (
                <li key={step}>
                  {index === 0 && href !== null ? (
                    <AppLink
                      href={href}
                      target="_blank"
                      rel="noreferrer"
                      className="underline underline-offset-3"
                    >
                      {step}
                    </AppLink>
                  ) : (
                    step
                  )}
                </li>
              ))}
            </ol>
          </FoldRow>
        </li>
      ))}
    </ul>
  )
}

// A streaming service's logo (#938), wherever a service shows: the Casa's
// Serviços, Só o que temos and Onde assistir. The logo is TMDB's image;
// one TMDB has none for, or that fails to load (a recording's made-up
// path, a blocked request), is the service's initials on surface-2, so a
// toggle never shows a broken image. An image that failed before the page
// hydrated fires no `error` for React: the ref looks at it then. The
// initials are drawn by CSS (`data-initials`), not text: a row's name is
// written beside them, and the labelled one says the name instead.

/** The image failed: complete, with nothing drawn. */
const broken = (image: HTMLImageElement) =>
  image.complete && image.naturalWidth === 0

export function ServiceLogo({
  name,
  logo,
  labelled = false,
  className,
}: {
  name: string
  logo: string | null
  /** Its name is its accessible text: no written name goes beside it. */
  labelled?: boolean
  /** The size, `size-8` by default. */
  className?: string
}) {
  const [failed, setFailed] = useState(false)
  const box = cx('size-8 shrink-0 rounded-case border border-rule', className)
  if (logo === null || failed)
    return (
      <span
        {...(labelled
          ? { role: 'img', 'aria-label': name }
          : { 'aria-hidden': true })}
        data-logo="initials"
        data-initials={initialsOf(name)}
        className={cx(
          box,
          'inline-flex items-center justify-center bg-surface-2 font-display text-avatar leading-none font-semibold text-ink before:content-[attr(data-initials)]',
        )}
      />
    )
  return (
    <img
      ref={(image) => {
        if (image !== null && broken(image)) setFailed(true)
      }}
      src={logo}
      alt={labelled ? name : ''}
      loading="lazy"
      width={32}
      height={32}
      onError={() => setFailed(true)}
      className={cx(box, 'object-cover')}
    />
  )
}

// "Onde assistir" (#482): the services that offer the film in Brazil, from
// TMDB's watch providers (JustWatch's data, #478), on the Cartaz's card,
// the film's sheet and Hoje é este. A row per kind of offer, assinatura,
// grátis ou com anúncios, aluguel and compra, each service by its logo
// (its name for a screen reader, and written when TMDB has no logo); one
// link out to TMDB's watch page, which sends to JustWatch; and "dados:
// JustWatch", which its terms ask for wherever the data shows, the one
// notice on a card (#292). TMDB knows the film with no offer in Brazil:
// one line says so. No value (TMDB off or does not know it): nothing.

export function WatchProvidersBlock({
  providers,
}: {
  /** The engine's; absent when TMDB did not answer or does not know the
   * film. */
  providers: WatchProviders | undefined
}) {
  const heading = useId()
  if (providers === undefined) return null
  const groups = providerGroups(providers)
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
function Offers({ group }: { group: ProviderGroup }) {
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
