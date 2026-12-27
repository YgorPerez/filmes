import { createServerFn } from '@tanstack/react-start'
import { profileMiddleware } from './owner'
import { sessionLinkSearch } from './paths'
import { countOf, isQueueNotice, isQueueRefusal } from './gallery-search'

/** What a Catálogo search field may look for: films only (Parecido com,
 * an import's row), titles of any kind (#3189), people only (Com, #650), or titles and the entities a
 * Declarado or Veto targets (the Pessoa's page). */
export type CatalogScope = 'films' | 'titles' | 'people' | 'all'

const SCOPES: readonly CatalogScope[] = ['films', 'titles', 'people', 'all']

/** The search a page's `?buscar=` asks for: the text, trimmed, or
 * undefined when there is none. */
export const searchParam = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== ''
    ? value.trim().slice(0, 200)
    : undefined

/** The ids of a comma list that match `pattern`, each once, in order. */
const idsParam =
  (pattern: RegExp) =>
  (value: unknown): string | undefined => {
    if (typeof value !== 'string') return undefined
    const ids = [...new Set(value.split(',').map((id) => id.trim()))].filter(
      (id) => pattern.test(id),
    )
    return ids.length === 0 ? undefined : ids.join(',')
  }

/** The films "Parecido com" already took (`?parecido=tt1,tt2`): only IMDb
 * ids, each once, in order. */
export const similarParam = idsParam(/^tt\d+$/)

/** The people "Com" starts with (`?com=Q1,Q2`, #650): only Wikidata ids, or
 * TMDB's (#3820), each once, in order. */
export const withPeopleParam = idsParam(/^(Q|tmdb-person-)\d+$/)

/** One film's IMDb id from the query (`?filme=tt…`). */
export const filmParam = (value: unknown): string | undefined =>
  typeof value === 'string' && /^tt\d+$/.test(value) ? value : undefined

/** The Catálogo search of a page's `?buscar=` (`catalogSearch`). It reads
 * the Catálogo alone, nothing of a Pessoa, so a visitor's "Com" in
 * Explorar's filter sheet has it too (map #2059); a child's profile finds only
 * what is within her limit (#3677). */
const readCatalogSearch = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((value: unknown) => {
    const { query, scope } = (value ?? {}) as Record<string, unknown>
    const text = searchParam(query)
    if (text === undefined) throw new Error('query required')
    return {
      query: text,
      scope: SCOPES.find((s) => s === scope) ?? 'all',
    } as const
  })
  .handler(async ({ data }) => {
    const { appCatalogSearch } = await import('#/platform/people')
    return appCatalogSearch(data.query, data.scope)
  })

/** The search for a page's loader: none without `?buscar=`. */
export const searchFor = (query: string | undefined, scope: CatalogScope) =>
  query === undefined
    ? Promise.resolve(null)
    : readCatalogSearch({ data: { query, scope } })

// The Indicação's address (#506), `/participar/indicar`, shared by the pages and the server, so nothing here imports
// the engine.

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

// The query of the queue page (Meu gosto's `fila`), for its route and the screen's tests.

/** A queued film's id or name as the query carries it. */
const textOf = (value: unknown) =>
  typeof value === 'string' && value.trim() !== ''
    ? value.trim().slice(0, 200)
    : undefined

/** The Pessoa whose import sent the Dono to the queue (`de`, #274): a
 * slug, so the back pill goes to her import. */
export const queueFrom = (value: unknown) =>
  typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(value)
    ? value
    : undefined

/** The queue page's query, as its route keeps it: what the last decision
 * did (`feito`, with `resolvidos` and `restam`, and the film it was on,
 * `item` and `titulo`) or why not (`erro`); and whose import sent her
 * there (`de`). */
export const queueSearch = (search: Record<string, unknown>) => ({
  feito: isQueueNotice(search.feito) ? search.feito : undefined,
  erro: isQueueRefusal(search.erro) ? search.erro : undefined,
  resolvidos: countOf(search.resolvidos),
  restam: countOf(search.restam),
  item: textOf(search.item),
  titulo: textOf(search.titulo),
  de: queueFrom(search.de),
})
