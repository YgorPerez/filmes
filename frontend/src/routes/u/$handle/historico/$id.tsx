import { createFileRoute, notFound } from '@tanstack/react-router'
import { moderationSearch } from '#/content/moderation-form'
import { PROFILE_HEADERS, readHistoryWatchPage } from '#/content/profile'
import {
  commentParam,
  historyWatchPath,
  watchPagePath,
  isReactionAnswer,
} from '#/content/reaction-form'
import { readReactions } from '#/content/reactions'
import { CommentModeration } from '#/ui/comment-moderation'
import { HistoryDayScreen } from '#/ui/history-day-page'
import {
  HistoryWatchScreen,
  HistoryWatchSkeleton,
} from '#/ui/history-watch-page'
import { ModerationNotice } from '#/ui/moderation-notice'
import { PublicNotFound, PublicShell } from '#/ui/shell'

// One watch of a Pessoa's Histórico (#1743, map #1740), with its Curtidas
// and comments (#602, map #459), by its id or by the id of the Diário entry
// it was (#1744; the old `/u/<h>/diario/<id>` comes here), or one import day
// of it, `<kind>.<day>` (#1747): open to whoever
// sees her Perfil, outside `_owner` as the Perfil is. A watch he cannot see
// ("só eu", closed Perfil, a Bloqueio either way, Oculto, her Histórico
// off), of someone else or gone, is the 404. Never indexed.
// Denunciar and an admin's Ocultar on a comment post to `/moderacao/acao`
// (#604), which comes back here with `?moderacao=`.
export const Route = createFileRoute('/u/$handle/historico/$id')({
  validateSearch: (search: Record<string, unknown>) => ({
    reacao: isReactionAnswer(search.reacao) ? search.reacao : undefined,
    comentario: commentParam(search.comentario),
    ...moderationSearch(search),
  }),
  loader: async ({ params }) => {
    const page = await readHistoryWatchPage({
      data: { handle: params.handle, id: params.id },
    })
    if (page === 'unknown') throw notFound()
    // The engine cannot run here: the page that failed to open.
    if (page === null) throw new Error('history watch unavailable')
    // A "só eu" watch takes no Curtida nor comment.
    const item = page.kind === 'day' ? page.day : page.watch
    const reactions =
      item.visibility === 'public'
        ? await readReactions({ data: { target: item.target } })
        : null
    return { page, reactions }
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
      <HistoryWatchSkeleton />
    </PublicShell>
  )
}

function EntryRoute() {
  const { owner } = Route.useRouteContext()
  const { page, reactions } = Route.useLoaderData()
  const search = Route.useSearch()
  const notice = (
    <ModerationNotice
      notice={search.moderacao}
      refusal={search['moderacao-erro']}
    />
  )
  if (page.kind === 'day') {
    const back = historyWatchPath(page.author.handle, page.day.id)
    return (
      <PublicShell owner={owner} handle={page.author.handle}>
        <HistoryDayScreen
          author={page.author}
          day={page.day}
          reactions={reactions}
          answer={search.reacao}
          editing={search.comentario}
          notice={notice}
          moderation={(said) => (
            <CommentModeration said={said} owner={owner} back={back} />
          )}
        />
      </PublicShell>
    )
  }
  const back = watchPagePath(page.author.handle, page.watch)
  return (
    <PublicShell owner={owner} handle={page.author.handle}>
      <HistoryWatchScreen
        author={page.author}
        watch={page.watch}
        cover={page.cover}
        linked={Boolean(owner)}
        reactions={reactions}
        answer={search.reacao}
        editing={search.comentario}
        notice={notice}
        moderation={(said) => (
          <CommentModeration said={said} owner={owner} back={back} />
        )}
      />
    </PublicShell>
  )
}
