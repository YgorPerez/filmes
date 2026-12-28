import { AppLink } from '#/ui/ds/button'
import { createFileRoute, notFound, useRouter } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import {
  followNotice,
  asFollowerSearch,
  PROFILE_HEADERS,
} from '#/content/owner'
import { readFollowState } from '#/content/profile-reads'
import { MY_LISTS, publicListPath } from '#/content/session-request'
import { HISTORY_PATH } from '#/content/history-paths'
import { moderationSearch } from '#/content/moderation-search'
import {
  FollowButton,
  FollowerViewBar,
  HiddenProfileNotice,
  ModerationNotice,
  useProfileBack,
} from '#/ui/profile'
import {
  ProfileFavorites,
  ProfileAsideShows,
  ProfileLists,
  ProfileMenu,
  ProfileScreen,
  ProfileSkeleton,
} from '#/ui/profile-screen'
import { OpenedInvite } from '#/ui/friend-invite'
import { UntilOpen } from '#/ui/lost-page'
import { OwnFavorites } from '#/ui/own-favorites'
import { wholeDiaryPath } from '#/ui/profile-top'
import { useListPages } from '#/ui/cursor-list'
import { useFollowed } from '#/ui/social-queries'
import { PostAnswers } from '#/ui/post-form'
import { PublicNotFound, PublicShell } from '#/ui/shell'
import { SocialPage } from '#/ui/feed'
import { PROFILE_WORDS } from '@filmes/finder/profile-words'
import {
  loadProfile,
  profileHistoryQuery,
  profileQuery,
  profileView,
  type ProfileView,
} from '#/ui/social-queries'
import { DIARY } from '@filmes/finder/diary'
import { BORROWED_SWITCHES } from '@filmes/finder/settings'
import { LatestEntries } from '#/ui/diary-grid'
import { myTastePath } from '#/content/paths'
import { readProfilePreview } from '#/content/social-preview'
import { noindexPreviewHead } from '#/ui/route-head'

// A Pessoa's Perfil (#594, map #459), open to anyone and outside `_owner`: a visitor reads it in the bar with the Finder mark and
// Entrar, a Dono in the app shell with no tab marked, with the follow button on another's (#599). A closed Perfil, a Pessoa
// without her own Conta and an unknown handle are the same 404. Never indexed (`noindex`, in the head and the header).
// Denunciar and Bloquear (#604) post to `/moderacao/acao`, which comes back here with `?moderacao=`, and a post reads the
// Perfil again. `?como=seguidor` on her own Perfil (#1683, map #1676) reads it as one of her followers does, under a bar
// that says so: no "só você", no private watch, no control of hers; on anyone else's it is ignored. The latest of her Diário
// (#1743, #2984) is the start of the list its whole Diário grows, which then opens with what is already here.
export const Route = createFileRoute('/u/$handle/')({
  validateSearch: (search: Record<string, unknown>) => ({
    seguir: followNotice(search.seguir),
    ...(asFollowerSearch(search.como) && { como: 'seguidor' as const }),
    ...moderationSearch(search),
  }),
  loaderDeps: ({ search }) => ({ como: search.como }),
  loader: async ({ params, context, deps }) => {
    const asFollower = asFollowerOf(
      params.handle,
      context.owner?.person,
      deps.como,
    )
    const [known, follow, meta] = await Promise.all([
      loadProfile(context.queryClient, params.handle, asFollower),
      readFollowState({ data: { handle: params.handle } }),
      readProfilePreview({ data: params.handle }),
    ])
    if (!known) throw notFound()
    return { follow, meta }
  },
  // Its link preview (#1999), read as a visitor in the loader.
  head: noindexPreviewHead,
  headers: () => PROFILE_HEADERS,
  notFoundComponent: ProfileNotFound,
  pendingComponent: ProfilePending,
  component: ProfileRoute,
})

/** Whether the page is her own Perfil in the follower's view. */
const asFollowerOf = (
  handle: string,
  viewer: string | undefined,
  como: 'seguidor' | undefined,
) => como !== undefined && viewer === handle

/** The pt-BR 404, in the frame of whoever looks. */
function ProfileNotFound() {
  return <PublicNotFound owner={Route.useRouteContext().owner} />
}

/** The Perfil's skeleton, in the frame of whoever looks. */
function ProfilePending() {
  const { owner } = Route.useRouteContext()
  const { handle } = Route.useParams()
  return (
    <PublicShell owner={owner} handle={handle}>
      <UntilOpen>
        <ProfileSkeleton back={useProfileBack(handle, owner?.person)} />
      </UntilOpen>
    </PublicShell>
  )
}

/** The Perfil; a post on it (Seguir, Denunciar) changed what it counts,
 * so the page reads it again as it goes to the answer. */
function ProfileRoute() {
  const { owner, queryClient } = Route.useRouteContext()
  const { handle } = Route.useParams()
  const search = Route.useSearch()
  const viewer = owner?.person
  const asFollower = asFollowerOf(handle, viewer, search.como)
  const query = profileQuery(handle, asFollower)
  const list = useListPages(query)
  const page = profileView(list.pages)
  const followed = useFollowed()
  const router = useRouter()
  const back = useProfileBack(handle, viewer)
  if (page === null) return null
  if (page.asFollower !== undefined)
    return (
      <PublicShell owner={owner} handle={handle}>
        <FollowerProfile page={page} />
      </PublicShell>
    )
  const posted = () => {
    void queryClient.invalidateQueries({ queryKey: query.queryKey })
    return false
  }
  return (
    <PublicShell owner={owner} handle={handle}>
      <PostAnswers onAnswer={posted}>
        <OpenProfile
          page={page}
          back={back}
          invite={
            <OpenedInvite
              handle={handle}
              signedIn={owner !== null}
              onAccepted={() => {
                followed(handle, true)
                void queryClient.invalidateQueries({ queryKey: query.queryKey })
                void router.invalidate()
              }}
            />
          }
        />
      </PostAnswers>
    </PublicShell>
  )
}

/** Where the switches of her Perfil are for whoever has it open. */
const switchesFor = (owner: { borrowed?: unknown } | null) =>
  owner?.borrowed ? BORROWED_SWITCHES : myTastePath('conta', 'perfil')

/** The Perfil as its Dona or whoever visits sees it, with what each may do. */
function OpenProfile({
  page,
  back,
  invite,
}: {
  page: ProfileView
  /** The Convite de amizade her address carries (#3201). */
  invite: ReactNode
  back: ReturnType<typeof useProfileBack>
}) {
  const { owner } = Route.useRouteContext()
  const search = Route.useSearch()
  const { profile } = page
  const own = owner?.person === profile.handle
  const other = own ? undefined : owner
  const switches = switchesFor(owner)
  return (
    <ProfileScreen
      profile={profile}
      avatar={page.avatar}
      own={own}
      switches={switches}
      back={back}
      latest={
        <Latest
          handle={profile.handle}
          today={page.today}
          own={own}
          {...(own && profile.showHistory === false && { off: switches })}
        />
      }
      favorites={
        own ? (
          <OwnFavorites handle={profile.handle} favorites={page.favorites} />
        ) : (
          <ProfileFavorites favorites={page.favorites} />
        )
      }
      lists={ownedLists(page, owner?.person)}
      aside={<ProfileAsideShows aside={page.aside} own={own} />}
      follow={other && <ProfileFollow profile={profile} />}
      notice={
        <>
          {invite}
          <ProfileNotices
            search={search}
            hidden={profile.hidden}
            forAdmin={!own}
          />
        </>
      }
      menu={other && <ProfileMenu profile={profile} />}
    />
  )
}

function ProfileFollow({ profile }: { profile: ProfileView['profile'] }) {
  const { follow } = Route.useLoaderData()
  const search = Route.useSearch()
  return (
    follow && (
      <FollowButton
        handle={profile.handle}
        name={profile.name}
        following={follow.following}
        notice={search.seguir}
      />
    )
  )
}

/** The Perfil's Listas, with the way to their page for their Dona; nothing when she shows none. */
function ownedLists(page: ProfileView, viewer: string | undefined) {
  const { profile } = page
  if (page.lists.length === 0) return undefined
  return (
    <ProfileLists
      lists={page.lists}
      covers={page.covers}
      href={(list) => publicListPath(profile.handle, list.id)}
      {...(viewer === profile.handle && { mine: MY_LISTS })}
    />
  )
}

/** Her own Perfil as one of her followers sees it (#1683): the bar over
 * it and what they see, with nothing of hers to do; when no one else sees
 * it, the bar alone says so. */
function FollowerProfile({ page }: { page: ProfileView }) {
  const { profile } = page
  const back = `/u/${encodeURIComponent(profile.handle)}`
  if (page.asFollower === 'closed')
    return (
      <SocialPage
        title={profile.name}
        lead={PROFILE_WORDS.since(profile.memberSince)}
      >
        <FollowerViewBar
          state={profile.public ? 'hidden' : 'closed'}
          back={back}
        />
      </SocialPage>
    )
  return (
    <ProfileScreen
      profile={profile}
      banner={<FollowerViewBar state="open" back={back} />}
      latest={<Latest handle={profile.handle} today={page.today} asFollower />}
      favorites={<ProfileFavorites favorites={page.favorites} />}
      lists={
        page.lists.length === 0 ? undefined : (
          <ProfileLists
            lists={page.lists}
            covers={page.covers}
            href={(list) => publicListPath(profile.handle, list.id)}
          />
        )
      }
      aside={<ProfileAsideShows aside={page.aside} />}
    />
  )
}

/** The latest of her Diário; on her own Perfil with the switch off, under the line that says no one else sees it and where
 * to turn it on. */
function Latest({
  handle,
  today,
  own = false,
  asFollower = false,
  off,
}: {
  handle: string
  today: string | null
  own?: boolean
  asFollower?: boolean
  off?: string
}) {
  const { pages } = useListPages(profileHistoryQuery(handle, asFollower))
  return (
    <LatestEntries
      handle={handle}
      items={pages[0]?.items ?? []}
      today={today}
      all={own ? HISTORY_PATH : wholeDiaryPath(handle, asFollower)}
      {...(off && {
        note: (
          <AppLink href={off} className="underline underline-offset-3">
            {DIARY.off}
          </AppLink>
        ),
      })}
    />
  )
}

/** The answer to a Denunciar or Bloquear, and the hidden Perfil's notice. */
function ProfileNotices({
  search,
  hidden,
  forAdmin,
}: {
  search: ReturnType<typeof Route.useSearch>
  hidden: { on: string; reason: string } | null | undefined
  forAdmin: boolean
}) {
  return (
    <>
      <ModerationNotice
        notice={search.moderacao}
        refusal={search['moderacao-erro']}
      />
      {hidden && <HiddenProfileNotice hidden={hidden} forAdmin={forAdmin} />}
    </>
  )
}
