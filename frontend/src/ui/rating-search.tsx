import type { FilmMatch } from '@filmes/engine'
import { useEffect, useRef, useState } from 'react'
import { RATINGS_PATH } from '#/content/paths'
import type { SearchAnswer } from '#/platform/catalog-search'
import { CATALOG_SEARCH } from './catalog-search.copy'
import { CatalogSearch } from './film-lookup'
import { FIELD } from './kit/field'
import { useHydrated } from './kit/fetch-form'
import { searchFilms } from './kit/film-search'
import { FilmTitle } from './kit/film-title'
import { useLiveSearch } from './kit/live-search'
import { Alert } from './kit/status'
import { Meta } from './person-parts'
import { RatingDisc } from './person-marks'
import { RatingScale } from './rating-scale'
import { RATINGS } from './ratings.copy'
import { foundTitle } from './search-items'
import { Button } from './shadcn/button'

// Dar notas's Catálogo search (#923): with the JavaScript, it searches as
// she types, the films right under the field, and each opens the 1–10
// scale in its own row: a tap puts the Nota in the draft, with no reload,
// so the page stays where she was. Before it, the GET form whose pick
// opens the film on the card (`?filme=`).

/** A film of the results, as the draft keeps it. */
export type SearchedFilm = {
  readonly id: string
  readonly title: string
  readonly year: number | null
}

/** Her Notas of some films, 1 to 10: the route's server function; none in
 * the tests and the stories that leave the server alone. */
export type LoadRatings = (
  ids: readonly string[],
) => Promise<Readonly<Record<string, number>>>

/** The address a result's pick opens before the JavaScript: the film on
 * the card, with the search kept. */
const pickIn = (search: SearchAnswer | null) => (id: string) => {
  const params = new URLSearchParams({ filme: id })
  if (search) params.set('buscar', search.query)
  return `${RATINGS_PATH}?${params.toString()}`
}

/** Her Notas of the films found, asked once per film as they come up. */
function useRated(
  loadRatings: LoadRatings | undefined,
  given: Readonly<Record<string, number>>,
  ids: readonly string[],
) {
  const [rated, setRated] = useState<Record<string, number>>({})
  const [asked] = useState(() => new Set(Object.keys(given)))
  const shown = ids.join(' ')
  useEffect(() => {
    if (!loadRatings) return
    const fresh = shown.split(' ').filter((id) => id !== '' && !asked.has(id))
    if (fresh.length === 0) return
    for (const id of fresh) asked.add(id)
    loadRatings(fresh).then(
      (found) => setRated((all) => ({ ...all, ...found })),
      () => undefined,
    )
  }, [loadRatings, shown, asked])
  return { ...given, ...rated }
}

export function RatingSearch({
  initial,
  rated: given,
  pending,
  onRate,
  loadRatings,
}: {
  /** What the page's `?buscar=` found. */
  initial: SearchAnswer | null
  /** Her Notas of the films the page found already. */
  rated: Readonly<Record<string, number>>
  /** The Notas of the draft, by film. */
  pending: Readonly<Record<string, number>>
  /** A tap on the scale of a film found. */
  onRate: (film: SearchedFilm, rating: number) => void
  loadRatings?: LoadRatings
}) {
  const live = useHydrated()
  if (!live)
    return (
      <CatalogSearch
        action={RATINGS_PATH}
        scope="films"
        answer={initial}
        pick={pickIn(initial)}
        pickAs={{
          text: RATINGS.pick,
          label: RATINGS.pickLabel,
          card: {
            directedBy: RATINGS.directedBy,
            rated: (id) => given[id],
            ratedText: RATINGS.yourRating,
            change: { text: RATINGS.change, label: RATINGS.changeLabel },
          },
        }}
        lead={RATINGS.searchLead}
      />
    )
  return (
    <LiveSearch
      initial={initial}
      given={given}
      pending={pending}
      onRate={onRate}
      loadRatings={loadRatings}
    />
  )
}

function LiveSearch({
  initial,
  given,
  pending,
  onRate,
  loadRatings,
}: {
  initial: SearchAnswer | null
  given: Readonly<Record<string, number>>
  pending: Readonly<Record<string, number>>
  onRate: (film: SearchedFilm, rating: number) => void
  loadRatings?: LoadRatings
}) {
  const { query, setQuery, answer, searching } = useLiveSearch(
    true,
    initial?.query ?? '',
    initial,
    searchFilms,
  )
  const films = answer && 'found' in answer ? answer.found.films : []
  const rated = useRated(
    loadRatings,
    given,
    films.map((f) => f.id),
  )
  return (
    <section
      aria-labelledby="buscar-notas"
      className="flex flex-col gap-md"
      id="buscar-catalogo"
    >
      <h2 id="buscar-notas" className="font-display text-step-title-small">
        {CATALOG_SEARCH.title}
      </h2>
      <form
        role="search"
        aria-label={CATALOG_SEARCH.title}
        onSubmit={(event) => event.preventDefault()}
      >
        <label className="flex flex-col gap-xs">
          <span className="font-display text-field-label">
            {CATALOG_SEARCH.label}{' '}
            <span className="font-body font-normal text-ink-2">
              {RATINGS.searchLead}
            </span>
          </span>
          <input
            type="search"
            name="buscar"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            autoComplete="off"
            enterKeyHint="search"
            className={`${FIELD} w-full`}
          />
        </label>
      </form>
      <Results
        answer={answer}
        searching={searching}
        rated={rated}
        pending={pending}
        onRate={onRate}
      />
    </section>
  )
}

function Results({
  answer,
  searching,
  rated,
  pending,
  onRate,
}: {
  answer: SearchAnswer | null
  searching: boolean
  rated: Readonly<Record<string, number>>
  pending: Readonly<Record<string, number>>
  onRate: (film: SearchedFilm, rating: number) => void
}) {
  const [open, setOpen] = useState<string | null>(null)
  if (searching)
    return (
      <p role="status" className="text-meta text-ink-2">
        {CATALOG_SEARCH.searching}
      </p>
    )
  if (answer === null) return null
  if ('refused' in answer)
    return <Alert>{CATALOG_SEARCH.refusals[answer.refused]}</Alert>
  const { films } = answer.found
  return (
    <div className="flex flex-col gap-xs">
      <p role="status" className="text-meta text-ink-2">
        {films.length === 0
          ? CATALOG_SEARCH.none
          : CATALOG_SEARCH.results(answer.query)}
      </p>
      <ul className="flex flex-col">
        {films.map((film) => (
          <ResultRow
            key={film.id}
            film={film}
            rated={rated[film.id]}
            pending={pending[film.id]}
            open={open === film.id}
            onOpen={() => setOpen(open === film.id ? null : film.id)}
            onRate={(rating) => {
              onRate(
                {
                  id: film.id,
                  title: foundTitle(film).title,
                  year: film.year,
                },
                rating,
              )
              setOpen(null)
            }}
          />
        ))}
      </ul>
    </div>
  )
}

/** A film found: its title, the directors and her Nota (written, or in
 * the draft); "Dar nota" or "Mudar" opens the scale under it. */
function ResultRow({
  film,
  rated,
  pending,
  open,
  onOpen,
  onRate,
}: {
  film: FilmMatch
  rated: number | undefined
  pending: number | undefined
  open: boolean
  onOpen: () => void
  onRate: (rating: number) => void
}) {
  const button = useRef<HTMLButtonElement>(null)
  const { title } = foundTitle(film)
  const label = film.year === null ? title : `${title} (${film.year})`
  const shown = pending ?? rated
  return (
    <li className="flex flex-col gap-sm border-rule py-sm not-first:border-t">
      <div className="flex items-center gap-md">
        {pending !== undefined && <RatingDisc>{pending}</RatingDisc>}
        <span className="flex min-w-0 flex-1 flex-col">
          <FilmTitle
            {...foundTitle(film)}
            year={film.year}
            titleClassName="font-semibold"
          />
          <Meta
            parts={[
              film.directors.length > 0
                ? RATINGS.directedBy(film.directors)
                : null,
              pending !== undefined
                ? RATINGS.pendingRating(pending)
                : rated === undefined
                  ? null
                  : RATINGS.yourRating(rated),
            ]}
          />
        </span>
        <Button
          ref={button}
          type="button"
          variant="option"
          className="shrink-0"
          aria-expanded={open}
          aria-label={
            shown === undefined
              ? RATINGS.pickLabel(label)
              : RATINGS.changeLabel(label)
          }
          onClick={onOpen}
        >
          {shown === undefined ? RATINGS.pick : RATINGS.change}
        </Button>
      </div>
      {open && (
        <RatingScale
          label={RATINGS.scaleOf(label)}
          value={shown ?? null}
          onRate={(rating) => {
            onRate(rating)
            requestAnimationFrame(() => button.current?.focus())
          }}
        />
      )}
    </li>
  )
}
