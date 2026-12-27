import type { HomeFilm } from './ds/finder-home'
import { FilmCard } from './home'
import { usePosterImage } from './poster-grid'

/** The cards of the shelves in the grid of posters, for a list that is no
 * shelf (the Parecidos of a title). Out of `home.tsx`: Início has no grid, and
 * its first page would load the grid's code. */
export function FilmGrid({ films }: { films: readonly HomeFilm[] }) {
  const sizes = usePosterImage()
  return (
    <ol className="poster-grid w-full">
      {films.map((film) => (
        <li key={film.id}>
          <FilmCard film={film} sizes={sizes} heading="h3" inApp />
        </li>
      ))}
    </ol>
  )
}
