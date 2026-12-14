import type { ReactNode } from 'react'
import { watchedPath } from '#/content/reaction-form'
import type { WatchedCard } from '#/platform/feed'
import { Icon } from './ds/icons'
import { PosterCard } from './ds/poster-card'
import { MoreButton, type MorePages } from './kit/more-button'
import { WATCHED } from './watched-films.copy'

// What she watched outside the Diário (#1681, map #1676): every film of a
// Perfil whose switch is on, with her Nota. On the Perfil, "Já viu" is a
// grid of posters after the Diário, a page at
// a time. Each poster opens her mark of the film (`/u/<slug>/viu/<id>`,
// #1682), with a badge when someone hearted or commented it.

/** One film she watched: the poster, the title, her Nota (or the year)
 * and the badge of its Curtidas and comments. */
function WatchedFilmCard({
  handle,
  film,
}: {
  handle: string
  film: WatchedCard
}) {
  const { counts } = film
  return (
    <PosterCard
      href={watchedPath(handle, film.film)}
      film={{ title: film.title, year: film.year, posterUrl: film.poster }}
      facts={
        film.rating === null
          ? film.year === null
            ? ''
            : String(film.year)
          : WATCHED.rating(film.rating)
      }
      badge={
        counts && (
          <>
            <Icon name="heart" size={14} />
            <span aria-hidden="true">{counts.hearts + counts.comments}</span>
            <span className="sr-only">
              {WATCHED.reactions(counts.hearts, counts.comments)}
            </span>
          </>
        )
      }
    />
  )
}

/** The Perfil's "Já viu": the grid of her films, how many there are and
 * the button to the next page; `note` instead when there is nothing to
 * show but something to say (her own switch off). */
export function ProfileWatched({
  handle,
  films,
  total,
  hasMore,
  more,
  note,
}: {
  handle: string
  films: readonly WatchedCard[]
  total: number
  hasMore: boolean
  more?: MorePages
  note?: ReactNode
}) {
  if (films.length === 0 && note === undefined) return null
  return (
    <section
      id="ja-viu"
      aria-labelledby="ja-viu-titulo"
      className="flex scroll-mt-4 flex-col gap-3"
    >
      <h2
        id="ja-viu-titulo"
        className="flex items-baseline justify-between gap-2 px-1 text-overline text-fg-2 uppercase"
      >
        {WATCHED.section.title}
        {total > 0 && (
          <span className="text-caption normal-case tabular-nums">
            {WATCHED.section.count(total)}
          </span>
        )}
      </h2>
      {films.length === 0 ? (
        <p className="text-body-m text-fg-2">{note}</p>
      ) : (
        <ul className="grid grid-cols-3 gap-x-3 gap-y-5 min-[560px]:grid-cols-4">
          {films.map((film) => (
            <li key={film.film}>
              <WatchedFilmCard handle={handle} film={film} />
            </li>
          ))}
        </ul>
      )}
      {hasMore && more && (
        <MoreButton
          more={more}
          words={WATCHED.section.pages}
          onMore={more.more}
        />
      )}
    </section>
  )
}
