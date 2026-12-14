import { AppLink } from '#/ui/app-link'
import type { Release } from '@filmes/engine'
import {
  filmPath,
  RELEASES_PATH,
  tmdbFilmUrl,
  type ReleasesSearch,
} from '#/content/releases-address'
import type { ReleasesPage } from '#/platform/releases'
import { shortDate } from './dates'
import { buttonClass } from './ds/button-class'
import { EmptyState } from './ds/empty-state'
import { PosterCard } from './ds/poster-card'
import { RELEASES } from './releases.copy'
import { ReleasesFilters } from './releases-filters'
import { ExploreTabs } from './explore-tabs'

// The Lançamentos page (#641): what is in Brazil's cinemas (released on
// Today or before) and what is coming, each one grid of posters in the
// order of the dates, the oldest first (#931: the cinemas' weeks ran
// backwards while the coming ones ran forwards, and a week of one film
// was a row of one poster in the wide column). Each card says its date
// where the year goes. By Nota prevista (`?ordem=nota`), each section keeps
// the engine's order. A film the Catálogo has leads to its page (#472)
// and carries the Dono's Nota prevista in the aisle light; one it does not
// is a card with no link and TMDB's credit under it. Redrawn on the design
// system's poster cards in #992. Over the sections, the filter row of
// #1543 with the order in its Ordenar button; a line says how many films
// outside the Catálogo a filter about her left out.

type Section = 'now' | 'coming'

/** The same width as the Galeria's cards, for the `srcset`. */
const GRID =
  'grid grid-cols-3 gap-x-3 gap-y-5 min-[600px]:grid-cols-5 min-[900px]:grid-cols-6'

function ReleaseItem({
  item,
  year,
  first,
}: {
  item: Release
  year: number
  first: boolean
}) {
  const card = (
    <PosterCard
      film={{
        title: item.title,
        posterUrl: item.poster,
        predicted: item.predicted,
        confidence: item.confidence,
      }}
      facts={shortDate(item.date, year)}
      href={item.filmId === null ? undefined : filmPath(item.filmId)}
      priority={first}
    />
  )
  if (item.filmId !== null) return <li>{card}</li>
  return (
    <li className="flex flex-col">
      {card}
      <AppLink
        href={tmdbFilmUrl(item.tmdbId)}
        aria-label={RELEASES.tmdbLabel(item.title)}
        className="inline-flex min-h-11 items-center self-start font-ui text-caption text-brand-ink underline underline-offset-4"
      >
        {RELEASES.tmdb}
      </AppLink>
    </li>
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
    <section aria-labelledby={id} className="flex flex-col gap-3 font-ui">
      <div className="flex items-baseline gap-2">
        <h2 id={id} className="text-title-m text-fg">
          {RELEASES.sections[section]}
        </h2>
        {items.length > 0 && (
          <span className="text-caption text-fg-2 tabular-nums">
            {RELEASES.count(items.length)}
          </span>
        )}
      </div>
      {items.length === 0 ? (
        <p className="text-body-m text-fg-2">{RELEASES.empty[section]}</p>
      ) : (
        <ul className={GRID}>
          {items.map((item, i) => (
            <ReleaseItem
              key={item.tmdbId}
              item={item}
              year={year}
              first={section === 'now' && i < 3}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

/** Whether the query turns a filter on; the order is none. */
const filtered = (search: ReleasesSearch) =>
  Object.keys(search).some((key) => key !== 'ordem')

function ReleasesBody({
  page,
  search,
  go,
}: {
  page: ReleasesPage
  search: ReleasesSearch
  go?: (next: ReleasesSearch) => void
}) {
  if (page.items.length === 0 && page.warnings.length > 0)
    return (
      <div role="alert">
        <EmptyState icon="alert" title={RELEASES.noSourceTitle}>
          {RELEASES.noSource}
        </EmptyState>
      </div>
    )
  const year = Number(page.today.slice(0, 4))
  const now = page.items.filter((item) => item.date <= page.today)
  const coming = page.items.filter((item) => item.date > page.today)
  return (
    <>
      <ReleasesFilters page={page} search={search} go={go} />
      {page.outside !== undefined && page.outside > 0 && (
        <p role="status" className="text-caption text-fg-2">
          {RELEASES.outside(page.outside)}
        </p>
      )}
      {page.items.length === 0 && filtered(search) ? (
        <FilteredEmpty search={search} go={go} />
      ) : (
        <>
          <ReleaseSection section="now" items={now} year={year} />
          <ReleaseSection section="coming" items={coming} year={year} />
        </>
      )}
    </>
  )
}

/** No film passed the filters: "Tirar os filtros" keeps the order. */
function FilteredEmpty({
  search,
  go,
}: {
  search: ReleasesSearch
  go?: (next: ReleasesSearch) => void
}) {
  return (
    <EmptyState
      icon="filter"
      title={RELEASES.filteredEmpty}
      action={
        <AppLink
          href={
            search.ordem === undefined
              ? RELEASES_PATH
              : `${RELEASES_PATH}?ordem=nota`
          }
          onClick={
            go &&
            ((event) => {
              event.preventDefault()
              go(search.ordem === undefined ? {} : { ordem: search.ordem })
            })
          }
          className={buttonClass({ variant: 'secondary' })}
        >
          {RELEASES.clearFilters}
        </AppLink>
      }
    >
      {RELEASES.filteredEmptyHint}
    </EmptyState>
  )
}

export function Releases({
  page,
  search = {},
  onSearch,
  arrivals = false,
}: {
  page: ReleasesPage | null
  /** The order and the filters of the address (#1543). */
  search?: ReleasesSearch
  /** With the JavaScript, goes to the page of `next` in place. */
  onSearch?: (next: ReleasesSearch) => void
  /** Explorar's Chegou tab: one of her Casas has Serviços (#1478). */
  arrivals?: boolean
}) {
  return (
    <div className="bg-canvas font-ui text-fg">
      <main className="mx-auto flex w-full max-w-page flex-col gap-6 px-4 pt-2 pb-10 min-[900px]:max-w-wide min-[900px]:pt-6">
        <div className="flex flex-col gap-3">
          <ExploreTabs current="releases" arrivals={arrivals} />
          <p className="max-w-[60ch] text-body-m text-pretty text-fg-2">
            {RELEASES.lead}
          </p>
        </div>
        {page === null ? (
          <div role="alert">
            <EmptyState icon="alert" title={RELEASES.failed}>
              {RELEASES.failedHint}
            </EmptyState>
          </div>
        ) : (
          <ReleasesBody page={page} search={search} go={onSearch} />
        )}
      </main>
    </div>
  )
}
