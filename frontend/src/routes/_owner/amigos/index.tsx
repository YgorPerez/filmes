import { createFileRoute } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { profileQueryText } from '#/content/owner'
import { FeedList, FriendsTabs, WriteupsList, type FriendsTab } from '#/ui/feed'
import { pendingShape } from '#/ui/page-pending'
import { ProfileSearch } from '#/ui/feed'
import { WRITEUPS } from '#/ui/social-labels'
import {
  loadFeed,
  useFeedPages,
  useHearted,
  useWriteupsPages,
} from '#/ui/social-queries'
import { FriendsLanding } from '#/ui/feed'
import { noindexHead } from '#/ui/route-head'

// Amigos (#987) opens on the Feed (#1456, #1976): Seguindo, the Feed, and
// Resenhas (`?aba=resenhas`, #1680), under the search for a Perfil to
// follow (`?pessoa=`, #929) behind the header's icon. Her follows, the
// Pessoas and Bloqueados are behind the ⋯ beside it (#2972).
type Search = { pessoa?: string; aba?: 'resenhas' }

export const Route = createFileRoute('/_owner/amigos/')({
  validateSearch: (search: Record<string, unknown>): Search => {
    const pessoa = profileQueryText(search.pessoa)
    return {
      ...(pessoa !== '' && { pessoa }),
      ...(search.aba === 'resenhas' && { aba: 'resenhas' as const }),
    }
  },
  loaderDeps: ({ search }) => ({
    pessoa: search.pessoa ?? '',
    tab: (search.aba ?? 'feed') satisfies FriendsTab,
  }),
  loader: ({ context, deps }) =>
    loadFeed(context.queryClient, deps.pessoa, deps.tab === 'resenhas'),
  head: noindexHead,
  component: FriendsRoute,
  pendingComponent: pendingShape('list'),
})

function FriendsRoute() {
  const { owner } = Route.useRouteContext()
  const { people } = Route.useLoaderData()
  const { aba } = Route.useSearch()
  const tab: FriendsTab = aba ?? 'feed'
  const { page, list } = useFeedPages()
  const hearted = useHearted()
  return (
    <FriendsLanding
      person={owner.person}
      query={people.query}
      searchOpen={
        people.query !== '' || (tab === 'feed' && page.items.length === 0)
      }
      people={
        <ProfileSearch
          tab={tab}
          query={people.query}
          results={people.results}
          suggestions={people.suggestions}
          suggest={page.items.length === 0}
        />
      }
      tabs={<FriendsTabs current={tab} />}
      heading={tab === 'resenhas' ? WRITEUPS.title : WRITEUPS.tabs.following}
    >
      {tab === 'resenhas' ? (
        <Writeups />
      ) : (
        <FeedList page={page} more={list} onHeart={hearted} />
      )}
    </FriendsLanding>
  )
}

/** The Resenhas tab, whose pages the loader read. */
function Writeups(): ReactNode {
  const { page, list } = useWriteupsPages()
  return <WriteupsList page={page} more={list} onHeart={useHearted()} />
}
