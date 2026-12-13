import { createFileRoute } from '@tanstack/react-router'
import { profileQueryText } from '#/content/profile-search'
import { FeedScreen, FeedSkeleton } from '#/ui/feed'
import { ProfileSearch } from '#/ui/profile-search'
import { loadFeed, useFeedPages, useFeedWatched } from '#/ui/social-queries'

// The Feed (#599, map #459): what the Pessoas she follows left public, a
// page at a time in an infinite query (#895, map #887). An old link with
// `?antes=` opens the first page. `?pessoa=` searches the public Perfis
// (#929), and the empty Feed suggests the ones of her Sessões and Casas.
// Amigos shows the same Feed (#1456).
export const Route = createFileRoute('/_owner/feed')({
  validateSearch: (search: Record<string, unknown>): { pessoa?: string } => {
    const pessoa = profileQueryText(search.pessoa)
    return pessoa === '' ? {} : { pessoa }
  },
  loaderDeps: ({ search }) => ({ pessoa: search.pessoa ?? '' }),
  loader: ({ context, deps }) => loadFeed(context.queryClient, deps.pessoa),
  pendingComponent: FeedSkeleton,
  component: FeedRoute,
})

function FeedRoute() {
  const { people } = Route.useLoaderData()
  const { page, list } = useFeedPages()
  const watched = useFeedWatched()
  return (
    <FeedScreen
      page={page}
      more={list}
      watched={watched}
      people={
        <ProfileSearch
          query={people.query}
          results={people.results}
          suggestions={people.suggestions}
          suggest={page.items.length === 0 && watched.length === 0}
        />
      }
    />
  )
}
