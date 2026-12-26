import { createFileRoute } from '@tanstack/react-router'
import { lazy, useState, type ReactNode } from 'react'
import { FIND_PEOPLE, suggests } from '@filmes/finder/find-people'
import { profileQueryText } from '#/content/owner'
import { FeedList, FriendsTabs, WriteupsList, type FriendsTab } from '#/ui/feed'
import { pendingShape } from '#/ui/page-pending'
import { WRITEUPS } from '#/ui/social-labels'
import { TAB_LANDINGS } from '#/ui/tab-landings'
import {
  loadFeed,
  loadPeople,
  useFeedPages,
  useFollowed,
  useHearted,
  usePeople,
  useWriteupsPages,
} from '#/ui/social-queries'
import { FriendsLanding, FriendsWithoutConta } from '#/ui/feed'
import { noindexHead } from '#/ui/route-head'

// Adicionar loads on its page, or with suggestions to show (#3200): the plain
// Amigos keeps within its network budget.
const FindPeopleScreen = import.meta.env.SSR
  ? (await import('#/ui/find-people')).FindPeopleScreen
  : lazy(async () => ({
      default: (await import('#/ui/find-people')).FindPeopleScreen,
    }))
const FeedSuggestions = import.meta.env.SSR
  ? (await import('#/ui/find-people')).FeedSuggestions
  : lazy(async () => ({
      default: (await import('#/ui/find-people')).FeedSuggestions,
    }))

// Amigos (#987) opens on the Feed (#1456, #1976): Seguindo, the Feed, and
// Resenhas (`?aba=resenhas`, #1680). Her follows, the Pessoas and Bloqueados
// are behind the ⋯ beside the title (#2972), and Adicionar opens the page to
// find someone (#3200): the same address with `?pessoa=`, the text or none,
// which costs the site's entry no route of its own.
type Search = { pessoa?: string; aba?: 'resenhas' }

export const Route = createFileRoute('/_owner/amigos/')({
  validateSearch: (search: Record<string, unknown>): Search => ({
    ...(search.pessoa !== undefined && {
      pessoa: profileQueryText(search.pessoa),
    }),
    ...(search.aba === 'resenhas' && { aba: 'resenhas' as const }),
  }),
  // Not the text: the page stays while she types.
  loaderDeps: ({ search: { pessoa, aba } }) => ({
    finding: pessoa !== undefined,
    aba,
  }),
  loader: async ({ context, deps, location }) => {
    await (deps.finding
      ? loadPeople(
          context.queryClient,
          profileQueryText((location.search as Search).pessoa),
        )
      : loadFeed(context.queryClient, deps.aba === 'resenhas'))
    return {
      title: deps.finding ? FIND_PEOPLE.title : TAB_LANDINGS.friends.title,
    }
  },
  head: noindexHead,
  component: FriendsRoute,
  pendingComponent: pendingShape('list'),
})

function FriendsRoute() {
  const { pessoa, aba } = Route.useSearch()
  const { view } = usePeople(pessoa ?? '')
  if (view?.noConta) return <FriendsWithoutConta />
  return pessoa === undefined ? (
    <Friends tab={aba ?? 'feed'} />
  ) : (
    <FindPeople query={pessoa} />
  )
}

function FindPeople({ query }: { query: string }) {
  const navigate = Route.useNavigate()
  return (
    <FindPeopleScreen
      query={query}
      {...usePeople(query)}
      // The address keeps the text, so the way back from a Perfil has it.
      onLook={(pessoa) =>
        void navigate({
          search: { pessoa },
          replace: true,
          resetScroll: false,
        })
      }
      onFollow={useFollowed()}
    />
  )
}

function Friends({ tab }: { tab: FriendsTab }) {
  const { owner } = Route.useRouteContext()
  return (
    <FriendsLanding
      person={owner.person}
      tabs={<FriendsTabs current={tab} />}
      heading={tab === 'resenhas' ? WRITEUPS.title : WRITEUPS.tabs.following}
    >
      {tab === 'resenhas' ? <Writeups /> : <Feed />}
    </FriendsLanding>
  )
}

function Feed() {
  const { page, list } = useFeedPages()
  const { view } = usePeople('')
  const onFollow = useFollowed()
  // Counted as she arrives: following from here does not take them away.
  const [few] = useState(() => view !== null && suggests(view))
  return (
    <>
      {few && view && <FeedSuggestions view={view} onFollow={onFollow} />}
      <FeedList page={page} more={list} onHeart={useHearted()} />
    </>
  )
}

/** The Resenhas tab, whose pages the loader read. */
function Writeups(): ReactNode {
  const { page, list } = useWriteupsPages()
  return <WriteupsList page={page} more={list} onHeart={useHearted()} />
}
