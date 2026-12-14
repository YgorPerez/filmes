import { createFileRoute } from '@tanstack/react-router'
import { isNoteToken } from '#/content/billboard-reply'
import { isSessionEditRefusal } from '#/content/session-edit'
import { filterWords, readSessionEdit } from '#/content/session-edit-page'
import { SessionEditScreen } from '#/ui/session-edit'
import { isStepScreen } from '#/content/session-request'

export const Route = createFileRoute('/_owner/sessoes/$sessao/pedido')({
  validateSearch: (search) => ({
    erro: isSessionEditRefusal(search.erro) ? search.erro : undefined,
    // "Continuar nela" (#548) and "Salvar como Programa" (#635): the
    // form's choices, in a note; `programa=salvo`: the Programa was saved.
    nota: isNoteToken(search.nota) ? search.nota : undefined,
    programa: search.programa === 'salvo' ? ('salvo' as const) : undefined,
    // The list filters the Cartaz's acrescentar read (#1221): the form
    // comes with them added.
    filtro: filterWords(search.filtro),
    // The screen of the steps (#1481): the summary with none.
    passo: isStepScreen(search.passo) ? search.passo : undefined,
  }),
  loaderDeps: ({ search }) => ({ nota: search.nota, filtro: search.filtro }),
  loader: ({ params, deps }) =>
    readSessionEdit({
      data: { session: params.sessao, note: deps.nota, filters: deps.filtro },
    }),
  component: SessionEditRoute,
})

function SessionEditRoute() {
  const { sessao } = Route.useParams()
  const { erro, nota, programa, passo } = Route.useSearch()
  return (
    <SessionEditScreen
      id={sessao}
      page={Route.useLoaderData()}
      refusal={erro}
      note={nota}
      programSaved={programa === 'salvo'}
      step={passo}
    />
  )
}
