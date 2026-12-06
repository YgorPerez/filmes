import { createFileRoute } from '@tanstack/react-router'
import { feedBefore, readFeedPage } from '#/content/feed'
import { FeedScreen } from '#/ui/feed'

// The Feed (#599, map #459): what the Pessoas she follows left public, a
// page at a time. `?antes=` is the page after another, for "Carregar mais"
// before the JavaScript.
export const Route = createFileRoute('/_owner/feed')({
  validateSearch: (search: Record<string, unknown>) => ({
    antes: feedBefore(search.antes),
  }),
  loaderDeps: ({ search }) => ({ before: search.antes }),
  loader: async ({ deps }) => {
    const page = await readFeedPage({ data: { before: deps.before } })
    // The engine cannot run here: the page that failed to open.
    if (page === null) throw new Error('feed unavailable')
    return { page }
  },
  component: FeedRoute,
})

const loadMore = (before: string) => readFeedPage({ data: { before } })

function FeedRoute() {
  const { page } = Route.useLoaderData()
  const { antes } = Route.useSearch()
  // A new page of the Feed starts the list again.
  return <FeedScreen key={antes ?? ''} page={page} loadMore={loadMore} />
}
