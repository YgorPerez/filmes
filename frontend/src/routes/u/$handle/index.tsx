import { AppLink } from '#/ui/app-link'
import { createFileRoute, notFound } from '@tanstack/react-router'
import { followNotice, readFollowState } from '#/content/follows'
import { asFollowerSearch, PROFILE_HEADERS } from '#/content/profile'
import { MY_LISTS, publicListPath } from '#/content/list-form'
import { moderationSearch } from '#/content/moderation-form'
import { FollowButton } from '#/ui/follow-button'
import { FollowerViewBar } from '#/ui/follower-view-bar'
import { useListPages } from '#/ui/kit/infinite-list'
import { PostAnswers } from '#/ui/kit/mutation-form'
import { HiddenProfileNotice, ModerationNotice } from '#/ui/moderation-notice'
import { ProfileLists, ProfileScreen, ProfileSkeleton } from '#/ui/profile'
import { ProfileFavorites } from '#/ui/profile-favorites'
import { ProfileModeration } from '#/ui/profile-moderation'
import { PublicNotFound, PublicShell } from '#/ui/shell'
import { SocialPage } from '#/ui/social-page'
import { shortDate } from '#/ui/dates'
import { PROFILE } from '#/ui/profile.copy'
import {
  profileQuery,
  profileView,
  profileWatchedQuery,
  type ProfileView,
} from '#/ui/social-queries'
import { ProfileWatched } from '#/ui/watched-films'
import { WATCHED } from '#/ui/watched-films.copy'
import { myTastePath } from '#/content/my-taste-tabs'

// A Pessoa's Perfil (#594, map #459), open to anyone and outside `_owner`:
// a visitor reads it in the bar with "filmes" and Entrar, a Dono in the app
// shell with no tab marked, with the follow button on another's (#599). A
// closed Perfil, a Pessoa without her own Conta and an unknown handle are
// the same 404. Never indexed (`noindex`, in the head and the header).
// Denunciar and Bloquear (#604) post to `/moderacao/acao`, which comes back
// here with `?moderacao=`. Her Diário grows as it scrolls, in an infinite
// query whose first page is the whole Perfil (#895, map #887); an old link
// with `?pagina=` opens the first page, and a post reads the Perfil again.
// `?como=seguidor` on her own Perfil (#1683, map #1676) reads it as one of
// her followers does, under a bar that says so: no "só você", no private
// entry, no control of hers; on anyone else's it is ignored. "Já viu"
// (#1681) comes after the Diário, in its own infinite query by the
// engine's cursor, the same in both views: no private entry is in it.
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
    const [pages, follow] = await Promise.all([
      context.queryClient.ensureInfiniteQueryData(query),
      readFollowState({ data: { handle: params.handle } }),
      context.queryClient.ensureInfiniteQueryData(
        profileWatchedQuery(params.handle, asFollower),
      ),
    ])
    const first = pages.pages[0] ?? null
    if (first === 'unknown' || first === null)
      context.queryClient.removeQueries({ queryKey: query.queryKey })
    if (first === 'unknown') throw notFound()
    // The engine cannot run here: the page that failed to open.
    if (first === null) throw new Error('profile unavailable')
    return { follow }
  },
  head: () => ({ meta: [{ name: 'robots', content: 'noindex' }] }),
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
  return (
    <PublicShell
      owner={Route.useRouteContext().owner}
      handle={Route.useParams().handle}
    >
      <ProfileSkeleton />
    </PublicShell>
  )
}

function ProfileRoute() {
  const { owner, queryClient } = Route.useRouteContext()
  const { handle } = Route.useParams()
  const { follow } = Route.useLoaderData()
  const search = Route.useSearch()
  const asFollower = asFollowerOf(handle, owner?.person, search.como)
  const query = profileQuery(handle, asFollower)
  const list = useListPages(query)
  const page = profileView(list.pages)
  if (page === null) return null
  if (page.asFollower !== undefined)
    return (
      <PublicShell owner={owner} handle={handle}>
        <FollowerProfile page={page} more={list} />
      </PublicShell>
    )
  const { profile } = page
  const viewer = owner?.person ?? null
  // A post (Seguir, Denunciar) changed what the Perfil counts: it is read
  // again as the page goes to the answer.
  const posted = () => {
    void queryClient.invalidateQueries({ queryKey: query.queryKey })
    return false
  }
  return (
    <PublicShell owner={owner} handle={handle}>
      <PostAnswers onAnswer={posted}>
        <ProfileScreen
          profile={profile}
          diary={page.diary}
          more={list}
          own={viewer === profile.handle}
          watched={
            <Watched
              handle={profile.handle}
              off={viewer === profile.handle && profile.showWatched === false}
            />
          }
          favorites={<ProfileFavorites favorites={page.favorites} />}
          lists={
            page.lists.length === 0 ? undefined : (
              <ProfileLists
                lists={page.lists}
                href={(list) => publicListPath(profile.handle, list.id)}
                {...(viewer === profile.handle && { mine: MY_LISTS })}
              />
            )
          }
          follow={
            follow && (
              <FollowButton
                handle={profile.handle}
                name={profile.name}
                following={follow.following}
                notice={search.seguir}
              />
            )
          }
          notice={
            <ProfileNotices
              search={search}
              hidden={profile.hidden}
              forAdmin={viewer !== profile.handle}
            />
          }
          moderation={<ProfileModeration profile={profile} viewer={viewer} />}
        />
      </PostAnswers>
    </PublicShell>
  )
}

/** Her own Perfil as one of her followers sees it (#1683): the bar over
 * it and what they see, with nothing of hers to do; when no one else sees
 * it, the bar alone says so. */
function FollowerProfile({
  page,
  more,
}: {
  page: ProfileView
  more: ReturnType<typeof useListPages>
}) {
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
      diary={page.diary}
      more={more}
      banner={<FollowerViewBar state="open" back={back} />}
      watched={<Watched handle={profile.handle} asFollower />}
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

/** Her "Já viu" (#1681), a page at a time; on her own Perfil with the
 * switch off, the line that says so and where to turn it on. */
function Watched({
  handle,
  asFollower = false,
  off = false,
}: {
  handle: string
  asFollower?: boolean
  off?: boolean
}) {
  const list = useListPages(profileWatchedQuery(handle, asFollower))
  const read = list.pages.filter((page) => page !== null)
  const films = read.flatMap((page) => page.films)
  return (
    <ProfileWatched
      handle={handle}
      films={films}
      total={read[0]?.total ?? 0}
      hasMore={read.at(-1)?.next != null}
      more={list}
      {...(off && {
        note: (
          <AppLink
            href={myTastePath('conta', 'perfil')}
            className="underline underline-offset-3"
          >
            {WATCHED.section.off}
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
