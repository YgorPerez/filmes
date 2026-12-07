import { useId } from 'react'
import { filmPath } from '#/content/releases-address'
import type { HomeShelves, ShelfFilm, ShelfView } from '#/platform/shelves'
import { PosterCard, PosterCardSkeleton } from './ds/poster-card'
import { SHELVES } from './shelves.copy'

// The home's Prateleiras (#654), under the counter: one titled row of
// poster cards (DESIGN.md, #991) per shelf of the engine (#653), each tape a link to the film's
// page (#472). A row scrolls sideways (a swipe, the wheel, or Tab through
// its links); it holds the 12 films the engine gives, never more. A Dono
// with few Notas, or with no shelf, gets nothing here.

/** The width of a tape on the row: three and a bit on a phone. */
const TAPE = 'w-28 shrink-0 snap-start min-[600px]:w-32'

function ShelfTape({ film }: { film: ShelfFilm }) {
  return (
    <li className={TAPE}>
      <PosterCard
        film={{ title: film.title, year: film.year, posterUrl: film.poster }}
        href={filmPath(film.id)}
      />
    </li>
  )
}

const ROW =
  '-mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:thin]'

function ShelfRow({ shelf }: { shelf: ShelfView }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-title-m">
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
    <div className="flex flex-col gap-8">
      {shelves.shelves.map((shelf) => (
        <ShelfRow key={`${shelf.key}-${shelf.title}`} shelf={shelf} />
      ))}
    </div>
  )
}

/** While the engine ranks them: a row of card skeletons and a quiet line. */
export function ShelvesLoading() {
  return (
    <div className="flex flex-col gap-3">
      <p role="status" className="text-caption text-fg-2">
        {SHELVES.loading}
      </p>
      <div aria-hidden="true" className="flex gap-3 overflow-hidden">
        {[0, 1, 2, 3, 4].map((n) => (
          <PosterCardSkeleton key={n} className={TAPE} />
        ))}
      </div>
    </div>
  )
}
