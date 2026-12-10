import { within } from './form-fields'
import { IMPORT_REFUSALS, type ImportRefusal } from './import-action'
import { sessionLinkSearch } from './session-link-address'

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
