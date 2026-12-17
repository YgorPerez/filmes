import { CONTINUE_TITLE, cardLabel, homeRows } from '@filmes/finder/home'
import { AppLink } from './button'
import { FinderCard, type HomeFilm } from './finder-home'
import { ShelfItem, ShelfRow } from './shelf-row'

// Continuar assistindo on the signed-in home (#2027): the Finder's row (#1973) as a shelf of the home, with the
// Finder's title card (the poster, its progress bar, the next episode's tag) and the arrows of the other shelves. The
// row keeps what the Finder's home keeps (`homeRows`: a film between 3% and 95%, not taken out, or a series with an
// episode to watch), so the web and the app never disagree.

/** Her titles in progress, as a carousel; nothing when there is none.
 * `href` gives each card's page. */
export function ContinueRow({
  unfinished,
  href,
}: {
  unfinished: readonly HomeFilm[]
  href: (film: HomeFilm) => string
}) {
  const [row] = homeRows<HomeFilm>({ shelves: [], unfinished })
  if (!row) return null
  return (
    <ShelfRow title={CONTINUE_TITLE}>
      {row.films.map((film, i) => (
        <ShelfItem key={film.id}>
          <AppLink
            href={href(film)}
            aria-label={cardLabel(film) + ', continuar assistindo'}
            className="block rounded-md no-underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-ink"
          >
            <FinderCard film={film} priority={i < 3} />
          </AppLink>
        </ShelfItem>
      ))}
    </ShelfRow>
  )
}
