import { useInfiniteQuery } from '@tanstack/react-query'
import type { ToWatchCard } from '@filmes/finder/to-watch'
import { TO_WATCH } from '@filmes/finder/to-watch-words'
import { toWatchHref, toWatchLink } from '#/content/continue-watching'
import { AppLink } from './ds/button'
import { CARD_LINK, FinderCard } from './ds/finder-card'
import { LinkList } from './ds/link-list'
import { ShelfItem, ShelfRow } from './ds/shelf-row'
import { toWatchQuery } from './to-watch-queries'

/** The posters of the row; the page has the others. */
const SHOWN = 12

/** Para ver on Você (#3683): what she touched last, in a row, and the way to
 * the page. The way alone while there is no poster to show. */
export function ToWatchRow({ films }: { films: readonly ToWatchCard[] }) {
  if (films.length === 0)
    return <LinkList items={[{ href: toWatchHref(), label: TO_WATCH.title }]} />
  return (
    <ShelfRow
      title={TO_WATCH.title}
      aside={
        <AppLink
          href={toWatchHref()}
          aria-label={TO_WATCH.allLabel}
          className="inline-flex -mr-2 min-h-11 items-center px-2 text-control-s text-fg-2 underline underline-offset-4 hover:text-fg"
        >
          {TO_WATCH.all}
        </AppLink>
      }
    >
      {films.slice(0, SHOWN).map((film) => (
        <ShelfItem key={film.id}>
          <AppLink
            {...toWatchLink(film)}
            data-card-title={film.title}
            className={CARD_LINK}
          >
            <FinderCard film={film} />
          </AppLink>
        </ShelfItem>
      ))}
    </ShelfRow>
  )
}

/** The row with what the page's first page has. */
export function OwnToWatchRow() {
  const { data } = useInfiniteQuery(toWatchQuery())
  return <ToWatchRow films={data?.pages[0]?.films ?? []} />
}
