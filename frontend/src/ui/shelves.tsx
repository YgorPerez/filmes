import { RATINGS_PATH } from '#/content/paths'
import { filmPath } from '#/content/releases-address'
import type { HomeShelves } from '#/platform/shelves'
import { buttonClass } from './ds/button-class'
import { PosterCard } from './ds/poster-card'
import { ShelfItem, ShelfRow, ShelfRowSkeleton } from './ds/shelf-row'
import { SHELVES } from './shelves.copy'

// The Prateleiras (#654): one titled row of poster cards per shelf of the
// engine (#653), each card a link to the film's page (#472). A row scrolls
// sideways (a swipe, the wheel, or Tab through its links); it holds the 12
// films the engine gives, never more. Redrawn on the design system's shelf
// row in #992; while the engine ranks them, two shelves' skeletons. A Dono
// with few Notas reads why she has none and goes to Dar notas; with no
// shelf, she reads that they did not come (#1042: before, nothing, and she
// could not find them).

/** Where she stands toward the shelves: her Notas and the goal. */
export type ShelvesGoal = { ratings: number; needed: number }

/** Why there is no shelf, in the place the rows would be. */
function NoShelf({
  goal,
  hidden,
}: {
  goal: ShelvesGoal | null
  hidden: boolean
}) {
  if (!hidden) return <p className="text-body-m text-fg-2">{SHELVES.none}</p>
  return (
    <section
      aria-labelledby="prateleiras-titulo"
      className="flex flex-col items-start gap-3 rounded-md border border-dashed border-line-strong px-4 py-5 font-ui text-fg"
    >
      <h2 id="prateleiras-titulo" className="text-title-s">
        {SHELVES.fewTitle}
      </h2>
      <p className="text-body-m text-pretty text-fg-2">
        {SHELVES.few(goal?.ratings ?? null, goal?.needed ?? null)}
      </p>
      <a href={RATINGS_PATH} className={buttonClass({ variant: 'secondary' })}>
        {SHELVES.rate}
      </a>
    </section>
  )
}

/** Her shelves, one row each; why there is none when hidden or empty. */
export function Shelves({
  shelves,
  goal = null,
}: {
  shelves: HomeShelves
  /** Her Notas and the goal, for the line of a Dono with few. */
  goal?: ShelvesGoal | null
}) {
  if (shelves.hidden || shelves.shelves.length === 0)
    return <NoShelf goal={goal} hidden={shelves.hidden} />
  return (
    <div className="flex flex-col gap-8 font-ui text-fg">
      {shelves.shelves.map((shelf) => (
        <ShelfRow key={`${shelf.key}-${shelf.title}`} title={shelf.title}>
          {shelf.films.map((film, i) => (
            <ShelfItem key={film.id}>
              <PosterCard
                href={filmPath(film.id)}
                film={{
                  title: film.title,
                  year: film.year,
                  posterUrl: film.poster,
                }}
                priority={i < 3 && shelf === shelves.shelves[0]}
              />
            </ShelfItem>
          ))}
        </ShelfRow>
      ))}
    </div>
  )
}

/** While the engine ranks them: the shelves' shape, and a line for the
 * screen reader. */
export function ShelvesLoading() {
  return (
    <div aria-busy="true" className="flex flex-col gap-8 font-ui">
      <p role="status" className="sr-only">
        {SHELVES.loading}
      </p>
      <ShelfRowSkeleton />
      <ShelfRowSkeleton />
    </div>
  )
}
