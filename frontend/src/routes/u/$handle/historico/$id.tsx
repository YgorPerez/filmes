import { createFileRoute, notFound } from '@tanstack/react-router'
import { moderationSearch } from '#/content/moderation-form'
import { PROFILE_HEADERS, readDiaryEntryPage } from '#/content/profile'
import {
  commentParam,
  diaryEntryPath,
  isReactionAnswer,
} from '#/content/reaction-form'
import { readReactions } from '#/content/reactions'
import { CommentModeration } from '#/ui/comment-moderation'
import { DiaryEntryScreen, DiaryEntrySkeleton } from '#/ui/diary-entry-page'
import { ModerationNotice } from '#/ui/moderation-notice'
import { PublicNotFound, PublicShell } from '#/ui/shell'

// One entry of a Pessoa's Diário (#602, map #459), with its Curtidas and
// comments, at its place in her Histórico (#1743, map #1740; the old
// `/u/<h>/diario/<id>` comes here; #1747 gives every watch a page here): open to whoever sees her Perfil, outside `_owner` as the
// Perfil is. An entry she cannot see (private, closed Perfil, a Bloqueio
// either way, Oculto), of someone else or gone, is the 404. Never indexed.
// Denunciar and an admin's Ocultar on a comment post to `/moderacao/acao`
// (#604), which comes back here with `?moderacao=`.
export const Route = createFileRoute('/u/$handle/historico/$id')({
  validateSearch: (search: Record<string, unknown>) => ({
    reacao: isReactionAnswer(search.reacao) ? search.reacao : undefined,
    comentario: commentParam(search.comentario),
    ...moderationSearch(search),
  }),
  loader: async ({ params }) => {
    const [page, reactions] = await Promise.all([
      readDiaryEntryPage({ data: { handle: params.handle, id: params.id } }),
      readReactions({ data: { target: `diary:${params.id}` } }),
    ])
    if (page === 'unknown') throw notFound()
    // The engine cannot run here: the page that failed to open.
    if (page === null) throw new Error('diary entry unavailable')
    // A private entry takes no Curtida nor comment.
    return {
      page,
      reactions: page.entry.visibility === 'public' ? reactions : null,
    }
  },
  head: () => ({ meta: [{ name: 'robots', content: 'noindex' }] }),
  headers: () => PROFILE_HEADERS,
  notFoundComponent: EntryNotFound,
  pendingComponent: EntryPending,
  component: EntryRoute,
})

/** The pt-BR 404, in the frame of whoever looks. */
function EntryNotFound() {
  return <PublicNotFound owner={Route.useRouteContext().owner} />
}

function EntryPending() {
  return (
    <PublicShell
      owner={Route.useRouteContext().owner}
      handle={Route.useParams().handle}
    >
      <DiaryEntrySkeleton />
    </PublicShell>
  )
}

function EntryRoute() {
  const { owner } = Route.useRouteContext()
  const { page, reactions } = Route.useLoaderData()
  const search = Route.useSearch()
  const back = diaryEntryPath(page.author.handle, page.entry.id)
  return (
    <PublicShell owner={owner} handle={page.author.handle}>
      <DiaryEntryScreen
        author={page.author}
        entry={page.entry}
        cover={page.cover}
        linked={Boolean(owner)}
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
