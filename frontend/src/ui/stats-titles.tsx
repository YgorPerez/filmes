import { useInfiniteQuery } from '@tanstack/react-query'
import { shortDate } from '@filmes/finder/dates'
import { underPoster, type StatsOrder } from '@filmes/finder/stats-lists'
import {
  posterName,
  STATS_PAGE,
  type StatsScope,
} from '@filmes/finder/stats-page'
import type {
  StatsFaces,
  StatsOpening,
  StatsPoster,
  StatsPosters,
} from '@filmes/finder/stats-reads'
import { sessionPath, titlePath } from '#/content/paths'
import { AppLink } from './ds/button'
import { Avatar } from './ds/avatar'
import { CARD_LINK, FinderCard } from './ds/finder-card'
import { Stars } from './ds/stars'

// What the Estatísticas read (#3193, #3194): the titles behind a value and the entries of a list, where they come from
// and how a title is drawn, in the row under the value (`stats-behind.tsx`) and in the whole list
// (`stats-all-titles.tsx`).

/** Where the page's lists come from: what came with the page, then the
 * server, a page at a time. */
export interface StatsSource {
  readonly scope: StatsScope
  /** Whose they are, the kind and the year. */
  readonly key: readonly string[]
  readonly first: Pick<StatsOpening, 'titles' | 'lists'> &
    Partial<Pick<StatsOpening, 'values'>>
  readonly readTitles: (
    of: string,
    offset: number,
  ) => Promise<StatsPosters | null>
  readonly readEntries: (
    of: string,
    order: StatsOrder,
    offset: number,
  ) => Promise<StatsFaces | null>
}

type Page = { readonly total: number; readonly late: boolean }

/** A list a page at a time, from the page that came with the screen. */
function usePages<P extends Page>(
  key: readonly string[],
  here: P | undefined,
  read: (offset: number) => Promise<P | null>,
  sizeOf: (page: P) => number,
) {
  return useInfiniteQuery({
    queryKey: ['stats', ...key],
    queryFn: async ({ pageParam }) => {
      const page = await read(pageParam)
      if (page === null) throw new Error('list unavailable')
      return page
    },
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const had = pages.reduce((sum, page) => sum + sizeOf(page), 0)
      return sizeOf(last) > 0 && had < last.total ? had : undefined
    },
    initialData: here && { pages: [here], pageParams: [0] },
    // A page that did not wait for its pictures asks for them once.
    staleTime: here?.late ? 0 : Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
    retry: 1,
  })
}

/** The titles behind a value, by its key. */
export function useTitles(source: StatsSource, of: string) {
  const query = usePages(
    ['titles', ...source.key, of],
    source.first.titles[of],
    (offset) => source.readTitles(of, offset),
    ({ titles }) => titles.length,
  )
  return {
    query,
    total: query.data?.pages[0]?.total ?? null,
    titles: query.data?.pages.flatMap((page) => page.titles) ?? [],
  }
}

/** The entries of a list, in an order. */
export function useEntries(source: StatsSource, of: string, order: StatsOrder) {
  const query = usePages(
    ['entries', ...source.key, of, order],
    order === 'watched' ? source.first.lists[of] : undefined,
    (offset) => source.readEntries(of, order, offset),
    ({ entries }) => entries.length,
  )
  return {
    query,
    total: query.data?.pages[0]?.total ?? null,
    kinds: query.data?.pages[0]?.kinds ?? [],
    entries: query.data?.pages.flatMap((page) => page.entries) ?? [],
  }
}

export function TitlePoster({
  of,
  title,
  sizes,
  day = false,
}: {
  /** The value it is behind. */
  of: string
  title: StatsPoster
  sizes: string
  /** Says the day under the poster. */
  day?: boolean
}) {
  const under = underPoster(of, title)
  const lines =
    day && title.day !== null && title.under === undefined
      ? [...under, shortDate(title.day)]
      : under
  const said = title.said ?? []
  return (
    <AppLink
      href={
        title.session === undefined
          ? titlePath(title.id, title.kind === 'show' ? 'show' : 'film')
          : sessionPath(title.session)
      }
      aria-label={posterName(title, under)}
      className={CARD_LINK}
    >
      <FinderCard
        film={{
          id: title.id,
          title: title.title ?? STATS_PAGE.outside,
          poster: title.poster,
          seen: title.rating,
        }}
        caption={false}
        sizes={sizes}
      />
      {lines.length + said.length > 0 && (
        <span
          aria-hidden="true"
          className="mt-1.5 flex flex-col text-caption text-fg-2 tabular-nums"
        >
          {lines.map((line) => (
            <span key={line}>{line}</span>
          ))}
          {said.map(({ person, rating, words }) => (
            <span key={person.key} className="mt-1 flex items-center gap-1.5">
              <Avatar person={person} named />
              {rating === null ? words : <Stars rating={rating} />}
            </span>
          ))}
        </span>
      )}
    </AppLink>
  )
}
