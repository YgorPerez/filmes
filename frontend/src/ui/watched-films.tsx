import { AppLink } from '#/ui/app-link'
import type { ReactNode } from 'react'
import { watchedPath } from '#/content/reaction-form'
import type { WatchedCard, WatchedRow } from '#/platform/feed'
import { Icon } from './ds/icons'
import { PosterCard } from './ds/poster-card'
import { ShelfItem, ShelfRow } from './ds/shelf-row'
import { MoreButton, type MorePages } from './kit/more-button'
import { WATCHED } from './watched-films.copy'

// What she watched outside the Diário (#1681, map #1676): every film of a
// Perfil whose switch is on, with her Nota. On the Feed, "Também viram"
// sits under the timeline: one row of posters per Pessoa she follows, her
// newest first, and "Beto viu mais 812 filmes" to the rest on her Perfil.
// On the Perfil, "Já viu" is a grid of posters after the Diário, a page at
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

/** "Também viram" under the Feed's timeline: nothing without a row. */
export function AlsoWatched({ rows }: { rows: readonly WatchedRow[] }) {
  if (rows.length === 0) return null
  return (
    <section
      aria-labelledby="tambem-viram"
      className="flex flex-col gap-6 pt-6"
    >
      <div className="flex flex-col gap-1">
        <h2 id="tambem-viram" className="text-overline text-fg-2 uppercase">
          {WATCHED.alsoWatched.title}
        </h2>
        <p className="text-body-m text-fg-2">{WATCHED.alsoWatched.lead}</p>
      </div>
      {rows.map((row) => (
        <div key={row.person.handle} className="flex flex-col gap-2">
          <ShelfRow title={row.person.name}>
            {row.films.map((film) => (
              <ShelfItem key={film.film}>
                <WatchedFilmCard handle={row.person.handle} film={film} />
              </ShelfItem>
            ))}
          </ShelfRow>
          {row.total > row.films.length && (
            <AppLink
              href={`/u/${encodeURIComponent(row.person.handle)}#ja-viu`}
              className="tap-target self-start text-body-m text-fg underline underline-offset-3"
            >
              {WATCHED.alsoWatched.more(
                row.person.name,
                row.total - row.films.length,
              )}
            </AppLink>
          )}
        </div>
      ))}
    </section>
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
