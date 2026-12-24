import { createFileRoute, notFound } from '@tanstack/react-router'
import { publicListPath } from '#/content/session-request'
import { readPublicList } from '#/content/lists'
import { moderationSearch } from '#/content/moderation-search'
import { commentParam, isReactionAnswer } from '#/content/reaction-search'
import { PROFILE_HEADERS } from '#/content/owner'
import { readReactions } from '#/content/household-collection'
import { CommentModeration, Reactions } from '#/ui/profile'
import { FilmListScreen, FilmListSkeleton } from '#/ui/film-list'
import { ModerationNotice } from '#/ui/profile'
import { kindFields, type KindFields } from '@filmes/finder/kind-choices'
import { kindSearch } from '#/content/kinds-address'
import { PublicNotFound, PublicShell } from '#/ui/shell'
import { readListPreview } from '#/content/social-preview'
import { noindexPreviewHead } from '#/ui/route-head'

// A Lista under her Perfil (#596, map #459), open to anyone, as the Perfil
// is: a visitor reads it in the bar with the Finder mark and Entrar, a Dono in the
// app shell. A private Lista, one of a closed Perfil, one under another
// handle and one that does not exist are the same 404. Never indexed. A
// public one has its Curtidas and comments under the films (#602), whose
// Denunciar and Ocultar come back here with `?moderacao=` (#604).
export const Route = createFileRoute('/u/$handle/lista/$id')({
  validateSearch: (search: Record<string, unknown>) => ({
    reacao: isReactionAnswer(search.reacao) ? search.reacao : undefined,
    comentario: commentParam(search.comentario),
    ...moderationSearch(search),
  }),
  loader: async ({ params }) => {
    const [page, reactions, meta] = await Promise.all([
      readPublicList({ data: { handle: params.handle, id: params.id } }),
      readReactions({ data: { target: `list:${params.id}` } }),
      readListPreview({ data: { handle: params.handle, id: params.id } }),
    ])
    if (page === 'unknown') throw notFound()
    // The engine cannot run here: the page that failed to open.
    if (page === null) throw new Error('list unavailable')
    // Her own private Lista takes no Curtida nor comment.
    return {
      page,
      reactions: page.list.visibility === 'public' ? reactions : null,
      meta,
    }
  },
  // Its link preview (#1999), read as a visitor in the loader.
  head: noindexPreviewHead,
  headers: () => PROFILE_HEADERS,
  notFoundComponent: ListNotFound,
  pendingComponent: ListPending,
  component: PublicListRoute,
})

/** The pt-BR 404, in the frame of whoever looks. */
function ListNotFound() {
  return <PublicNotFound owner={Route.useRouteContext().owner} />
}

function ListPending() {
  return (
    <PublicShell
      owner={Route.useRouteContext().owner}
      handle={Route.useParams().handle}
    >
      <FilmListSkeleton />
    </PublicShell>
  )
}

function PublicListRoute() {
  const { owner } = Route.useRouteContext()
  const { page, reactions } = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const back = publicListPath(page.list.owner, page.list.id)
  const goTo = (next: KindFields) =>
    void navigate({
      search: kindSearch(next),
      replace: true,
      resetScroll: false,
    })
  return (
    <PublicShell owner={owner} handle={page.list.owner}>
      <FilmListScreen
        {...page}
        kinds={kindFields(search)}
        onKinds={goTo}
        reactions={
          reactions && (
            <Reactions
              data={reactions}
              back={back}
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
          )
        }
      />
    </PublicShell>
  )
}
