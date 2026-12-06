import { createFileRoute } from '@tanstack/react-router'
import { isNoteToken } from '#/content/billboard-reply'
import { isSessionEditRefusal } from '#/content/session-edit'
import { readSessionEdit } from '#/content/session-edit-page'
import { SessionEditScreen } from '#/ui/session-edit'

export const Route = createFileRoute('/_owner/sessoes/$sessao/pedido')({
  validateSearch: (search) => ({
    erro: isSessionEditRefusal(search.erro) ? search.erro : undefined,
    // "Continuar nela" (#548): the new Session's choices, in a note.
    nota: isNoteToken(search.nota) ? search.nota : undefined,
  }),
  loaderDeps: ({ search }) => ({ nota: search.nota }),
  loader: ({ params, deps }) =>
    readSessionEdit({ data: { session: params.sessao, note: deps.nota } }),
  component: SessionEditRoute,
})

function SessionEditRoute() {
  const { sessao } = Route.useParams()
  const { erro } = Route.useSearch()
  return (
    <SessionEditScreen
      id={sessao}
      page={Route.useLoaderData()}
      refusal={erro}
    />
  )
}
