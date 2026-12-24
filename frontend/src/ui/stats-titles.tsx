import { useInfiniteQuery } from '@tanstack/react-query'
import { shortDate } from '@filmes/finder/dates'
import { STATS_PAGE } from '@filmes/finder/stats-page'
import { seenStamp } from '@filmes/finder/title-card'
import { titlePath } from '#/content/paths'
import type { StatsOpening, StatsPoster, StatsPosters } from '#/platform/stats'
import { AppLink } from './ds/button'
import { CARD_LINK, FinderCard } from './ds/finder-card'

// The titles behind a value of the Estatísticas (#3193): where they come from and how one is drawn, in the row under
// the value (`stats-behind.tsx`) and in the whole list (`stats-all-titles.tsx`).

/** Where the titles behind a value come from: the ones that came with the
 * page, then the server, a page at a time. */
export interface TitlesSource {
  /** Whose they are, the kind and the year. */
  readonly key: readonly string[]
  readonly first: StatsOpening['titles']
  readonly read: (of: string, offset: number) => Promise<StatsPosters | null>
}

export function useTitles({ key, first, read }: TitlesSource, of: string) {
  const here = first[of]
  const query = useInfiniteQuery({
    queryKey: ['stats-titles', ...key, of],
    queryFn: async ({ pageParam }) => {
      const page = await read(of, pageParam)
      if (page === null) throw new Error('titles unavailable')
      return page
    },
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const read = pages.reduce((sum, page) => sum + page.titles.length, 0)
      return last.titles.length > 0 && read < last.total ? read : undefined
    },
    initialData: here && { pages: [here], pageParams: [0] },
    // A page that did not wait for its posters asks for them once.
    staleTime: here?.late ? 0 : Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
    retry: 1,
  })
  return {
    query,
    total: query.data?.pages[0]?.total ?? null,
    titles: query.data?.pages.flatMap((page) => page.titles) ?? [],
  }
}

const nameOf = (title: StatsPoster) =>
  [
    title.title ?? STATS_PAGE.outside,
    title.rating === null ? null : seenStamp(title.rating),
    title.day === null ? null : shortDate(title.day),
  ]
    .filter((part) => part !== null)
    .join(', ')

export function TitlePoster({
  title,
  sizes,
  day = false,
}: {
  title: StatsPoster
  sizes: string
  /** Says the day under the poster. */
  day?: boolean
}) {
  return (
    <AppLink
      href={titlePath(title.id, title.kind)}
      aria-label={nameOf(title)}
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
      {day && title.day !== null && (
        <span
          aria-hidden="true"
          className="mt-1.5 block text-caption text-fg-2 tabular-nums"
        >
          {shortDate(title.day)}
        </span>
      )}
    </AppLink>
  )
}
