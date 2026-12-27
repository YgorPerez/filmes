import { readFailed } from '@filmes/finder/failure-report'
import { queryOptions } from '@tanstack/react-query'
import { readForeignReleases } from '#/content/film-releases'

// When a film opens in the other countries (#3812), read when their section on
// its page opens (`film-releases`).

export const releasesQuery = (film: string) =>
  queryOptions({
    queryKey: ['estreias', film],
    queryFn: () => readForeignReleases({ data: film }).catch(readFailed),
  })
