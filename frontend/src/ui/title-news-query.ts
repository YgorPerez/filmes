import { readFailed } from '@filmes/finder/failure-report'
import type { NewsHeadline } from '@filmes/finder/news-headlines'
import { queryOptions } from '@tanstack/react-query'
import { isCrawler } from '#/content/crawler'
import { readTitleNews } from '#/content/title-news'

/** The Guardian's headlines about a film (#3850), read when their section on
 * its page comes near (`title-news`), and never for a crawler. */
export const newsQuery = (film: string) =>
  queryOptions({
    queryKey: ['noticias', film],
    queryFn: async (): Promise<readonly NewsHeadline[]> => {
      const news = await readTitleNews({ data: film }).catch(readFailed)
      // The server logged why.
      if (news === null) throw new Error('no news')
      return news
    },
    enabled: !isCrawler(navigator.userAgent),
    // Each try may spend a request of the Guardian's day.
    retry: false,
    gcTime: 60_000,
  })
