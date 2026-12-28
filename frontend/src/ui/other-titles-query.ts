import { readFailed } from '@filmes/finder/failure-report'
import { queryOptions } from '@tanstack/react-query'
import { readOtherTitles } from '#/content/other-titles'

// The names a title has in other countries (#3815), read when their section on
// its page comes near the screen (`film-other-titles`).

export const otherTitlesQuery = (film: string) =>
  queryOptions({
    queryKey: ['outros-titulos', film],
    queryFn: () => readOtherTitles({ data: film }).catch(readFailed),
  })
