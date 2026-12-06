import { useId } from 'react'
import { filmPath } from '#/content/releases-address'
import type { HomeShelves, ShelfFilm, ShelfView } from '#/platform/shelves'
import { FilmCover } from './kit/film-cover'
import { SHELVES } from './shelves.copy'

// The home's Prateleiras (#654), under the counter: one titled row of
// tapes per shelf of the engine (#653), each tape a link to the film's
// page (#472). A row scrolls sideways (a swipe, the wheel, or Tab through
// its links); it holds the 12 films the engine gives, never more. A Dono
// with few Notas, or with no shelf, gets nothing here.

/** The width of a tape on the row: three and a bit on a phone. */
const TAPE = 'w-28 shrink-0 snap-start min-[600px]:w-32'

function ShelfTape({ film }: { film: ShelfFilm }) {
  return (
    <li className={TAPE}>
      <a
        href={filmPath(film.id)}
        className="flex flex-col gap-2xs text-ink no-underline hover:underline"
      >
        <FilmCover
          poster={film.poster}
          title={film.title}
          sizes="(min-width: 600px) 128px, 112px"
          className="w-full"
        />
        <span className="font-display text-meta-strong text-pretty">
          {film.title}
        </span>
        {film.year !== null && (
          <span className="text-meta text-ink-2">{film.year}</span>
        )}
      </a>
    </li>
  )
}

const ROW =
  '-mx-2xl flex snap-x scroll-px-2xl gap-md overflow-x-auto px-2xl pb-sm [scrollbar-width:thin]'

function ShelfRow({ shelf }: { shelf: ShelfView }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-md">
      <h2 id={id} className="font-display text-title">
        {shelf.title}
      </h2>
      <ul className={ROW}>
        {shelf.films.map((film) => (
          <ShelfTape key={film.id} film={film} />
        ))}
      </ul>
    </section>
  )
}

/** Her shelves, one row each; nothing when hidden or empty. */
export function Shelves({ shelves }: { shelves: HomeShelves }) {
  if (shelves.hidden || shelves.shelves.length === 0) return null
  return (
    <div className="flex flex-col gap-2xl">
      {shelves.shelves.map((shelf) => (
        <ShelfRow key={`${shelf.key}-${shelf.title}`} shelf={shelf} />
      ))}
    </div>
  )
}

/** While the engine ranks them: a row of empty tapes and a quiet line. */
export function ShelvesLoading() {
  return (
    <div className="flex flex-col gap-md">
      <p role="status" className="text-meta text-ink-2">
        {SHELVES.loading}
      </p>
      <div aria-hidden="true" className="flex gap-md overflow-hidden">
        {[0, 1, 2, 3, 4].map((n) => (
          <div
            key={n}
            className={`${TAPE} aspect-[2/3] animate-pulse rounded-case bg-surface-2`}
          />
        ))}
      </div>
    </div>
  )
}
