import { createFileRoute, notFound } from '@tanstack/react-router'
import { moderationSearch } from '#/content/moderation-form'
import { PROFILE_HEADERS } from '#/content/profile'
import {
  commentParam,
  isReactionAnswer,
  watchedPath,
} from '#/content/reaction-form'
import { readReactions } from '#/content/reactions'
import { readWatchedPage } from '#/content/watched-page'
import { CommentModeration } from '#/ui/comment-moderation'
import { ModerationNotice } from '#/ui/moderation-notice'
import { PublicNotFound, PublicShell } from '#/ui/shell'
import { WatchedScreen, WatchedSkeleton } from '#/ui/watched-page'

// One film of a Pessoa's "Já viu" (#1682, map #1676), with her Nota, her
// Sessão nights and its Curtidas and comments (`seen:<slug>.<film>`, #1678):
// open to whoever sees it on her Perfil, outside `_owner` as the Perfil
// is. A closed Perfil, her switch off, a film not in her Já viu, a Bloqueio
// either way or an Oculto mark of someone else's is the Perfil's 404.
// Never indexed. Denunciar and an admin's Ocultar post to
// `/moderacao/acao`, which comes back here with `?moderacao=`.
export const Route = createFileRoute('/u/$handle/viu/$film')({
  validateSearch: (search: Record<string, unknown>) => ({
    reacao: isReactionAnswer(search.reacao) ? search.reacao : undefined,
    comentario: commentParam(search.comentario),
    ...moderationSearch(search),
  }),
  loader: async ({ params }) => {
    const [page, reactions] = await Promise.all([
      readWatchedPage({ data: { handle: params.handle, film: params.film } }),
      readReactions({
        data: { target: `seen:${params.handle}.${params.film}` },
      }),
    ])
    if (page === 'unknown') throw notFound()
    // The engine cannot run here: the page that failed to open.
    if (page === null) throw new Error('watched mark unavailable')
    return { page, reactions }
  },
  head: () => ({ meta: [{ name: 'robots', content: 'noindex' }] }),
  headers: () => PROFILE_HEADERS,
  notFoundComponent: WatchedNotFound,
  pendingComponent: WatchedPending,
  component: WatchedRoute,
})

/** The pt-BR 404, in the frame of whoever looks. */
function WatchedNotFound() {
  return <PublicNotFound owner={Route.useRouteContext().owner} />
}

function WatchedPending() {
  return (
    <PublicShell
      owner={Route.useRouteContext().owner}
      handle={Route.useParams().handle}
    >
      <WatchedSkeleton />
    </PublicShell>
  )
}

function WatchedRoute() {
  const { owner } = Route.useRouteContext()
  const { page, reactions } = Route.useLoaderData()
  const search = Route.useSearch()
  const back = watchedPath(page.mark.handle, page.mark.film)
  return (
    <PublicShell owner={owner} handle={page.mark.handle}>
      <WatchedScreen
        mark={page.mark}
        cover={page.cover}
        viewer={owner ? { person: owner.person, admin: owner.admin } : null}
        reactions={reactions}
        answer={search.reacao}
        editing={search.comentario}
        notice={
          <ModerationNotice
            notice={search.moderacao}
            refusal={search['moderacao-erro']}
          />
        }
        moderation={(said) => (
          <CommentModeration said={said} owner={owner} back={back} />
        )}
      />
    </PublicShell>
  )
}
