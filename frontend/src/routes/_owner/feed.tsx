import { createFileRoute } from '@tanstack/react-router'
import { profileQueryText, readProfileSearch } from '#/content/profile-search'
import { FeedScreen } from '#/ui/feed'
import { useListPages } from '#/ui/kit/infinite-list'
import { ProfileSearch } from '#/ui/profile-search'
import { feedQuery } from '#/ui/social-queries'
import { pendingShape } from '#/ui/page-skeleton'

// The Feed (#599, map #459): what the Pessoas she follows left public, a
// page at a time in an infinite query (#895, map #887). An old link with
// `?antes=` opens the first page. `?pessoa=` searches the public Perfis
// (#929), and the empty Feed suggests the ones of her Sessões and Casas.
export const Route = createFileRoute('/_owner/feed')({
  validateSearch: (search: Record<string, unknown>): { pessoa?: string } => {
    const pessoa = profileQueryText(search.pessoa)
    return pessoa === '' ? {} : { pessoa }
  },
  loaderDeps: ({ search }) => ({ pessoa: search.pessoa ?? '' }),
  loader: async ({ context, deps }) => {
    const query = feedQuery()
    const [feed, people] = await Promise.all([
      context.queryClient.ensureInfiniteQueryData(query),
      readProfileSearch({ data: { query: deps.pessoa } }),
    ])
    if (feed.pages[0] === null) {
      // The engine cannot run here: the page that failed to open, and
      // nothing kept for the next visit.
      context.queryClient.removeQueries({ queryKey: query.queryKey })
      throw new Error('feed unavailable')
    }
    return { people }
  },
  component: FeedRoute,
  pendingComponent: pendingShape('list'),
})

function FeedRoute() {
  const { people } = Route.useLoaderData()
  const list = useListPages(feedQuery())
  const read = list.pages.filter((page) => page !== null)
  const page = {
    items: read.flatMap((p) => p.items),
    next: read.at(-1)?.next ?? null,
  }
  return (
    <FeedScreen
      page={page}
      more={list}
      people={
        <ProfileSearch
          query={people.query}
          results={people.results}
          suggestions={people.suggestions}
          suggest={page.items.length === 0}
        />
      }
    />
  )
}
