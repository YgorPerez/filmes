import { readFailed } from '@filmes/finder/failure-report'
import { queryOptions } from '@tanstack/react-query'
import { readFilmReleases } from '#/content/film-releases'

// When a film opens in every country (#3812), read when the section on its page
// comes near the screen (`film-releases`).

export const releasesQuery = (film: string) =>
  queryOptions({
    queryKey: ['estreias', film],
    queryFn: () => readFilmReleases({ data: film }).catch(readFailed),
  })
