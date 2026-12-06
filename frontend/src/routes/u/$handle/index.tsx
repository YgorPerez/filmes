import { createFileRoute, notFound } from '@tanstack/react-router'
import { followNotice, readFollowState } from '#/content/follows'
import {
  PROFILE_HEADERS,
  profilePageNumber,
  readProfilePage,
} from '#/content/profile'
import { MY_LISTS, publicListPath } from '#/content/list-form'
import { ListShelf } from '#/ui/film-list'
import { FILM_LIST } from '#/ui/film-list.copy'
import { moderationSearch } from '#/content/moderation-form'
import { FollowButton } from '#/ui/follow-button'
import { HiddenNotice } from '#/ui/hidden-notice'
import { ModerationStatus } from '#/ui/moderation-status'
import { ProfileScreen } from '#/ui/profile'
import { ProfileModeration } from '#/ui/profile-moderation'
import { PublicNotFound, PublicShell } from '#/ui/shell'

// A Pessoa's Perfil (#594, map #459), open to anyone and outside `_owner`:
// a visitor reads it in the bar with "filmes" and Entrar, a Dono in the app
// shell with no tab marked, with the follow button on another's (#599). A
// closed Perfil, a Pessoa without her own Conta and an unknown handle are
// the same 404. Never indexed (`noindex`, in the head and the header).
// Denunciar and Bloquear (#604) post to `/moderacao/acao`, which comes back
// here with `?moderacao=`.
export const Route = createFileRoute('/u/$handle/')({
  validateSearch: (search: Record<string, unknown>) => ({
    pagina:
      search.pagina === undefined
        ? undefined
        : profilePageNumber(search.pagina),
    seguir: followNotice(search.seguir),
    ...moderationSearch(search),
  }),
  loaderDeps: ({ search }) => ({ page: search.pagina ?? 1 }),
  loader: async ({ params, deps }) => {
    const [page, follow] = await Promise.all([
      readProfilePage({ data: { handle: params.handle, page: deps.page } }),
      readFollowState({ data: { handle: params.handle } }),
    ])
    if (page === 'unknown') throw notFound()
    // The engine cannot run here: the page that failed to open.
    if (page === null) throw new Error('profile unavailable')
    return { page, follow }
  },
  head: () => ({ meta: [{ name: 'robots', content: 'noindex' }] }),
  headers: () => PROFILE_HEADERS,
  notFoundComponent: ProfileNotFound,
  component: ProfileRoute,
})

/** The pt-BR 404, in the frame of whoever looks. */
function ProfileNotFound() {
  return <PublicNotFound owner={Route.useRouteContext().owner} />
}

function ProfileRoute() {
  const { owner } = Route.useRouteContext()
  const { page, follow } = Route.useLoaderData()
  const search = Route.useSearch()
  const { profile } = page
  const viewer = owner?.person ?? null
  return (
    <PublicShell owner={owner}>
      <ProfileScreen
        profile={profile}
        diary={page.diary}
        lists={
          <ListShelf
            lists={page.lists}
            href={(list) => publicListPath(profile.handle, list.id)}
            more={
              viewer === profile.handle
                ? { href: MY_LISTS, text: FILM_LIST.shelf.mine }
                : undefined
            }
          />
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
          <>
            <ModerationStatus
              notice={search.moderacao}
              refusal={search['moderacao-erro']}
            />
            {profile.hidden && (
              <HiddenNotice
                hidden={profile.hidden}
                forAdmin={viewer !== profile.handle}
              />
            )}
          </>
        }
        moderation={<ProfileModeration profile={profile} viewer={viewer} />}
      />
    </PublicShell>
  )
}
