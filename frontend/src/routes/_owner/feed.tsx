import { createFileRoute } from '@tanstack/react-router'
import { FeedScreen } from '#/ui/feed'
import { useListPages } from '#/ui/kit/infinite-list'
import { feedQuery } from '#/ui/social-queries'

// The Feed (#599, map #459): what the Pessoas she follows left public, a
// page at a time in an infinite query (#895, map #887). An old link with
// `?antes=` opens the first page.
export const Route = createFileRoute('/_owner/feed')({
  loader: async ({ context }) => {
    const query = feedQuery()
    const feed = await context.queryClient.ensureInfiniteQueryData(query)
    if (feed.pages[0] === null) {
      // The engine cannot run here: the page that failed to open, and
      // nothing kept for the next visit.
      context.queryClient.removeQueries({ queryKey: query.queryKey })
      throw new Error('feed unavailable')
    }
  },
  component: FeedRoute,
})

function FeedRoute() {
  const list = useListPages(feedQuery())
  const read = list.pages.filter((page) => page !== null)
  const page = {
    items: read.flatMap((p) => p.items),
    next: read.at(-1)?.next ?? null,
  }
  return <FeedScreen page={page} more={list} />
}
