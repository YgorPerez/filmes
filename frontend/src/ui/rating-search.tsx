import type { FilmMatch } from '@filmes/engine'
import { useEffect, useRef, useState } from 'react'
import { RATINGS_PATH } from '#/content/paths'
import type { SearchAnswer } from '#/platform/catalog-search'
import { CATALOG_SEARCH } from './catalog-search.copy'
import { CatalogSearch } from './film-lookup'
import { filmOptions } from './search-items'
import { CatalogCombobox } from './catalog-combobox'
import { useHydrated } from './kit/mutation-submit'
import { searchFilms } from './kit/film-search'
import { useSearchCovers } from './kit/search-covers'
import { RatingDisc } from './person-marks'
import { RatingScale } from './rating-scale'
import { RATINGS } from './ratings.copy'
import { filmItem, foundTitle } from './search-items'
import { SearchResultRow } from './search-result-row'

// Dar notas's Catálogo search (#923): with the JavaScript, the Catálogo
// combobox (#924), each film with her Nota; the film picked opens the 1–10
// scale under the field: a tap puts the Nota in the draft, with no reload,
// so the page stays where she was, and the field takes the focus back.
// Before it, the GET form whose pick opens the film on the card
// (`?filme=`).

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

type LiveSearchProps = {
  initial: SearchAnswer | null
  given: Readonly<Record<string, number>>
  pending: Readonly<Record<string, number>>
  onRate: (film: SearchedFilm, rating: number) => void
  loadRatings?: LoadRatings
}

function LiveSearch({
  initial,
  given,
  pending,
  onRate,
  loadRatings,
}: LiveSearchProps) {
  const [shown, setShown] = useState<readonly string[]>(() =>
    initial && 'found' in initial ? initial.found.films.map((f) => f.id) : [],
  )
  const rated = useRated(loadRatings, given, shown)
  const [picked, setPicked] = useState<FilmMatch | null>(null)
  const field = useRef<HTMLInputElement>(null)
  return (
    <section
      aria-labelledby="buscar-notas"
      className="flex flex-col gap-md"
      id="buscar-catalogo"
    >
      <h2 id="buscar-notas" className="font-display text-step-title-small">
        {CATALOG_SEARCH.title}
      </h2>
      <CatalogCombobox
        label={RATINGS.searchLabel}
        hint={RATINGS.searchLead}
        name="buscar"
        initial={initial}
        inputRef={field}
        // The field keeps the text: the list opens again on it, each film
        // with the Nota just given (#924).
        keep
        search={searchFilms}
        optionsOf={(answer) =>
          filmOptions(answer).map((option) => ({
            ...option,
            aside: ratingText(pending[option.key], rated[option.key]),
          }))
        }
        onAnswer={(answer) =>
          setShown(
            answer && 'found' in answer
              ? answer.found.films.map((f) => f.id)
              : [],
          )
        }
        onPick={setPicked}
      />
      {picked && (
        <PickedFilm
          film={picked}
          rated={rated[picked.id]}
          pending={pending[picked.id]}
          onRate={(rating) => {
            onRate(
              {
                id: picked.id,
                title: foundTitle(picked).title,
                year: picked.year,
              },
              rating,
            )
            setPicked(null)
            requestAnimationFrame(() => field.current?.focus())
          }}
        />
      )}
    </section>
  )
}

/** Her Nota of a film found: in the draft, or written; none. */
const ratingText = (pending: number | undefined, rated: number | undefined) =>
  pending !== undefined
    ? RATINGS.pendingRating(pending)
    : rated === undefined
      ? undefined
      : RATINGS.yourRating(rated)

/** The film she picked: its row and the 1–10 scale under it. */
function PickedFilm({
  film,
  rated,
  pending,
  onRate,
}: {
  film: FilmMatch
  rated: number | undefined
  pending: number | undefined
  onRate: (rating: number) => void
}) {
  const { title } = foundTitle(film)
  const label = film.year === null ? title : `${title} (${film.year})`
  const covers = useSearchCovers([film.id])
  return (
    <div className="flex flex-col gap-sm rounded-card border border-rule bg-surface p-lg">
      <div className="flex items-center gap-md">
        {pending !== undefined && <RatingDisc>{pending}</RatingDisc>}
        <SearchResultRow
          item={filmItem(film)}
          poster={covers[film.id] ?? null}
          aside={ratingText(pending, rated)}
        />
      </div>
      <RatingScale
        label={RATINGS.scaleOf(label)}
        value={pending ?? rated ?? null}
        onRate={onRate}
      />
    </div>
  )
}
