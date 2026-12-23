import { useEffect, useRef, useState } from 'react'
import type { TellFilm } from '@filmes/finder/tell'
import type { FeedbackPage } from '#/platform/sessions'
import { Button } from './ds/button'
import { CHOSEN_PRESSED } from './ds/button-class'
import { cx } from './ds/cx'
import { Icon } from './ds/icons'
import { Poster } from './ds/poster'
import { SessionFilmLookup } from './film-lookup'
import { useSearchCovers } from './film-search'
import { interestText } from './interest'
import { FEEDBACK } from './request-summary'

// What they watched, on Contar como foi (#2958, map #2937 D30): the Cartaz's films as posters, then the ones that left
// it, "Outro filme" and "Não vimos nada". A tap folds the posters into the film chosen, so the stars come right under
// it; Trocar brings them back.

/** "Não vimos nada", as the form posts it. */
export const NOTHING = 'nada'

/** Every film the Session showed: the current shelf, then the ones that
 * left it in a redo (#272). */
export const shelfOf = (page: FeedbackPage) => [
  ...page.recommendation,
  ...page.earlier,
]

/** The film as its poster shows it. */
const coverOf = (page: FeedbackPage, id: string, title?: string): TellFilm =>
  page.covers?.[id] ?? { id, title: title ?? id }

export type FilmPick = {
  /** A film's id, `NOTHING`, or none yet. */
  choice: string | undefined
  /** The posters show: nothing chosen, or Trocar. */
  picking: boolean
  choose: (value: string, title?: string) => void
  change: () => void
  /** A film was chosen since the page opened. */
  touched: boolean
  /** The title of a film the search found, off the shelf. */
  found: string | undefined
}

/** The film chosen on the form, from `first`. */
export function useFilmPick(first: string | undefined): FilmPick {
  const [choice, setChoice] = useState(first)
  const [picking, setPicking] = useState(first === undefined)
  const [touched, setTouched] = useState(false)
  const [found, setFound] = useState<string>()
  return {
    choice,
    picking,
    touched,
    found,
    choose(value, title) {
      setChoice(value)
      setFound(title)
      setPicking(false)
      setTouched(true)
    },
    change: () => setPicking(true),
  }
}

/** One film to tap: the poster, its title, and how much the Dono wanted to
 * see it on the Cartaz. */
function FilmTile({
  film,
  wish,
  chosen,
  choose,
}: {
  film: TellFilm
  wish: number | undefined
  chosen: boolean
  choose: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={chosen}
      onClick={choose}
      className={cx(
        'flex w-full cursor-pointer flex-col gap-1.5 self-start rounded-md border-(length:--border-width-stroke) border-transparent text-left outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink',
        CHOSEN_PRESSED,
      )}
    >
      <Poster
        src={film.poster}
        title={film.title}
        sizes="(min-width: 600px) 130px, 30vw"
        className="w-full"
      />
      <span className="flex flex-col gap-0.5 px-0.5 pb-1">
        <span className="line-clamp-2 text-title-s">{film.title}</span>
        {!!wish && (
          <span className="text-caption font-normal text-fg-2">
            {interestText(wish)}
          </span>
        )}
      </span>
    </button>
  )
}

const GRID =
  'grid grid-cols-3 gap-x-group gap-y-lg min-[600px]:grid-cols-5 list-none'

function FilmGrid({
  page,
  films,
  pick,
}: {
  page: FeedbackPage
  films: readonly { id: string; title: string }[]
  pick: FilmPick
}) {
  return (
    <ul className={GRID}>
      {films.map(({ id, title }) => (
        <li key={id} className="flex">
          <FilmTile
            film={coverOf(page, id, title)}
            wish={page.stars[id]}
            chosen={pick.choice === id}
            choose={() => pick.choose(id)}
          />
        </li>
      ))}
    </ul>
  )
}

/** The films of earlier versions, under their line; open when the film
 * chosen is one of them (#1036, #1452). */
function EarlierFilms({ page, pick }: { page: FeedbackPage; pick: FilmPick }) {
  const [open] = useState(() => page.earlier.some((f) => f.id === pick.choice))
  if (page.earlier.length === 0) return null
  return (
    <details open={open} className="group/earlier">
      <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-sm text-control-m text-fg-2 [&::-webkit-details-marker]:hidden">
        {FEEDBACK.form.earlierFolded(page.earlier.length)}
        <Icon
          name="chevronDown"
          className="size-[18px] transition-[rotate] group-open/earlier:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="pt-sm">
        <FilmGrid page={page} films={page.earlier} pick={pick} />
      </div>
    </details>
  )
}

/** The posters, and the two ways out of them. */
function Posters({ page, pick }: { page: FeedbackPage; pick: FilmPick }) {
  const [searching, setSearching] = useState(false)
  const alone = page.attendees.length === 1
  return (
    <>
      <FilmGrid page={page} films={page.recommendation} pick={pick} />
      <EarlierFilms page={page} pick={pick} />
      <div className="grid grid-cols-2 gap-group">
        <Button
          type="button"
          variant="secondary"
          aria-expanded={searching}
          onClick={() => setSearching((was) => !was)}
        >
          {page.kind === 'show' ? FEEDBACK.show.other : FEEDBACK.form.other}
        </Button>
        <Button
          type="button"
          variant="choice"
          aria-pressed={pick.choice === NOTHING}
          onClick={() => pick.choose(NOTHING)}
        >
          {FEEDBACK.form.nothing(alone)}
        </Button>
      </div>
      {searching && (
        <SessionFilmLookup
          name="busca"
          label={FEEDBACK.form.search}
          answer={null}
          onPick={({ id, label }) => pick.choose(id, label)}
        />
      )}
    </>
  )
}

/** The film chosen, beside its poster, with the way back to the others. */
function ChosenFilm({ page, pick }: { page: FeedbackPage; pick: FilmPick }) {
  const { choice = '', found, change } = pick
  const nothing = choice === NOTHING
  const known = page.covers?.[choice]
  // A film the search found is off the page's posters: its own is asked.
  const covers = useSearchCovers(nothing || known ? [] : [choice])
  const film = coverOf(page, choice, found ?? titleOnShelf(page, choice))
  const poster = film.poster ?? covers[choice] ?? undefined
  const again = useRef<HTMLButtonElement>(null)
  // The poster tapped is gone: the focus goes to the way back to it.
  useEffect(() => {
    if (pick.touched) again.current?.focus()
  }, [pick.touched])
  return (
    <div className="flex items-center gap-lg">
      {!nothing && (
        <Poster
          src={poster}
          title={film.title}
          sizes="96px"
          priority
          className="w-24 shrink-0"
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col items-start gap-sm">
        <p className="text-title-l text-balance font-stretch-condensed">
          {nothing
            ? FEEDBACK.form.nothing(page.attendees.length === 1)
            : film.title}
        </p>
        {!nothing && film.year && (
          <p className="text-body-m text-fg-2">{film.year}</p>
        )}
        <Button ref={again} type="button" variant="secondary" onClick={change}>
          {FEEDBACK.form.change}
        </Button>
      </div>
    </div>
  )
}

const titleOnShelf = (page: FeedbackPage, id: string) =>
  shelfOf(page).find((film) => film.id === id)?.title

/** What they watched: the posters, or the film chosen. The form posts it as
 * `filme`. */
export function FilmChoice({
  page,
  pick,
}: {
  page: FeedbackPage
  pick: FilmPick
}) {
  return (
    <section aria-labelledby="filme" className="flex flex-col gap-group">
      <h2 id="filme" className="text-title-m">
        {FEEDBACK.form.film(page.attendees.length === 1)}
      </h2>
      {pick.choice !== undefined && (
        <input type="hidden" name="filme" value={pick.choice} />
      )}
      {pick.picking ? (
        <Posters page={page} pick={pick} />
      ) : (
        <ChosenFilm page={page} pick={pick} />
      )}
    </section>
  )
}
