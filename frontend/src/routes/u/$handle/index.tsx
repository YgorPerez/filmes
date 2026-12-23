import { AppLink } from '#/ui/ds/button'
import { createFileRoute, notFound } from '@tanstack/react-router'
import {
  followNotice,
  readFollowState,
  asFollowerSearch,
  PROFILE_HEADERS,
} from '#/content/owner'
import { MY_LISTS, publicListPath } from '#/content/session-request'
import { moderationSearch } from '#/content/person-action'
import {
  FollowButton,
  FollowerViewBar,
  ProfileLists,
  ProfileScreen,
  ProfileSkeleton,
  ProfileModeration,
  ProfileFavorites,
  useProfileBack,
} from '#/ui/profile'
import { useListPages } from '#/ui/social-queries'
import { PostAnswers } from '#/ui/post-form'
import { HiddenProfileNotice, ModerationNotice } from '#/ui/profile'
import { PublicNotFound, PublicShell } from '#/ui/shell'
import { SocialPage } from '#/ui/feed'
import { shortDate } from '#/ui/dates'
import { PROFILE } from '#/ui/social-labels'
import { WATCH_HISTORY } from '#/ui/watch-labels'
import {
  profileHistoryQuery,
  profileQuery,
  profileView,
  type ProfileView,
} from '#/ui/social-queries'
import { ProfileHistory } from '#/ui/history'
import { myTastePath } from '#/content/paths'
import { readProfilePreview } from '#/content/social-preview'
import { noindexPreviewHead } from '#/ui/route-head'

// A Pessoa's Perfil (#594, map #459), open to anyone and outside `_owner`: a visitor reads it in the bar with the Finder mark and
// Entrar, a Dono in the app shell with no tab marked, with the follow button on another's (#599). A closed Perfil, a Pessoa
// without her own Conta and an unknown handle are the same 404. Never indexed (`noindex`, in the head and the header).
// Denunciar and Bloquear (#604) post to `/moderacao/acao`, which comes back here with `?moderacao=`, and a post reads the
// Perfil again. `?como=seguidor` on her own Perfil (#1683, map #1676) reads it as one of her followers does, under a bar
// that says so: no "só você", no private watch, no control of hers; on anyone else's it is ignored. Her Histórico (#1743,
// map #1740), in place of the Diário and of "Já viu", grows as it scrolls, in its own infinite query by the engine's cursor.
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
    const query = profileQuery(params.handle, asFollower)
    const [pages, follow, , meta] = await Promise.all([
      context.queryClient.ensureInfiniteQueryData(query),
      readFollowState({ data: { handle: params.handle } }),
      context.queryClient.ensureInfiniteQueryData(
        profileHistoryQuery(params.handle, asFollower),
      ),
      readProfilePreview({ data: params.handle }),
    ])
    const first = pages.pages[0] ?? null
    if (first === 'unknown' || first === null)
      context.queryClient.removeQueries({ queryKey: query.queryKey })
    if (first === 'unknown') throw notFound()
    // The engine cannot run here: the page that failed to open.
    if (first === null) throw new Error('profile unavailable')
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
      <ProfileSkeleton back={useProfileBack(handle, owner?.person)} />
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
  const back = useProfileBack(handle, viewer)
  if (page === null) return null
  if (page.asFollower !== undefined)
    return (
      <PublicShell owner={owner} handle={handle}>
        <FollowerProfile page={page} />
      </PublicShell>
    )
  const { profile } = page
  const posted = () => {
    void queryClient.invalidateQueries({ queryKey: query.queryKey })
    return false
  }
  return (
    <PublicShell owner={owner} handle={handle}>
      <PostAnswers onAnswer={posted}>
        <ProfileScreen
          profile={profile}
          own={viewer === profile.handle}
          back={back}
          history={
            <History
              handle={profile.handle}
              off={viewer === profile.handle && profile.showHistory === false}
            />
          }
          favorites={<ProfileFavorites favorites={page.favorites} />}
          lists={ownedLists(page, viewer)}
          follow={
            owner &&
            viewer !== profile.handle && (
              <ProfileFollow name={owner.name} profile={profile} />
            )
          }
          notice={
            <ProfileNotices
              search={search}
              hidden={profile.hidden}
              forAdmin={viewer !== profile.handle}
            />
          }
          moderation={
            <ProfileModeration profile={profile} viewer={viewer ?? null} />
          }
        />
      </PostAnswers>
    </PublicShell>
  )
}

function ProfileFollow({
  name,
  profile,
}: {
  name: string
  profile: ProfileView['profile']
}) {
  const { follow } = Route.useLoaderData()
  const search = Route.useSearch()
  return (
    <>
      <p className="text-body-m text-fg-2">Agindo como {name}</p>
      {follow && (
        <FollowButton
          handle={profile.handle}
          name={profile.name}
          following={follow.following}
          notice={search.seguir}
        />
      )}
    </>
  )
}

/** The Perfil's Listas, with "Suas Listas" for their Dona; nothing when she shows none. */
function ownedLists(page: ProfileView, viewer: string | undefined) {
  const { profile } = page
  if (page.lists.length === 0) return undefined
  return (
    <ProfileLists
      lists={page.lists}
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
        lead={PROFILE.memberSince(shortDate(profile.memberSince))}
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
      history={<History handle={profile.handle} asFollower />}
      favorites={<ProfileFavorites favorites={page.favorites} />}
      lists={
        page.lists.length === 0 ? undefined : (
          <ProfileLists
            lists={page.lists}
            href={(list) => publicListPath(profile.handle, list.id)}
          />
        )
      }
    />
  )
}

/** Her Histórico (#1743), a page at a time; on her own Perfil with the switch off, her whole list, under the line that says
 * no one else sees it and where to turn it on. */
function History({
  handle,
  asFollower = false,
  off = false,
}: {
  handle: string
  asFollower?: boolean
  off?: boolean
}) {
  const list = useListPages(profileHistoryQuery(handle, asFollower))
  const read = list.pages.filter((page) => page !== null)
  return (
    <ProfileHistory
      handle={handle}
      history={{
        items: read.flatMap((page) => page.items),
        counts: read[0]?.counts ?? { films: 0, viewings: 0, shows: 0 },
        more: read.at(-1)?.next != null,
      }}
      more={list}
      {...(off && {
        note: (
          <AppLink
            href={myTastePath('conta', 'perfil')}
            className="underline underline-offset-3"
          >
            {WATCH_HISTORY.section.off}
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
