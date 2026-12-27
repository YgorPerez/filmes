import { readFailed } from '@filmes/finder/failure-report'
import { queryOptions } from '@tanstack/react-query'
import { readFullCrew } from '#/content/full-crew'

// Everyone who worked on a title (#3814), read when the list opens
// (`film-crew`).

export const fullCrewQuery = (film: string) =>
  queryOptions({
    queryKey: ['equipe', film],
    queryFn: () => readFullCrew({ data: film }).catch(readFailed),
  })
