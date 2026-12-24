import { createFileRoute } from '@tanstack/react-router'
import { kindOfFields } from '@filmes/finder/ask-words'
import { isNoteToken } from '#/content/owner'
import {
  searchFor,
  searchParam,
  similarParam,
  withPeopleParam,
} from '#/content/catalog-search'
import { isPersonCreateRefusal } from '#/content/new-person-search'
import { isSessionRequestRefusal } from '#/content/session-request'
import {
  draftFor,
  readRequestOptions,
  readStaleSessions,
} from '#/content/sessions'
import { NewSession } from '#/ui/new-session'

export const Route = createFileRoute('/_owner/sessoes/nova')({
  validateSearch: (search) => ({
    erro: isSessionRequestRefusal(search.erro) ? search.erro : undefined,
    buscar: searchParam(search.buscar),
    parecido: similarParam(search.parecido),
    // The name page's "O que assistir com" (#650): the people of "Com".
    com: withPeopleParam(search.com),
    // A show page's "Nova Sessão parecida com esta" (#930): of Séries de TV;
    // an anime's (#3190), of the Anime of its kind, Séries when `anime` is
    // absent.
    tipo:
      search.tipo === 'serie' || search.tipo === 'anime'
        ? search.tipo
        : undefined,
    anime: search.anime === 'filme' ? ('filme' as const) : undefined,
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
    // "Limpar": the saved draft goes (#1690).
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
  loader: async ({ deps }) => {
    // The form starts empty (#1480): with nothing asked, no Casa nor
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
    anime,
    nota,
    repetir,
    casa,
    presentes,
    programa,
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
      kind={kindOfFields(tipo, anime)}
      attendees={presentes?.split(',')}
      programSaved={programa === 'salvo'}
      added={{ person: pessoa, refusal: personRefusal, typed: personTyped }}
      stale={stale}
      clearDraft={limpar === 'sim'}
      replaceDraft={Boolean(casa || repetir)}
    />
  )
}
