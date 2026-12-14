import { within } from './form-fields'
import { IMPORT_REFUSALS, type ImportRefusal } from './import-action'

// "Tenho um código" on `/participar` (#646): the Session's six characters,
// typed on a TV browser or a borrowed phone instead of the long link,
// post to `/participar/codigo`, which sends her to the link. Shared by the
// page and the server, so nothing here imports the engine.

export const JOIN_CODE_ACTION = '/participar/codigo'

/** The page with the field, for a guest who came by the site instead of
 * the link: `/entrar` and the logged-out 404 lead there (#1037). */
export const JOIN_PATH = '/participar'

/** Why the code did not open a Session, on `/participar` (`codigo`): a
 * told Session, none with it, or too many wrong codes in a minute. */
const JOIN_CODE_REFUSALS = ['contada', 'inexistente', 'espera'] as const
export type JoinCodeRefusal = (typeof JOIN_CODE_REFUSALS)[number]

const isJoinCodeRefusal = within(JOIN_CODE_REFUSALS)

/** The longest wait, in seconds: a minute (#646). */
const MAX_WAIT = 60

/** The seconds of a wait in the address, from 1 to a minute. */
const waitSeconds = (value: unknown): number | undefined => {
  const n = Number(value)
  return Number.isInteger(n) && n >= 1 && n <= MAX_WAIT ? n : undefined
}

/** The refusal `/participar` shows under the field, if any, and with
 * `espera` how many seconds the field stays off (`segundos`, #1425). */
export const joinCodeSearch = (search: Record<string, unknown>) => {
  const codigo = isJoinCodeRefusal(search.codigo) ? search.codigo : undefined
  return {
    codigo,
    segundos: codigo === 'espera' ? waitSeconds(search.segundos) : undefined,
  }
}

/** Back to the field, saying why; a wait says how long. */
export const joinCodeRefusedPath = (
  refusal: JoinCodeRefusal,
  seconds?: number,
): string =>
  `${JOIN_PATH}?codigo=${refusal}${seconds === undefined ? '' : `&segundos=${seconds}`}`

// The Link da Sessão's address (`/participar?sessao=…&chave=…&presente=…`)
// and the headers of its public pages. Shared by the pages and the server
// (`platform/session-link.ts`), so nothing here imports the engine.

export function sessionLinkSearch(search: Record<string, unknown>) {
  return {
    sessao: typeof search.sessao === 'string' ? search.sessao : undefined,
    chave: typeof search.chave === 'string' ? search.chave : undefined,
    presente: typeof search.presente === 'string' ? search.presente : undefined,
  }
}

export type SessionLinkSearch = ReturnType<typeof sessionLinkSearch>

export function sessionLinkPath(
  session: string,
  token: string,
  person?: string,
): string {
  const query = new URLSearchParams({ sessao: session, chave: token })
  if (person !== undefined) query.set('presente', person)
  return `/participar?${query}`
}

/** The link's film list for the chosen Presente, where its child pages go
 * back to; null for a link without its Session and key. */
export function sessionLinkHome({
  sessao,
  chave,
  presente,
}: SessionLinkSearch): string | null {
  return sessao && chave ? sessionLinkPath(sessao, chave, presente) : null
}

/** The pages under the link a name can lead to, keeping the page the
 * link asked for (#275). */
const CHILDREN = new Set([
  '/participar/votar',
  '/participar/perguntas',
  '/participar/indicar',
])

/** The page the link asked for: one of its child pages, else the names. */
export function askedLinkPage(pathname: string): string {
  const path = pathname.replace(/\/$/, '')
  return CHILDREN.has(path) ? path : '/participar'
}

/** Where a name on the link's first screen leads: the page the link asked
 * for, as that Presente. */
export function pickedLinkPath(
  session: string,
  token: string,
  person: string,
  asked: string,
): string {
  return sessionLinkPath(session, token, person).replace(
    '/participar?',
    `${asked}?`,
  )
}

export const sessionLinkHeaders = {
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex',
}

// The group swipe's addresses on the Link da Sessão (#182): the deck page
// (`/participar/votar`), where its form posts (`/participar/votos`), and
// what the post says back in the deck's query. Client-safe.

/** `votado`: the Votos were recorded and the screen stayed as is;
 * `atualizada`: yes votes prompted a redo; `regerada`: a no prompted it;
 * `mais`: her round had no sim, and she is dealt more films (#1529). */
const VOTE_NOTICES = [
  'votado',
  'atualizada',
  'regerada',
  'mais',
  'pedido',
] as const
export type VoteNotice = (typeof VOTE_NOTICES)[number]

/** The films of the batch a deck with no sim brings at its end (#1586). */
export const VOTE_BATCH_SIZE = 5

/** `regerar`: the Votos were recorded, but the redo failed;
 * `indisponivel`: nothing was recorded; `falha`: nothing was recorded, and
 * waiting does not fix it (#258). */
const VOTE_REFUSALS = ['regerar', 'indisponivel', 'falha'] as const
export type VoteRefusal = (typeof VOTE_REFUSALS)[number]

/** A film id of the Catálogo, as the query may carry it. */
const FILM_ID = /^[\w-]{1,40}$/u

/** `mudar`: the deck over every film of the screen, to change her Votos
 * (#275). The router writes it back as `mudar=true` and reads that as
 * `true`, so both spellings hold, or the page loses it (pass 4 F1).
 * `fora`: the films her sim went to after they had left the screen, by
 * id, comma-separated (pass 4 F3).
 * `sim`, `nao`, `gostei`, `naogostei`, `nuncamais`: before the JavaScript,
 * each card's button asks for the deck again with her answers so far in
 * the form's own fields (#1038), and the deck opens on the next card; only
 * the last card posts them. */
export const voteSearch = (search: Record<string, unknown>) => ({
  feito: within(VOTE_NOTICES)(search.feito) ? search.feito : undefined,
  erro: within(VOTE_REFUSALS)(search.erro) ? search.erro : undefined,
  mudar:
    search.mudar === true ||
    search.mudar === 1 ||
    search.mudar === '1' ||
    search.mudar === 'true'
      ? true
      : undefined,
  fora: staleOf(search.fora),
  sim: idsOf(search.sim),
  nao: idsOf(search.nao),
  gostei: idsOf(search.gostei),
  naogostei: idsOf(search.naogostei),
  nuncamais: idsOf(search.nuncamais),
})

/** The film ids of a field the query may repeat, at most a hundred, or
 * undefined. */
function idsOf(value: unknown): string[] | undefined {
  const ids = (Array.isArray(value) ? value : [value])
    .filter((id) => typeof id === 'string' || typeof id === 'number')
    .map(String)
    .filter((id) => FILM_ID.test(id))
    .slice(0, 100)
  return ids.length > 0 ? ids : undefined
}

/** The ids of `fora`, at most ten, or undefined. */
function staleOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const ids = value
    .split(',')
    .filter((id) => FILM_ID.test(id))
    .slice(0, 10)
  return ids.length > 0 ? ids.join(',') : undefined
}

/** A page of the swipe, with the link's search and, after a post, what
 * happened. */
export function votePath(
  page: 'votar' | 'votos',
  {
    sessao,
    chave,
    presente,
  }: {
    sessao?: string | undefined
    chave?: string | undefined
    presente?: string | undefined
  },
  outcome: {
    feito?: VoteNotice
    erro?: VoteRefusal
    mudar?: true
    fora?: string
  } = {},
): string {
  const query = new URLSearchParams()
  const { mudar, ...said } = outcome
  for (const [key, value] of Object.entries({
    sessao,
    chave,
    presente,
    ...said,
  }))
    if (value !== undefined) query.set(key, value)
  if (mudar) query.set('mudar', 'true')
  return `/participar/${page}?${query}`
}

/** The swipe of the link `sessionLink` as `person`: the Votar on the
 * Dono's own Cartaz (#376), or over every film once she voted (`revote`,
 * #1288). The link opens it as her only while she is the one logged in. */
export function ownVotePath(
  sessionLink: string,
  person: string,
  revote = false,
): string {
  const query = new URL(sessionLink).searchParams
  return votePath(
    'votar',
    {
      sessao: query.get('sessao') ?? undefined,
      chave: query.get('chave') ?? undefined,
      presente: person,
    },
    revote ? { mudar: true } : {},
  )
}

// A guest on the Link da Sessão (#399): "Não estou na lista" posts her name
// to `/participar/entrar`; once she is a Presente, she brings her own
// Letterboxd or Trakt on `/participar/importar`, which posts to
// `/participar/importar/enviar`. Shared by the pages and the server, so
// nothing here imports the engine.

export const GUEST_JOIN_ACTION = '/participar/entrar'

/** Why her name did not get her in, on the link's names (`entrada`). */
const JOIN_REFUSALS = [
  'nome',
  'longo',
  'existe',
  // The name is a Presente's of this very Session (#1099): she taps it
  // above; `quem` says whose.
  'presente',
  // The Session Dono's Conta keeps as many Pessoas as it may (#527).
  'limite',
  'falha',
] as const
export type JoinRefusal = (typeof JOIN_REFUSALS)[number]

const isJoinRefusal = within(JOIN_REFUSALS)

/** The link's search on its names: the link's, `entrada` when her name
 * was refused and, for `presente`, `quem`: the Presente's slug. */
export const guestJoinSearch = (search: Record<string, unknown>) => ({
  ...sessionLinkSearch(search),
  entrada: isJoinRefusal(search.entrada) ? search.entrada : undefined,
  quem:
    search.entrada === 'presente' && typeof search.quem === 'string'
      ? search.quem
      : undefined,
})

const count = (value: unknown) => {
  const n = Number(value)
  return Number.isInteger(n) && n >= 0 ? n : undefined
}

const linkQuery = (session: string, token: string, person: string) =>
  new URLSearchParams({ sessao: session, chave: token, presente: person })

/** The forms of the fold of other sources (#1490): a file of another site
 * and the mapped CSV, so a refusal goes back under the form it belongs
 * to. */
const IMPORT_FORMS = ['outro', 'csv'] as const
export type GuestImportForm = (typeof IMPORT_FORMS)[number]
const isImportForm = within(IMPORT_FORMS)

/** Where the import page is and posts: `start`, the step right after "Não
 * estou na lista" (#1490), whose way out is Pular; `from`, the fold's form
 * that posted. */
type ImportPlace = { start?: boolean; from?: GuestImportForm }

const importQuery = (
  session: string,
  token: string,
  person: string,
  { start = false, from }: ImportPlace,
) => {
  const query = linkQuery(session, token, person)
  if (start) query.set('inicio', '1')
  if (from) query.set('de', from)
  return query
}

/** `/participar/importar`, for the guest the link chose. */
export const guestImportPath = (
  session: string,
  token: string,
  person: string,
  place: ImportPlace = {},
): string =>
  `/participar/importar?${importQuery(session, token, person, place)}`

/** Where the import's forms post: the link rides in the address, so the
 * server knows whose page to go back to before it reads the upload. */
export const guestImportPostPath = (
  session: string,
  token: string,
  person: string,
  place: ImportPlace = {},
): string =>
  `/participar/importar/enviar?${importQuery(session, token, person, place)}`

/** Where the Sagas' "Pronto" posts on the link (#1490), the link in the
 * address as the import's. */
export const guestSagaPostPath = (
  session: string,
  token: string,
  person: string,
  place: ImportPlace = {},
): string =>
  `/participar/sagas?${importQuery(session, token, person, { start: place.start })}`

/** What she brought, on her film list once the step sent her back
 * (#1490): an import (`novo`, `repetido`) or a Saga, with its counts. */
const BROUGHT = ['novo', 'repetido', 'saga'] as const
export type GuestBrought = (typeof BROUGHT)[number]
const isBrought = within(BROUGHT)

/** The film list's search of what she brought: `trouxe`, `notas` and
 * `filmes` (`vistos` is Quem já viu?'s). */
export const guestBroughtSearch = (search: Record<string, unknown>) => ({
  trouxe: isBrought(search.trouxe) ? search.trouxe : undefined,
  notas: count(search.notas),
  filmes: count(search.filmes),
})

/** The import page's refusals the link never gives: she answers for
 * herself (no RSS consent), reads no RSS, removes no import, and the link
 * reads Trakt only by a profile name. */
const NOT_ON_LINK = [
  'consentimento',
  'rss',
  'item',
  'trakt-sem',
  'trakt-fonte',
  // The link runs with no Conta, so no quota (#527).
  'limite-imports',
  // Importar e exportar only (#1301): the link neither sends nor exports.
  'trakt-recusou',
  'trakt-envio',
  'exportar',
] as const

/** Why an import from the link did not run: the import page's refusals,
 * less those. */
export type GuestImportRefusal = Exclude<
  ImportRefusal,
  (typeof NOT_ON_LINK)[number]
>

const isGuestImportRefusal = (value: unknown): value is GuestImportRefusal =>
  within(IMPORT_REFUSALS)(value) && !within(NOT_ON_LINK)(value)

/** What an import from the link did: a new file or profile read, or a
 * file that had come in before. */
const GUEST_IMPORT_NOTICES = ['novo', 'repetido'] as const
export type GuestImportNotice = (typeof GUEST_IMPORT_NOTICES)[number]
const isGuestImportNotice = within(GUEST_IMPORT_NOTICES)

/** What the last post did, as an import page's search says it: on the
 * link's page and on Como foi's (#1356). */
export const guestImportResult = (search: Record<string, unknown>) => ({
  erro: isGuestImportRefusal(search.erro) ? search.erro : undefined,
  feito: isGuestImportNotice(search.feito) ? search.feito : undefined,
  notas: count(search.notas),
  vistos: count(search.vistos),
})

/** `inicio` as the address gives it: `1` from the server's redirect, and
 * `true` once the router wrote the validated search back to the address,
 * so validating it again keeps it (#1490). */
const isStart = (value: unknown) =>
  value === true || value === 1 || value === '1' || value === 'true'

/** The import page's search: the link's, and what the last post did. */
export const guestImportSearch = (search: Record<string, unknown>) => ({
  ...sessionLinkSearch(search),
  ...guestImportResult(search),
  inicio: isStart(search.inicio) ? true : undefined,
  de: isImportForm(search.de) ? search.de : undefined,
})
