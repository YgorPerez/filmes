import { createFileRoute } from '@tanstack/react-router'
import { profileQueryText } from '#/content/profile-search'
import { FeedList } from '#/ui/feed'
import { pendingShape } from '#/ui/page-pending'
import { ProfileSearch } from '#/ui/profile-search'
import { loadFeed, useFeedPages } from '#/ui/social-queries'
import { FriendsLanding } from '#/ui/tab-landings'

// Amigos' landing (#987): the Feed on the screen (#1456), the same pages
// as `/feed`, under the search for a Perfil to follow (`?pessoa=`, #929)
// and the row of her follows, the Pessoas she watches with and
// Bloqueados. The empty Feed suggests the Perfis of her Sessões and
// Casas, as on `/feed`.
export const Route = createFileRoute('/_owner/amigos/')({
  validateSearch: (search: Record<string, unknown>): { pessoa?: string } => {
    const pessoa = profileQueryText(search.pessoa)
    return pessoa === '' ? {} : { pessoa }
  },
  loaderDeps: ({ search }) => ({ pessoa: search.pessoa ?? '' }),
  loader: ({ context, deps }) => loadFeed(context.queryClient, deps.pessoa),
  component: FriendsRoute,
  pendingComponent: pendingShape('list'),
})

function FriendsRoute() {
  const { people } = Route.useLoaderData()
  const { page, list } = useFeedPages()
  return (
    <FriendsLanding
      handle={Route.useRouteContext().owner.person}
      people={
        <ProfileSearch
          action="/amigos"
          query={people.query}
          results={people.results}
          suggestions={people.suggestions}
          suggest={page.items.length === 0}
        />
      }
    >
      <FeedList page={page} more={list} />
    </FriendsLanding>
  )
}
