import type { ReactNode } from 'react'
import type { EntityMatch } from '@filmes/engine'
import type { SearchAnswer } from '#/platform/catalog-search'
import { CATALOG_SEARCH } from './catalog-search.copy'
import { Button } from './ds/button'
import { EmptyState } from './ds/empty-state'
import { TextField } from './ds/field'
import { Icon } from './ds/icons'
import { PageHeader } from './ds/page-header'
import { Poster } from './ds/poster'
import { useSearchCovers } from './kit/search-covers'
import {
  filmItem,
  nameItem,
  showItem,
  showsFirst,
  type SearchItem,
} from './search-items'
import { SEARCH } from './search.copy'
import { BACK_TO_EXPLORE } from './tab-landings.copy'

// `/buscar?q=` (#476), where Enter in Explorar's box leads: the films, the
// Séries de TV (`/serie/<id>`, #1042) and the directors, writers and actors of the Catálogo that the text finds,
// each a row to its page (`/filme/<id>`, `/nome/<id>`); the genres and the
// series, which have no page, as text. Its own form searches again, a
// plain GET, so the page works before the JavaScript. Redrawn on the
// design system in #992: the search field at the top, then one list per
// kind, each film with its small poster, the whole row a link.

export function SearchScreen({ answer }: { answer: SearchAnswer | null }) {
  return (
    <div className="bg-canvas font-ui text-fg">
      <main className="mx-auto flex w-full max-w-page flex-col gap-6 px-4 pt-2 pb-10 min-[900px]:pt-6">
        <PageHeader title={SEARCH.title} back={BACK_TO_EXPLORE} />
        <form
          method="get"
          action="/buscar"
          role="search"
          aria-label={SEARCH.title}
          className="flex items-end gap-2"
        >
          <div className="min-w-0 flex-1">
            <TextField
              type="search"
              name="q"
              label={SEARCH.label}
              hideLabel
              icon="search"
              placeholder={SEARCH.fieldPlaceholder}
              defaultValue={answer?.query}
              required
              autoComplete="off"
              enterKeyHint="search"
            />
          </div>
          <Button type="submit" className="min-h-12">
            {SEARCH.submit}
          </Button>
        </form>
        <Results answer={answer} />
      </main>
    </div>
  )
}

function Results({ answer }: { answer: SearchAnswer | null }) {
  if (answer === null)
    return (
      <EmptyState icon="search" title={SEARCH.emptyTitle}>
        {SEARCH.empty}
      </EmptyState>
    )
  if ('refused' in answer)
    return (
      <p
        role="alert"
        className="rounded-md border border-line bg-raised px-4 py-3 text-body-m"
      >
        {CATALOG_SEARCH.refusals[answer.refused]}
      </p>
    )
  const { films, shows, people, genres, series } = answer.found
  const { groups } = CATALOG_SEARCH
  if (
    films.length +
      shows.length +
      people.length +
      genres.length +
      series.length ===
    0
  )
    return (
      <div role="status">
        <EmptyState icon="search" title={CATALOG_SEARCH.none}>
          {SEARCH.noneHint}
        </EmptyState>
      </div>
    )
  return (
    <>
      <p role="status" className="sr-only">
        {SEARCH.results(answer.query)}
      </p>
      {showsFirst(answer.found) ? (
        <>
          <Rows title={groups.shows} items={shows.map(showItem)} />
          <Rows title={groups.films} items={films.map(filmItem)} />
        </>
      ) : (
        <>
          <Rows title={groups.films} items={films.map(filmItem)} />
          <Rows title={groups.shows} items={shows.map(showItem)} />
        </>
      )}
      <Rows title={groups.people} items={people.map(nameItem)} />
      <Labels title={groups.genres} entities={genres} />
      <Labels title={groups.series} entities={series} />
    </>
  )
}

/** A kind's section, with its heading; none when it found nothing. */
function Group({
  title,
  count,
  children,
}: {
  title: string
  count: number
  children: ReactNode
}) {
  if (count === 0) return null
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h2 className="px-1 text-overline text-fg-2 uppercase">{title}</h2>
      <ul className="overflow-hidden rounded-md border border-line bg-raised">
        {children}
      </ul>
    </section>
  )
}

/** Films or names, each a row of 56px or more that leads to its page. */
function Rows({ title, items }: { title: string; items: SearchItem[] }) {
  const covers = useSearchCovers(
    items.filter((item) => item.film).map((item) => item.key),
  )
  return (
    <Group title={title} count={items.length}>
      {items.map((item) => (
        <li key={item.key} className="not-first:border-t not-first:border-line">
          <a
            href={item.href}
            className="flex min-h-14 items-center gap-3 px-4 py-2 text-fg no-underline transition-colors duration-(--duration-state) hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink"
          >
            {item.film && (
              <Poster
                src={covers[item.key] ?? null}
                title={item.title}
                sizes="40px"
                className="w-10 shrink-0 rounded-xs"
              />
            )}
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-title-s font-stretch-semi-condensed">
                {item.year === null
                  ? item.title
                  : `${item.title} (${item.year})`}
              </span>
              {item.original && (
                <span className="text-caption text-fg-2 italic">
                  {item.original}
                </span>
              )}
              {item.meta !== '' && (
                <span className="text-caption text-fg-2">{item.meta}</span>
              )}
            </span>
            <Icon
              name="chevronRight"
              size={20}
              className="shrink-0 text-fg-2"
            />
          </a>
        </li>
      ))}
    </Group>
  )
}

/** Genres and series: no page of their own, so text with its films. */
function Labels({
  title,
  entities,
}: {
  title: string
  entities: readonly EntityMatch[]
}) {
  return (
    <Group title={title} count={entities.length}>
      {entities.map((entity) => (
        <li
          key={entity.id}
          className="flex min-h-14 flex-col justify-center px-4 py-2 not-first:border-t not-first:border-line"
        >
          <span className="text-title-s">{entity.label}</span>
          <span className="text-caption text-fg-2">
            {CATALOG_SEARCH.films(entity.filmCount)}
          </span>
        </li>
      ))}
    </Group>
  )
}
