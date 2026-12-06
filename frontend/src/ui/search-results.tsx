import type { ReactNode } from 'react'
import type { EntityMatch } from '@filmes/engine'
import type { SearchAnswer } from '#/platform/catalog-search'
import { CATALOG_SEARCH } from './catalog-search.copy'
import { buttonVariants } from './kit/button-variants'
import { FIELD } from './kit/field'
import { PageHead } from './kit/page-head'
import { RowArrow } from './kit/row-arrow'
import { Alert } from './kit/status'
import { filmItem, nameItem, type SearchItem } from './search-items'
import { SEARCH } from './search.copy'
import { FilmTitle } from './kit/film-title'

// `/buscar?q=` (#476), where Enter in the top bar's box leads: the films
// and the directors, writers and actors of the Catálogo that the text
// finds, each a row to its page (`/filme/<id>`, `/nome/<id>`); the genres
// and the series, which have no page, as text. Its own form searches
// again, a plain GET, so the page works before the JavaScript.

export function SearchScreen({ answer }: { answer: SearchAnswer | null }) {
  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-col gap-2xl px-2xl py-3xl max-[480px]:px-lg">
      <PageHead title={SEARCH.title} lead={SEARCH.lead} />
      <form
        method="get"
        action="/buscar"
        role="search"
        aria-label={SEARCH.title}
        className="flex flex-wrap items-end gap-sm"
      >
        <input
          type="search"
          name="q"
          aria-label={SEARCH.label}
          defaultValue={answer?.query}
          required
          autoComplete="off"
          enterKeyHint="search"
          className={`${FIELD} min-w-0 flex-1 basis-[220px]`}
        />
        <button type="submit" className={buttonVariants({ variant: 'commit' })}>
          {SEARCH.submit}
        </button>
      </form>
      <Results answer={answer} />
    </main>
  )
}

function Results({ answer }: { answer: SearchAnswer | null }) {
  if (answer === null) return <p className="text-ink-2">{SEARCH.empty}</p>
  if ('refused' in answer)
    return <Alert>{CATALOG_SEARCH.refusals[answer.refused]}</Alert>
  const { films, people, genres, series } = answer.found
  const { groups } = CATALOG_SEARCH
  if (films.length + people.length + genres.length + series.length === 0)
    return <p role="status">{CATALOG_SEARCH.none}</p>
  return (
    <>
      <p role="status" className="text-meta text-ink-2">
        {SEARCH.results(answer.query)}
      </p>
      <Rows title={groups.films} items={films.map(filmItem)} />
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
    <section aria-label={title} className="flex flex-col gap-sm">
      <h2 className="font-display text-label text-ink-2 uppercase">{title}</h2>
      <ul className="flex flex-col overflow-hidden rounded-card border border-rule bg-surface">
        {children}
      </ul>
    </section>
  )
}

/** Films or names, each a row of 44px or more that leads to its page. */
function Rows({ title, items }: { title: string; items: SearchItem[] }) {
  return (
    <Group title={title} count={items.length}>
      {items.map((item) => (
        <li key={item.key} className="border-rule not-first:border-t">
          <a
            href={item.href}
            className="flex min-h-touch items-center gap-md px-lg py-sm text-ink no-underline hover:bg-surface-2"
          >
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <FilmTitle
                title={item.title}
                year={item.year}
                original={item.original}
                titleClassName="font-semibold"
              />
              {item.meta !== '' && (
                <span className="text-meta text-ink-2">{item.meta}</span>
              )}
            </span>
            <RowArrow />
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
          className="flex flex-col gap-0.5 border-rule px-lg py-sm not-first:border-t"
        >
          <span className="font-semibold">{entity.label}</span>
          <span className="text-meta text-ink-2">
            {CATALOG_SEARCH.films(entity.filmCount)}
          </span>
        </li>
      ))}
    </Group>
  )
}
