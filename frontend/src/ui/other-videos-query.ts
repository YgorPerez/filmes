import { readFailed } from '@filmes/finder/failure-report'
import { queryOptions } from '@tanstack/react-query'
import { readOtherVideos } from '#/content/other-videos'

// The videos of a title besides its trailer (#3838), read when their section
// on its page comes near the screen (`film-videos`).

export const otherVideosQuery = (film: string) =>
  queryOptions({
    queryKey: ['videos', film],
    queryFn: () => readOtherVideos({ data: film }).catch(readFailed),
  })
