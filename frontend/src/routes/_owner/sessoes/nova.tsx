import { createFileRoute } from '@tanstack/react-router'
import { isNoteToken } from '#/content/billboard-reply'
import {
  searchFor,
  searchParam,
  similarParam,
  withPeopleParam,
} from '#/content/catalog-search'
import { isPersonCreateRefusal } from '#/content/person-create'
import { isSessionRequestRefusal } from '#/content/session-request'
import {
  draftFor,
  readRequestOptions,
  readStaleSessions,
} from '#/content/sessions'
import { NewSession } from '#/ui/new-session'
import { isStepScreen } from '#/content/request-steps'

export const Route = createFileRoute('/_owner/sessoes/nova')({
  validateSearch: (search) => ({
    erro: isSessionRequestRefusal(search.erro) ? search.erro : undefined,
    buscar: searchParam(search.buscar),
    parecido: similarParam(search.parecido),
    // The name page's "Nova Sessão com" (#650): the people of "Com".
    com: withPeopleParam(search.com),
    // A show page's "Nova Sessão parecida com esta" (#930): of Séries de TV.
    tipo: search.tipo === 'serie' ? ('serie' as const) : undefined,
    nota: isNoteToken(search.nota) ? search.nota : undefined,
    // The home's "Refazer com": the form filled as that Sessão asked.
    repetir:
      typeof search.repetir === 'string' && search.repetir !== ''
        ? search.repetir
        : undefined,
    presentes: peopleParam(search.presentes),
    // A Casa page's "Abrir uma Sessão pela Casa" (#973): filled as its chip.
    casa:
      typeof search.casa === 'string' && /^[\w-]{1,64}$/.test(search.casa)
        ? search.casa
        : undefined,
    // The screen of Pedir filme step by step (#1480).
    passo: isStepScreen(search.passo) ? search.passo : undefined,
    // "Limpar" on the summary: the saved draft goes (#1690).
    limpar: search.limpar === 'sim' ? ('sim' as const) : undefined,
    // "Salvar como Programa" went through (#635).
    programa: search.programa === 'salvo' ? ('salvo' as const) : undefined,
    // "Acrescentar" under "Quem vai assistir?" (#971): the Pessoa it made,
    // or why not with the name typed.
    pessoa: peopleParam(search.pessoa),
    'pessoa-erro': isPersonCreateRefusal(search['pessoa-erro'])
      ? search['pessoa-erro']
      : undefined,
    'pessoa-nome':
      typeof search['pessoa-nome'] === 'string' && search['pessoa-nome'] !== ''
        ? search['pessoa-nome'].slice(0, 100)
        : undefined,
  }),
  loaderDeps: ({ search }) => ({
    buscar: search.buscar,
    nota: search.nota,
    repetir: search.repetir,
    casa: search.casa,
  }),
  // A step of the flow (#1480) changes only `?passo=`: the page stays as
  // it is, without reading it again.
  shouldReload: ({ cause }) => cause !== 'stay',
  loader: async ({ deps }) => {
    // Every step starts empty (#1480): with nothing asked, no Casa nor
    // anything of her last Session.
    const [options, search, draft, stale] = await Promise.all([
      readRequestOptions(),
      searchFor(deps.buscar, 'films'),
      draftFor(deps.nota, deps.repetir, deps.casa),
      readStaleSessions(),
    ])
    return { options, search, draft, stale }
  },
  component: NewSessionPage,
})

/** `?presentes=bruno,iara`: the group to start with (#272). Kept as the
 * text it came in: an array here would be written back to the URL as JSON,
 * and the server's redirect to that URL lost the group. */
function peopleParam(value: unknown): string | undefined {
  const text = Array.isArray(value) ? value.join(',') : value
  if (typeof text !== 'string') return undefined
  const slugs = text.split(',').filter((slug) => /^[\w-]{1,64}$/.test(slug))
  return slugs.length > 0 ? slugs.slice(0, 20).join(',') : undefined
}

function NewSessionPage() {
  const {
    erro,
    parecido,
    com,
    tipo,
    nota,
    repetir,
    casa,
    presentes,
    programa,
    passo,
    pessoa,
    'pessoa-erro': personRefusal,
    'pessoa-nome': personTyped,
    limpar,
  } = Route.useSearch()
  const { options, search, draft, stale } = Route.useLoaderData()
  return (
    <NewSession
      options={options}
      draft={draft}
      note={draft ? (nota ?? repetir) : undefined}
      refusal={erro}
      search={search}
      similar={parecido}
      withPeople={com}
      kind={tipo === 'serie' ? 'show' : undefined}
      attendees={presentes?.split(',')}
      programSaved={programa === 'salvo'}
      added={{ person: pessoa, refusal: personRefusal, typed: personTyped }}
      stale={stale}
      step={passo}
      clearDraft={limpar === 'sim'}
      replaceDraft={Boolean(casa || repetir)}
    />
  )
}
