import { createFileRoute, notFound } from '@tanstack/react-router'
import { PROFILE_HEADERS, readDiaryEntryPage } from '#/content/profile'
import { commentParam, isReactionAnswer } from '#/content/reaction-form'
import { readReactions } from '#/content/reactions'
import { DiaryEntryScreen } from '#/ui/diary-entry-page'
import { NotFound } from '#/ui/lost'
import { AppShell, OutsideShell } from '#/ui/shell'

// One entry of a Pessoa's Diário (#602, map #459), with its Curtidas and
// comments: open to whoever sees her Perfil, outside `_owner` as the
// Perfil is. An entry she cannot see, of someone else or gone, is the 404.
// Never indexed.
export const Route = createFileRoute('/u/$handle/diario/$id')({
  validateSearch: (search: Record<string, unknown>) => ({
    reacao: isReactionAnswer(search.reacao) ? search.reacao : undefined,
    comentario: commentParam(search.comentario),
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
  component: EntryRoute,
})

/** The pt-BR 404, in the frame of whoever looks. */
function EntryNotFound() {
  const { owner } = Route.useRouteContext()
  if (!owner)
    return (
      <OutsideShell>
        <NotFound owner={false} />
      </OutsideShell>
    )
  return (
    <AppShell owner={owner} path="" alert={null}>
      <NotFound />
    </AppShell>
  )
}

function EntryRoute() {
  const { owner } = Route.useRouteContext()
  const { page, reactions } = Route.useLoaderData()
  const { reacao, comentario } = Route.useSearch()
  const screen = (
    <DiaryEntryScreen
      author={page.author}
      entry={page.entry}
      reactions={reactions}
      answer={reacao}
      editing={comentario}
    />
  )
  if (!owner) return <OutsideShell signIn>{screen}</OutsideShell>
  return (
    <AppShell owner={owner} path="" alert={null}>
      {screen}
    </AppShell>
  )
}
