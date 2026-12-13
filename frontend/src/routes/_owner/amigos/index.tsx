import { createFileRoute } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { profileQueryText } from '#/content/profile-search'
import { FeedList } from '#/ui/feed'
import { pendingShape } from '#/ui/page-pending'
import { ProfileSearch } from '#/ui/profile-search'
import { FriendsTabs, WriteupsList, type FriendsTab } from '#/ui/writeups'
import { WRITEUPS } from '#/ui/writeups.copy'
import {
  loadFeed,
  loadWriteups,
  useFeedPages,
  useFeedWatched,
  useWriteupsPages,
} from '#/ui/social-queries'
import { FriendsLanding } from '#/ui/tab-landings'

// Amigos' landing (#987): the Feed on the screen (#1456), the same pages
// as `/feed`, under the search for a Perfil to follow (`?pessoa=`, #929)
// and the row of her follows, the Pessoas she watches with and
// Bloqueados. The empty Feed suggests the Perfis of her Sessões and
// Casas, as on `/feed`. Two tabs (#1680, map #1676): Seguindo, the Feed,
// and Resenhas (`?aba=resenhas`), the public Resenhas from anyone; the
// page is `noindex`.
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
  loader: async ({ context, deps }) => {
    const [feed] = await Promise.all([
      loadFeed(context.queryClient, deps.pessoa),
      deps.tab === 'resenhas'
        ? loadWriteups(context.queryClient)
        : Promise.resolve(),
    ])
    return feed
  },
  head: () => ({ meta: [{ name: 'robots', content: 'noindex' }] }),
  component: FriendsRoute,
  pendingComponent: pendingShape('list'),
})

function FriendsRoute() {
  const { people } = Route.useLoaderData()
  const { aba } = Route.useSearch()
  const tab: FriendsTab = aba ?? 'feed'
  const { page, list } = useFeedPages()
  const watched = useFeedWatched()
  return (
    <FriendsLanding
      handle={Route.useRouteContext().owner.person}
      people={
        <ProfileSearch
          action="/amigos"
          query={people.query}
          results={people.results}
          suggestions={people.suggestions}
          suggest={page.items.length === 0 && watched.length === 0}
        />
      }
      tabs={<FriendsTabs current={tab} />}
      heading={tab === 'resenhas' ? WRITEUPS.title : WRITEUPS.tabs.following}
    >
      {tab === 'resenhas' ? (
        <Writeups />
      ) : (
        <FeedList page={page} more={list} watched={watched} />
      )}
    </FriendsLanding>
  )
}

/** The Resenhas tab, whose pages the loader read. */
function Writeups(): ReactNode {
  const { page, list } = useWriteupsPages()
  return <WriteupsList page={page} more={list} />
}
