import { readFailed } from '@filmes/finder/failure-report'
import type { OutsideReviewView } from '@filmes/finder/outside-reviews'
import { queryOptions } from '@tanstack/react-query'
import { readOutsideReviews } from '#/content/outside-reviews'

/** The title's reviews from Trakt; null when they did not come. */
export type LoadOutsideReviews = (
  id: string,
) => Promise<readonly OutsideReviewView[] | null>

const read: LoadOutsideReviews = (id) => readOutsideReviews({ data: id })

/** The reviews from Trakt (#3833), read when their section on the title's page
 * comes near the screen (`outside-reviews`). One attempt: the server keeps
 * what came for a week, and a section that did not come goes away. */
export const outsideReviewsQuery = (id: string, load = read) =>
  queryOptions({
    queryKey: ['resenhas-trakt', id],
    queryFn: async () => {
      const reviews = await load(id).catch(readFailed)
      // The server's log has why.
      if (!reviews) throw new Error('no reviews came')
      return reviews
    },
    retry: false,
  })
