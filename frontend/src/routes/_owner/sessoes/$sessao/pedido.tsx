import { createFileRoute } from '@tanstack/react-router'
import { isNoteToken } from '#/content/billboard-reply'
import { isSessionEditRefusal, withEditDraft } from '#/content/session-edit'
import { readSessionEdit } from '#/content/session-edit-page'
import { draftFor } from '#/content/sessions'
import { SessionEditScreen } from '#/ui/session-edit'

export const Route = createFileRoute('/_owner/sessoes/$sessao/pedido')({
  validateSearch: (search) => ({
    erro: isSessionEditRefusal(search.erro) ? search.erro : undefined,
    // "Salvar como Programa" (#635): the form as she left it, and done.
    nota: isNoteToken(search.nota) ? search.nota : undefined,
    programa: search.programa === 'salvo' ? ('salvo' as const) : undefined,
  }),
  loaderDeps: ({ search }) => ({ nota: search.nota }),
  loader: async ({ params, deps }) => {
    const [page, draft] = await Promise.all([
      readSessionEdit({ data: params.sessao }),
      draftFor(deps.nota),
    ])
    return withEditDraft(page, draft)
  },
  component: SessionEditRoute,
})

function SessionEditRoute() {
  const { sessao } = Route.useParams()
  const { erro, nota, programa } = Route.useSearch()
  return (
    <SessionEditScreen
      id={sessao}
      page={Route.useLoaderData()}
      refusal={erro}
      note={nota}
      programSaved={programa === 'salvo'}
    />
  )
}
