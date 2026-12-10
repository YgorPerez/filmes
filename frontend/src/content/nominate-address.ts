import { searchParam } from './catalog-search'
import { sessionLinkSearch } from './session-link-address'

// The Indicação's address (#506), `/participar/indicar`, shared by the
// pages and the server, so nothing here imports the engine.

/** The check's mark of the film she already nominated (#1298): no
 * refusal, and no Indicar either. */
export const YOUR_NOMINATION = 'sua-indicacao'

/** Where a nomination posts. */
export const NOMINATE_POST = '/participar/indicar/enviar'

/** The post's answer to the page's script (#1077): the film went in and
 * the film list to go to, the engine's refusal, or a failure. */
export type LinkNominateReply =
  | { readonly next: string }
  | { readonly refused: string }
  | { readonly error: true }

/** `/participar/indicar`, with the link's key and the chosen Presente. */
export function nominatePath(
  session: string,
  token: string,
  person: string,
): string {
  const query = new URLSearchParams({
    sessao: session,
    chave: token,
    presente: person,
  })
  return `/participar/indicar?${query}`
}

/** The page's search: the link's, the film search (`buscar`), why the
 * engine refused the film (`recusa`, as it said it) and `erro` when the
 * nomination failed for another reason. */
export const nominateSearch = (search: Record<string, unknown>) => ({
  ...sessionLinkSearch(search),
  buscar: searchParam(search.buscar),
  recusa:
    typeof search.recusa === 'string' && search.recusa !== ''
      ? search.recusa.slice(0, 300)
      : undefined,
  erro: search.erro === 1 || search.erro === '1' ? (1 as const) : undefined,
})

/** The Indicação of the link `sessionLink` as `person`: the Dono's, from
 * her Cartaz. The link opens it as her only while she is logged in. */
export function ownNominatePath(sessionLink: string, person: string): string {
  const query = new URL(sessionLink).searchParams
  return nominatePath(
    query.get('sessao') ?? '',
    query.get('chave') ?? '',
    person,
  )
}
