import { createFileRoute, notFound } from '@tanstack/react-router'
import { followNotice, readFollowState } from '#/content/follows'
import { PROFILE_HEADERS } from '#/content/profile'
import { MY_LISTS, publicListPath } from '#/content/list-form'
import { moderationSearch } from '#/content/moderation-form'
import { FollowButton } from '#/ui/follow-button'
import { useListPages } from '#/ui/kit/infinite-list'
import { PostAnswers } from '#/ui/kit/post-form'
import { HiddenProfileNotice, ModerationNotice } from '#/ui/moderation-notice'
import { ProfileLists, ProfileScreen, ProfileSkeleton } from '#/ui/profile'
import { ProfileFavorites } from '#/ui/profile-favorites'
import { ProfileModeration } from '#/ui/profile-moderation'
import { PublicNotFound, PublicShell } from '#/ui/shell'
import { profileQuery, profileView } from '#/ui/social-queries'

// A Pessoa's Perfil (#594, map #459), open to anyone and outside `_owner`:
// a visitor reads it in the bar with "filmes" and Entrar, a Dono in the app
// shell with no tab marked, with the follow button on another's (#599). A
// closed Perfil, a Pessoa without her own Conta and an unknown handle are
// the same 404. Never indexed (`noindex`, in the head and the header).
// Denunciar and Bloquear (#604) post to `/moderacao/acao`, which comes back
// here with `?moderacao=`. Her Diário grows as it scrolls, in an infinite
// query whose first page is the whole Perfil (#895, map #887); an old link
// with `?pagina=` opens the first page, and a post reads the Perfil again.
export const Route = createFileRoute('/u/$handle/')({
  validateSearch: (search: Record<string, unknown>) => ({
    seguir: followNotice(search.seguir),
    ...moderationSearch(search),
  }),
  loader: async ({ params, context }) => {
    const query = profileQuery(params.handle)
    const [pages, follow] = await Promise.all([
      context.queryClient.ensureInfiniteQueryData(query),
      readFollowState({ data: { handle: params.handle } }),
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
  const query = profileQuery(handle)
  const list = useListPages(query)
  const page = profileView(list.pages)
  if (page === null) return null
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
