import type { Release } from '@filmes/engine'
import {
  filmPath,
  releasesPath,
  tmdbFilmUrl,
  type ReleasesOrder,
} from '#/content/releases-address'
import type { ReleasesPage } from '#/platform/releases'
import { shortDate } from './dates'
import { buttonVariants } from './kit/button-variants'
import { FilmCover } from './kit/film-cover'
import { PageHead } from './kit/page-head'
import { Alert } from './kit/status'
import { RELEASES } from './releases.copy'

// The Lançamentos page (#641): what is in Brazil's cinemas (released on
// Today or before) and what is coming, each one grid of posters in the
// order of the dates, the oldest first (#931: the cinemas' weeks ran
// backwards while the coming ones ran forwards, and a week of one film
// was a row of one poster in the wide column). Each poster says its date.
// By Nota prevista (`?ordem=nota`), each section keeps the engine's order.
// A film the Catálogo has leads to its page (#472) and carries the Dono's
// Nota prevista; one it does not shows its date and TMDB's credit.

type Section = 'now' | 'coming'

function ReleaseFace({ item, year }: { item: Release; year: number }) {
  return (
    <>
      <FilmCover
        poster={item.poster}
        title={item.title}
        sizes="(min-width: 900px) 150px, (min-width: 600px) 19vw, 31vw"
        className="w-full"
      />
      <span className="font-display text-meta-strong text-pretty">
        {item.title}
      </span>
      <span className="text-meta text-ink-2">{shortDate(item.date, year)}</span>
      {item.predicted !== null && (
        <span className="text-meta text-ink-2">
          {RELEASES.predicted(item.predicted)}
        </span>
      )}
    </>
  )
}

function ReleaseItem({ item, year }: { item: Release; year: number }) {
  if (item.filmId !== null)
    return (
      <li>
        <a
          href={filmPath(item.filmId)}
          className="flex flex-col gap-2xs text-ink no-underline hover:underline"
        >
          <ReleaseFace item={item} year={year} />
        </a>
      </li>
    )
  return (
    <li className="flex flex-col gap-2xs">
      <ReleaseFace item={item} year={year} />
      <a
        href={tmdbFilmUrl(item.tmdbId)}
        aria-label={RELEASES.tmdbLabel(item.title)}
        className="tap-target self-start text-meta text-ink-2 underline underline-offset-3"
      >
        {RELEASES.tmdb}
      </a>
    </li>
  )
}

const GRID =
  'grid grid-cols-3 gap-x-lg gap-y-xl min-[600px]:grid-cols-5 min-[900px]:grid-cols-6'

function Posters({ items, year }: { items: readonly Release[]; year: number }) {
  return (
    <ul className={GRID}>
      {items.map((item) => (
        <ReleaseItem key={item.tmdbId} item={item} year={year} />
      ))}
    </ul>
  )
}

function ReleaseSection({
  section,
  items,
  year,
}: {
  section: Section
  items: readonly Release[]
  year: number
}) {
  const id = `lancamentos-${section}`
  return (
    <section aria-labelledby={id} className="flex flex-col gap-lg">
      <h2 id={id} className="font-display text-title">
        {RELEASES.sections[section]}
      </h2>
      {items.length === 0 ? (
        <p className="text-ink-2">{RELEASES.empty[section]}</p>
      ) : (
        <Posters items={items} year={year} />
      )}
    </section>
  )
}

function SortLinks({ order }: { order: ReleasesOrder }) {
  return (
    <nav aria-label={RELEASES.sort.label} className="flex flex-wrap gap-sm">
      {(['data', 'nota'] as const).map((value) => (
        <a
          key={value}
          href={releasesPath(value)}
          aria-current={value === order ? 'page' : undefined}
          className={buttonVariants({
            variant: 'option',
            className:
              'aria-[current=page]:border-2 aria-[current=page]:border-ink aria-[current=page]:bg-surface-2',
          })}
        >
          {RELEASES.sort[value]}
        </a>
      ))}
    </nav>
  )
}

function ReleasesBody({
  page,
  order,
}: {
  page: ReleasesPage
  order: ReleasesOrder
}) {
  if (page.items.length === 0 && page.warnings.length > 0)
    return <Alert>{RELEASES.noSource}</Alert>
  const year = Number(page.today.slice(0, 4))
  const now = page.items.filter((item) => item.date <= page.today)
  const coming = page.items.filter((item) => item.date > page.today)
  return (
    <>
      <SortLinks order={order} />
      <ReleaseSection section="now" items={now} year={year} />
      <ReleaseSection section="coming" items={coming} year={year} />
    </>
  )
}

export function Releases({
  page,
  order,
}: {
  page: ReleasesPage | null
  order: ReleasesOrder
}) {
  return (
    <main className="mx-auto flex w-full max-w-page flex-col gap-xl px-2xl py-3xl min-[900px]:max-w-wide">
      <PageHead title={RELEASES.title} lead={RELEASES.lead} />
      {page === null ? (
        <Alert>{RELEASES.failed}</Alert>
      ) : (
        <ReleasesBody page={page} order={order} />
      )}
    </main>
  )
}
