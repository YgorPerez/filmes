import type { CalendarSearch } from '@filmes/finder/episode-calendar'
import { anyKind, kindFields, kindSides } from '@filmes/finder/kind-choices'
import { STATS_KIND_PARAM, type StatsKind } from '@filmes/finder/stats-kind'
import { within } from './form-fields'
import { IMPORT_REFUSALS, type ImportRefusal } from './gallery-search'
import type { ReleasesRequest } from '@filmes/engine'
import {
  defaultParseSearch,
  defaultStringifySearch,
  redirect,
} from '@tanstack/react-router'

// "Tenho um código" on `/participar` (#646): the Session's six characters, typed on a TV browser or a borrowed phone
// instead of the long link, post to `/participar/codigo`, which sends her to the link. Shared by the page and the
// server, so nothing here imports the engine.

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

// The Link da Sessão's address (`/participar?sessao=…&chave=…&presente=…`) and the headers of its public pages.
// Shared by the pages and the server (`platform/session-link.ts`), so nothing here imports the engine.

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

/** The Link da Sessão's preview card (#1997): the Session and the card's
 * own key, which opens the card and nothing else. */
export const sessionCardPath = (session: string, key: string): string =>
  `/cartao/sessao.jpg?${new URLSearchParams({ sessao: session, chave: key })}`

/** The link's film list for the chosen Presente, where its child pages go
 * back to; null for a link without its Session and key. */
export function sessionLinkHome({
  sessao,
  chave,
  presente,
}: SessionLinkSearch): string | null {
  return sessao && chave ? sessionLinkPath(sessao, chave, presente) : null
}

/** The pages under the link a name can lead to, keeping the page the link asked for (#275). */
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

/** Where a name on the link's first screen leads: the page the link asked for, as that Presente. */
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

// The group swipe's addresses on the Link da Sessão (#182): the deck page (`/participar/votar`), where its form posts
// (`/participar/votos`), and what the post says back in the deck's query. Client-safe.

/** `votado`: the Votos were recorded and the screen stayed as is; `atualizada`: yes votes prompted a redo; `regerada`: a no
 * prompted it; `mais`: her round had no sim, and she is dealt more films (#1529). */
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

/** `regerar`: the Votos were recorded, but the redo failed; `indisponivel`: nothing was recorded; `falha`: nothing was
 * recorded, and waiting does not fix it (#258). */
const VOTE_REFUSALS = ['regerar', 'indisponivel', 'falha'] as const
export type VoteRefusal = (typeof VOTE_REFUSALS)[number]

/** A film id of the Catálogo, as the query may carry it. */
const FILM_ID = /^[\w-]{1,40}$/u

/** `mudar`: the deck over every film of the screen, to change her Votos (#275). The router writes it back as `mudar=true`
 * and reads that as `true`, so both spellings hold, or the page loses it (pass 4 F1). `fora`: the films her sim went to
 * after they had left the screen, by id, comma-separated (pass 4 F3). */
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
})

/** The ids of `fora`, at most ten, or undefined. */
function staleOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const ids = value
    .split(',')
    .filter((id) => FILM_ID.test(id))
    .slice(0, 10)
  return ids.length > 0 ? ids.join(',') : undefined
}

/** A page of the swipe, with the link's search and, after a post, what happened. */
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

/** The swipe of the link `sessionLink` as `person`: the Votar on the Dono's own Cartaz (#376), or over every film once she
 * voted (`revote`, #1288). The link opens it as her only while she is the one logged in. */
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

// A guest on the Link da Sessão (#399): "Não estou na lista" posts her name to `/participar/entrar`; once she is a
// Presente, she brings her own Letterboxd or Trakt on `/participar/importar`, which posts to
// `/participar/importar/enviar`. Shared by the pages and the server, so nothing here imports the engine.

export const GUEST_JOIN_ACTION = '/participar/entrar'

/** Why her name did not get her in, on the link's names (`entrada`). */
const JOIN_REFUSALS = [
  'nome',
  'longo',
  'existe',
  // The name is a Presente's of this very Session (#1099): she taps it above; `quem` says whose.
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

/** The forms of the fold of other sources (#1490): a file of another site and the mapped CSV, so a refusal goes back under
 * the form it belongs to. */
const IMPORT_FORMS = ['outro', 'csv'] as const
export type GuestImportForm = (typeof IMPORT_FORMS)[number]
const isImportForm = within(IMPORT_FORMS)

/** Where the import page is and posts: `start`, the step right after "Não estou na lista" (#1490), whose way out is Pular;
 * `from`, the fold's form that posted. */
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

/** Where the Sagas' "Pronto" posts on the link (#1490), the link in the address as the import's. */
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

/** The film list's search of what she brought: `trouxe`, `notas` and `filmes` (`vistos` is Quem já viu?'s). */
export const guestBroughtSearch = (search: Record<string, unknown>) => ({
  trouxe: isBrought(search.trouxe) ? search.trouxe : undefined,
  notas: count(search.notas),
  filmes: count(search.filmes),
})

/** The import page's refusals the link never gives: she answers for herself (no RSS consent), reads no RSS, removes no
 * import, and the link reads Trakt only by a profile name. */
const NOT_ON_LINK = [
  'consentimento',
  'rss',
  'item',
  'trakt-sem',
  'trakt-fonte',
  'trakt-parado',
  // The link runs with no Conta, so no quota (#527).
  'limite-imports',
  // Importar e exportar only (#1301): the link neither sends nor exports.
  'trakt-recusou',
  'trakt-envio',
  'trakt-incompleto',
  'trakt-duvida',
  'exportar',
] as const

/** Why an import from the link did not run: the import page's refusals, less those. */
export type GuestImportRefusal = Exclude<
  ImportRefusal,
  (typeof NOT_ON_LINK)[number]
>

const isGuestImportRefusal = (value: unknown): value is GuestImportRefusal =>
  within(IMPORT_REFUSALS)(value) && !within(NOT_ON_LINK)(value)

/** What an import from the link did: a new file or profile read, or a file that had come in before. */
const GUEST_IMPORT_NOTICES = ['novo', 'repetido'] as const
export type GuestImportNotice = (typeof GUEST_IMPORT_NOTICES)[number]
const isGuestImportNotice = within(GUEST_IMPORT_NOTICES)

/** What the last post did, as an import page's search says it: on the link's page and on Como foi's (#1356). */
export const guestImportResult = (search: Record<string, unknown>) => ({
  erro: isGuestImportRefusal(search.erro) ? search.erro : undefined,
  feito: isGuestImportNotice(search.feito) ? search.feito : undefined,
  notas: count(search.notas),
  vistos: count(search.vistos),
})

/** `inicio` as the address gives it: `1` from the server's redirect, and `true` once the router wrote the validated search
 * back to the address, so validating it again keeps it (#1490). */
const isStart = (value: unknown) =>
  value === true || value === 1 || value === '1' || value === 'true'

/** The import page's search: the link's, and what the last post did. */
export const guestImportSearch = (search: Record<string, unknown>) => ({
  ...sessionLinkSearch(search),
  ...guestImportResult(search),
  inicio: isStart(search.inicio) ? true : undefined,
  de: isImportForm(search.de) ? search.de : undefined,
})

/** "Excluir minha conta" (#606): the confirmation page. */
export const ACCOUNT_DELETION_PAGE = '/meu-gosto/excluir-conta'
/** The same page for a Conta that has not given the sign-up step (#2534):
 * deleting is her right without accepting the Termos (LGPD art. 18). */
export const CONSENT_DELETION_PAGE = '/aceite/excluir-conta'

/** Google again before deleting or handing over (#3203): the page says what waits on the server. The address never does. */
export const CONFIRM_PATH = '/confirmar'

/** Why the page came back with nothing changed: another Conta, no answer from Google, the wait over (or the thing already
 * done), or a refusal of what was asked. */
const CONFIRM_REFUSALS = ['conta', 'google', 'expirou', 'falha'] as const
export type ConfirmRefusal = (typeof CONFIRM_REFUSALS)[number]
export const isConfirmRefusal = within(CONFIRM_REFUSALS)
export const confirmPath = (refusal: ConfirmRefusal) =>
  `${CONFIRM_PATH}?recusa=${refusal}`

/** The login page's query after a deletion: it says the Conta is gone. */
export const ACCOUNT_DELETED = 'conta=excluida'

/** Why the page came back: the handle typed was not hers, or the server cannot delete now. */
const ERRORS = ['handle', 'indisponivel', 'falha'] as const
export type AccountDeletionError = (typeof ERRORS)[number]
export const isAccountDeletionError = (
  value: unknown,
): value is AccountDeletionError =>
  (ERRORS as readonly unknown[]).includes(value)

// Where Meu gosto and the Pessoas' screens live since the layout pass (#219, map #218): Meu gosto is the logged-in Dono's
// own Pessoa page, with her Notas, import and queue under it; the export is a download from the Notas section of any
// Pessoa's page (#222). The Sessões' are in `paths.ts`. The old paths (`/notas`, `/fila`, `/exportar`, `/importar`,
// `/feedback`) redirect here (`moved.ts`). Shared by the pages and the server routes that answer a form. Client-safe.

const slug = (value: string) => encodeURIComponent(value)

/** `?ano=2025&tipo=series`, the parts that are not the default: every page
 * counts everything without a kind (#3321). */
const query = (year: number | null, kind: StatsKind) => {
  const parts = [
    year === null ? null : `ano=${year}`,
    kind === 'all' ? null : `tipo=${STATS_KIND_PARAM[kind]}`,
  ].filter((part) => part !== null)
  return parts.length === 0 ? '' : `?${parts.join('&')}`
}

/** The example `/entrar` links to (#1178): a made-up night's Cartaz, open to anyone (`routes/exemplo.tsx`). */
export const EXAMPLE_PATH = '/exemplo'

/** The sources' credits (#292, `routes/creditos.tsx`), open to anyone. */
export const CREDITS_PATH = '/creditos'
/** Sobre o Finder (#2945). */
export const ABOUT_PATH = '/voce/sobre'

/** The third-party notices (`routes/creditos_.bibliotecas.tsx`, #2591),
 * linked from the credits page. */
export const NOTICES_PATH = '/creditos/bibliotecas'

export const MY_TASTE = '/meu-gosto'
export const RATINGS_PATH = `${MY_TASTE}/notas`
export const QUEUE_PATH = `${MY_TASTE}/fila`

/** The home with her Prateleiras drawn by the server (#1280), where
 * "Tentar novamente" leads when none came. */
export const SHELVES_NOW_PATH = '/?prateleiras=agora'

/** The path whose tab the bar marks: another Pessoa's queue (`?de=`, from her import page) is hers, under Pessoas, though
 * its address is Meu gosto's (#348). */
export const tabPath = (
  pathname: string,
  search: { readonly de?: unknown },
  viewer: string,
) =>
  pathname === QUEUE_PATH &&
  typeof search.de === 'string' &&
  search.de !== viewer
    ? '/pessoas'
    : pathname

/** A Pessoa's page: Meu gosto when she is the Dono logged in (`self`). */
export const personPath = (person: string, self: boolean) =>
  self ? MY_TASTE : `/pessoas/${slug(person)}`

/** A Pessoa's import page, under her page. */
export const importsPath = (person: string, self: boolean) =>
  `${personPath(person, self)}/importar`

/** Levar daqui (#1421): her files for other apps and the send to her Trakt, apart from the import, under her page. */
export const exportPath = (person: string, self: boolean) =>
  `${personPath(person, self)}/levar`

/** Her Estatísticas (#620), the Dono's own too; with a year, its tab (#621). */
export const statsPath = (
  person: string,
  year: number | null = null,
  kind: StatsKind = 'all',
) => `/pessoas/${slug(person)}/estatisticas${query(year, kind)}`

/** Her Retrospectiva of a year (#624); with a kind, its switch (#629). */
export const yearInReviewPath = (
  person: string,
  year: number,
  kind: StatsKind = 'all',
) => `/pessoas/${slug(person)}/retrospectiva/${year}${query(null, kind)}`

/** `?como=` of her own Perfil in the follower's view (#1683, map #1676), "Como os outros me veem". */
export const AS_FOLLOWER = 'seguidor'

/** `/u/<handle>?como=seguidor`: her Perfil as one of her followers sees it. */
export const followerViewPath = (handle: string) =>
  `/u/${encodeURIComponent(handle)}?como=${AS_FOLLOWER}`

/** Her Estatísticas on her Perfil (#627); with a year, its tab. */
export const publicStatsPath = (
  handle: string,
  year: number | null = null,
  kind: StatsKind = 'all',
) => `/u/${slug(handle)}/estatisticas${query(year, kind)}`

/** Her Retrospectiva of a year on her Perfil (#627). */
export const publicYearInReviewPath = (
  handle: string,
  year: number,
  kind: StatsKind = 'all',
) => `/u/${slug(handle)}/retrospectiva/${year}${query(null, kind)}`

/** Her Retrospectiva's share image (#628): the link's preview (`og`) or a phone's story, of a kind (#3324). */
export const publicYearInReviewImagePath = (
  handle: string,
  year: number,
  format: 'og' | 'story',
  kind: StatsKind = 'all',
) => {
  const parts = [
    ...(format === 'story' ? ['formato=story'] : []),
    ...(kind === 'all' ? [] : [`tipo=${STATS_KIND_PARAM[kind]}`]),
  ]
  return `${publicYearInReviewPath(handle, year)}/imagem.png${parts.length === 0 ? '' : `?${parts.join('&')}`}`
}

/** Her taste beside another Pessoa's (#622). */
export const comparePath = (person: string, other: string) =>
  `/pessoas/${slug(person)}/comparar/${slug(other)}`

/** The download of her Notas as the IMDb CSV. */
export const imdbCsvPath = (person: string) =>
  `/exportar/imdb.csv?pessoa=${slug(person)}`

/** "Baixar meus dados" (#605): the ZIP of everything her Conta holds. */
export const MY_DATA_ZIP = '/meus-dados.zip'

/** The download of her Notas and Já vistos as the CSV Letterboxd imports. */
export const letterboxdCsvPath = (person: string) =>
  `/exportar/letterboxd.csv?pessoa=${slug(person)}`

/** Her current Watchlist as the CSV Letterboxd's watchlist imports (#1301). */
export const letterboxdWatchlistCsvPath = (person: string) =>
  `/exportar/letterboxd-watchlist.csv?pessoa=${slug(person)}`

/** One of her Listas as the CSV Letterboxd's list import reads (#1301). */
export const letterboxdListCsvPath = (list: string) =>
  `/exportar/letterboxd-lista.csv?lista=${encodeURIComponent(list)}`

/** The Estatísticas of a group of Pessoas (#623): the Sessions they were all in. */
export const groupStatsPath = (
  people: ReadonlyArray<string>,
  year: number | null = null,
) =>
  `/estatisticas/grupo?p=${people.map(slug).join(',')}${year === null ? '' : '&ano=' + year}`

/** The Retrospectiva of a group's year (#625): the Sessions they were all in. */
export const groupYearInReviewPath = (
  people: ReadonlyArray<string>,
  year: number,
) => `/estatisticas/retrospectiva/${year}?p=${people.map(slug).join(',')}`

/** The Retrospectiva of a Casa's year (#625): its own Sessions. */
export const householdYearInReviewPath = (household: string, year: number) =>
  `/casas/${slug(household)}/retrospectiva/${year}`

/** A title's page (#472, #529): a film's under `/filme`, a Série de TV's under `/serie`. */
export const titlePath = (id: string, kind: 'film' | 'show') =>
  `/${kind === 'show' ? 'serie' : 'filme'}/${slug(id)}`
/** The same page, a show's open at `season` (#4085) when there is one. */
export const seasonPath = (
  id: string,
  kind: 'film' | 'show',
  season: number | undefined,
) => titlePath(id, kind) + (season === undefined ? '' : `?temporada=${season}`)
/** An announcement without a catalog match has only a show destination. */
export const episodeNoticePath = (
  show: string,
  season: number | null,
  episode: string | null,
) =>
  seasonPath(show, 'show', season ?? undefined) +
  (episode ? '#' + slug(episode) : '')

/** Every public Lista a title is in (#1174); with a page after the first. */
export const titleListsPath = (id: string, kind: 'film' | 'show', page = 1) =>
  `${titlePath(id, kind)}/listas${page > 1 ? `?pagina=${page}` : ''}`
/** `?pagina=` of that page: 1 and up, 1 for anything else. */
export const listsPage = (value: unknown): number => {
  const page = Number(value)
  return Number.isInteger(page) && page >= 1 ? page : 1
}

// The Link de reivindicação's addresses and queries (#521): the keeper's page under the Pessoa's, the public page the
// link opens, and the Google login that claims. Client-safe.

export const CLAIM_PATH = '/reivindicar'

/** Where a claim lands: Meu gosto, with `reivindicada=1`, which invites her to bring her Letterboxd or Trakt (#1295). */
export const CLAIMED_HOME = `${MY_TASTE}?reivindicada=1`

/** Meu gosto's search: whether she just claimed her Pessoa. */
export const claimedSearch = (search: Record<string, unknown>) => ({
  reivindicada:
    search.reivindicada === 1 || search.reivindicada === '1'
      ? (1 as const)
      : undefined,
})

/** A key as the app issues it: the engine's token, a dot, the HMAC. */
const KEY = /^[\w-]{43}\.[\w-]{43}$/u

const key = (value: unknown) =>
  typeof value === 'string' && KEY.test(value) ? value : undefined

/** The keeper's page of a Pessoa, with what the last form did. */
export const claimKeeperPath = (
  person: string,
  query: Record<string, string> = {},
) => {
  const search = new URLSearchParams(query).toString()
  return `/pessoas/${encodeURIComponent(person)}/entregar${search ? `?${search}` : ''}`
}

/** Where the keeper's form posts. */
export const claimKeeperActionPath = (person: string) =>
  `/pessoas/${encodeURIComponent(person)}/reivindicacao`

/** The Google login that claims with the key. */
export const claimLoginPath = (chave: string) =>
  `/auth/google?reivindicar=${chave}`

/** The public page's address, for a refusal after the login. */
export const claimPagePath = (chave: string, refusal?: ClaimRefusal) =>
  `${CLAIM_PATH}?chave=${chave}${refusal ? `&recusa=${refusal}` : ''}`

const CLAIM_KEEPER_NOTICES = ['criado', 'revogado'] as const
export type ClaimKeeperNotice = (typeof CLAIM_KEEPER_NOTICES)[number]

/** `dono`: she already enters with her own account. */
const CLAIM_KEEPER_REFUSALS = [
  'pedido',
  'dono',
  'falha',
  'indisponivel',
] as const
export type ClaimKeeperRefusal = (typeof CLAIM_KEEPER_REFUSALS)[number]

const oneOf =
  <T extends string>(list: readonly T[]) =>
  (value: unknown): T | undefined =>
    (list as readonly unknown[]).includes(value) ? (value as T) : undefined

export const claimKeeperSearch = (search: Record<string, unknown>) => ({
  feito: oneOf(CLAIM_KEEPER_NOTICES)(search.feito),
  erro: oneOf(CLAIM_KEEPER_REFUSALS)(search.erro),
  // The new link's key, shown once.
  chave: key(search.chave),
})

/** Why the login did not claim: the engine's reasons, in the page's words. `notas`: her own Pessoa has Notas; `email`:
 * another Pessoa has the Google e-mail; `mudou`: another claim of hers went first. */
const CLAIM_REFUSALS = ['notas', 'email', 'mudou'] as const
export type ClaimRefusal = (typeof CLAIM_REFUSALS)[number]

export const claimSearch = (search: Record<string, unknown>) => ({
  chave: key(search.chave),
  recusa: oneOf(CLAIM_REFUSALS)(search.recusa),
})

/** Whether a value is a key the app could have issued. */
export const isClaimKey = (value: unknown): value is string =>
  key(value) !== undefined

// Where a login goes back to (#1175): a title's page, which anyone opens, sends a visitor to `/entrar?voltar=<its
// path>`, and the login lands her there again. A title, a name (#1633), a studio, a country or a language with its filters (#3817, #3808), a membership link (#1847) or a TV
// pairing code (#1810), an approval's QR (#3039), a Perfil with an invite open on it (#3201; its code stays in the tab) or Explorar, the Lançamentos or Para ver with its query (#2061, #2062, #3683), or a page the TV's QR opens on
// the phone (Importar, Dados e apps, the Casas, #2173), or Meu gosto right after a claim, past the sign-up step (#2534), or the app's
// sign-in (#3198), which asks her on its page, or the title the app opened in Chrome to cast (#4030), is a way back: the value travels in a link anyone can write, so it is never an address. Client-safe and tiny: `/entrar`
// reads it in the entry chunk.

const LOGIN_DESTINATION =
  /^\/(?:(?:(?:filme|serie)\/tt|nome\/(?:Q|tmdb-person-))\d{1,12}|u\/[a-z0-9-]{1,64}|casas\/[a-z0-9-]+(?:#membros|\?aparelho=[\w%&=-]+#tvs)|tv(?:\?codigo=[A-HJ-NP-Z]{8}(?:&celular=sim)?)?|meu-gosto(?:\/(?:conta|audio#pin|importar(?:\?fonte=myanimelist)?|dados)|\?reivindicada=1)|servicos(?:\?servico=[a-z]{1,20}(?:&app=1)?)?|casas|cinemas|transmitir\?titulo=tt\d{7,10}(?:&episodio=tt\d{7,10}&temporada=\d{1,5}&numero=\d{1,5})?(?:&ponto=\d{1,5})?|(?:explorar|lancamentos|para-ver|oauth\/(?:authorize|device)|(?:estudio|pais|idioma)\/(?:Q|tmdb-company-)\d{1,12})(?:\?[\w.~%+=&,*-]{1,1500})?)$|^\/$/

export const CINEMA_ANCHOR = 'no-cinema'

/** Only a recognized local destination may survive login. */
export function loginBack(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  if (
    LOGIN_DESTINATION.test(value) ||
    (value.endsWith('#' + CINEMA_ANCHOR) &&
      /^\/filme\/tt\d{1,12}$/.test(value.slice(0, -CINEMA_ANCHOR.length - 1)))
  )
    return value
  // Only the film shortcut, never extra parameters or a general Cinemas search.
  if (
    value.length > 1500 ||
    !/^\/cinemas\?filme=(?:[\w.!~*'()+-]|%[\da-fA-F]{2})+&programacao=toda$/.test(
      value,
    )
  )
    return undefined
  const search = defaultParseSearch(value.slice('/cinemas'.length))
  const title = 'filme' in search ? search.filme : undefined
  if (
    typeof title !== 'string' ||
    !title.trim() ||
    /[\p{Cc}\uFFFD]/u.test(title)
  )
    return undefined
  return filmCinemaPath(title)
}

export const cinemaTabPath = (id: string) =>
  titlePath(id, 'film') + '#' + CINEMA_ANCHOR

export const filmCinemaPath = (title: string) =>
  '/cinemas' +
  defaultStringifySearch({ filme: title, programacao: 'toda' }).replaceAll(
    '+',
    '%20',
  )

/** The sign-up step (#2534), coming back to `back` after it; `recusa`:
 * a box was left out. */
export const consentPath = (back?: string, refusal?: 'faltou') => {
  const query = new URLSearchParams()
  if (back && back !== '/') query.set('voltar', back)
  if (refusal) query.set('recusa', refusal)
  const text = query.toString()
  return text ? `/aceite?${text}` : '/aceite'
}

/** `/entrar`, coming back to `back` after the login. */
export const signInPath = (back: string) =>
  `/entrar?voltar=${encodeURIComponent(back)}`

/** Where "Entrar com Google" starts the login, with the way back. */
export const googleLoginPath = (back?: string) =>
  back ? `/auth/google?voltar=${encodeURIComponent(back)}` : '/auth/google'

/** Why `/entrar` shows a refusal: the `recusa` of its query, which the
 * server's `/auth/*` redirects write (`platform/auth.ts`). */
const LOGIN_REFUSALS = [
  // A Pessoa already has the Google e-mail and is not this account's: only a claim gives it to her (#497, #518).
  'reivindicar',
  // The attempt expired or was already used (old tab, another browser).
  'expirou',
  // Google refused, did not answer, or the email is not verified.
  'google',
  // Login is not configured on this server.
  'indisponivel',
  // Too many new accounts from her network this hour (#527).
  'muitas-contas',
] as const

export type LoginRefusal = (typeof LOGIN_REFUSALS)[number]

export const isLoginRefusal = (value: unknown): value is LoginRefusal =>
  (LOGIN_REFUSALS as readonly unknown[]).includes(value)

// The Perguntas par a par's address (#181), `/participar/perguntas`, shared by the pages and the server, so nothing
// here imports the engine.

/** `/participar/perguntas`, with the link's key and the chosen Presente. */
export function pairwisePath(
  session: string,
  token: string,
  person: string,
): string {
  const query = new URLSearchParams({
    sessao: session,
    chave: token,
    presente: person,
  })
  return `/participar/perguntas?${query}`
}

const one = (value: unknown) =>
  value === 1 || value === '1' ? (1 as const) : undefined

/** The page's search: the link's, `erro` when an answer was not kept and
 * `grupos` right after her Escolha de grupo was kept (#1099). */
export const pairwiseSearch = (search: Record<string, unknown>) => ({
  ...sessionLinkSearch(search),
  erro: one(search.erro),
  grupos: one(search.grupos),
})

// The Como foi [quickReaction] page's address (#581, map #457): `/como-foi/<sessao>/<pessoa>?chave=…`, where one
// Presente gives her Nota in one tap. Shared by the page and the server, so nothing here imports the engine.

export const quickReactionPath = (session: string, person: string) =>
  `/como-foi/${encodeURIComponent(session)}/${encodeURIComponent(person)}`

/** The page with its key, where the answer goes back to. */
export const quickReactionHome = (
  session: string,
  person: string,
  chave: string,
) => `${quickReactionPath(session, person)}?${new URLSearchParams({ chave })}`

/** The answer "Não vi": she watched nothing, and nothing is written. */
export const NOT_SEEN = 'nao-vi'

/** Como foi's page to bring her Letterboxd or Trakt (#1356): a guest's, after the night too, on the same key. */
export const quickReactionTastePath = (
  session: string,
  person: string,
  chave: string,
) =>
  `${quickReactionPath(session, person)}/gosto?${new URLSearchParams({ chave })}`

/** Where that page's forms post: the key rides in the address, so the
 * server knows whose page to go back to before it reads the upload. */
export const quickReactionTastePostPath = (
  session: string,
  person: string,
  chave: string,
) =>
  `${quickReactionPath(session, person)}/gosto/enviar?${new URLSearchParams({ chave })}`

// Where a Sessão's screens live since the layout pass (#219, map #218): its Feedback is under the Sessão, at
// `contar`. `/feedback` redirects here (`moved.ts`). Client-safe.

export const SESSIONS_PATH = '/sessoes'
export const PENDING_FEEDBACK_FILTER = 'para-contar'
export const PENDING_FEEDBACK_PATH = `${SESSIONS_PATH}?filtro=${PENDING_FEEDBACK_FILTER}`
/** The list after Excluir (#936): it says "Sessão excluída.". */
export const SESSION_DELETED_NOTICE = 'excluida'
export const SESSION_DELETED = `feito=${SESSION_DELETED_NOTICE}`

export const sessionPath = (session: string) =>
  `${SESSIONS_PATH}/${encodeURIComponent(session)}`

/** A Falha, and one of its Relatórios, in Operações (#2927). */
export const failurePath = (failure: number) => `/operacoes/falhas/${failure}`
export const failureReportPath = (report: number) =>
  `/operacoes/relatorios/${report}`

/** Where the Dono tells how the Sessão went. */
export const feedbackPath = (session: string) =>
  `${sessionPath(session)}/contar`

export const sessionDeletePath = (session: string) =>
  `${sessionPath(session)}/excluir`

// A shelf's own page (#1479), `/prateleiras/<slug>`, and the sizes of the pages the row and the page read.
// Client-safe: the stories' pieces read it.

/** The shelf's own page: every film it keeps, in her taste order. */
export const shelfPath = (slug: string) =>
  `/prateleiras/${encodeURIComponent(slug)}`

/** The films the home's row grows to before it ends in "Ver todos". */
export const ROW_MAX = 48

/** A page of a row as it scrolls, and of the shelf's own page. */
export const ROW_PAGE = 12
export const GRID_PAGE = 24

// The Lançamentos' address (#641): Explorar's `?destaque=lancamentos` since #2715 (`/lancamentos` leads there), sorted
// by TMDB's popularity (#1971), with `?ordem=data` by date and with `?ordem=nota` by the Dono's Nota prevista. The
// filters (#1543) live in it too, so a filtered page is a link: `tipo` and `sem-tipo` (the kinds, as Explorar's, #4084), `genero` (TMDB genres, a comma list), `onde` (`cinema`
// or TMDB provider ids, a comma list), `lista=sim`, `visto=sim|nao` and `prevista=6|7|8`. Client-safe.

/** The minimum Nota prevista the filter offers (the engine's `RELEASE_MIN_PREDICTED`). */
export const RELEASE_MINIMUMS = [6, 7, 8] as const
export type ReleaseMinimum = (typeof RELEASE_MINIMUMS)[number]

export type ReleasesSearch = CalendarSearch & {
  readonly ordem?: 'data' | 'nota'
  readonly genero?: string
  readonly onde?: string
  readonly lista?: 'sim'
  readonly visto?: 'sim' | 'nao'
  readonly prevista?: ReleaseMinimum
}

const KEYS = [
  'vista',
  'data',
  'todas',
  'tipo',
  'sem-tipo',
  'ordem',
  'genero',
  'onde',
  'lista',
  'visto',
  'prevista',
] as const satisfies ReadonlyArray<keyof ReleasesSearch>

/** A comma list's values, trimmed, each once, none empty. */
export const listOf = (value: string | undefined): string[] => [
  ...new Set(
    (value ?? '')
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part !== ''),
  ),
]

const text = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number'
    ? String(value)
    : undefined

/** A list field as the address keeps it: undefined when empty. */
const joined = (values: readonly string[]) =>
  values.length === 0 ? undefined : values.join(',')

/** The page's query from the address; a value that is no filter's is dropped, so a broken link opens the plain page. */
export function releasesSearch(
  search: Record<string, unknown>,
): ReleasesSearch {
  const { vista, data } = search
  if (vista === 'semana' || vista === 'temporada') {
    const valid =
      typeof data === 'string' &&
      /^[12]\d{3}-\d{2}-\d{2}$/.test(data) &&
      Number.isFinite(Date.parse(data)) &&
      new Date(data).toISOString().startsWith(data)
    return {
      vista,
      ...(valid && { data }),
      ...(vista === 'semana' &&
        search.todas === 'sim' && { todas: 'sim' as const }),
      ...kindFields(search),
    }
  }
  const minimum = Number(search.prevista)
  const read: Record<string, unknown> = {
    ...kindFields(search),
    ordem:
      search.ordem === 'nota' || search.ordem === 'data'
        ? search.ordem
        : undefined,
    genero: joined(listOf(text(search.genero)).slice(0, 20)),
    onde: joined(
      listOf(text(search.onde)).filter(
        (where) => where === 'cinema' || /^[1-9]\d{0,8}$/.test(where),
      ),
    ),
    lista: search.lista === 'sim' ? 'sim' : undefined,
    visto:
      search.visto === 'sim' || search.visto === 'nao'
        ? search.visto
        : undefined,
    prevista: RELEASE_MINIMUMS.find((n) => n === minimum),
  }
  return Object.fromEntries(
    KEYS.flatMap((key) => (read[key] === undefined ? [] : [[key, read[key]]])),
  ) as ReleasesSearch
}

/** The query's words, as the address writes them, in a fixed order. */
export function releasesQuery(search: ReleasesSearch): string {
  const query = new URLSearchParams()
  for (const key of KEYS) {
    const value = search[key]
    if (value !== undefined) query.set(key, String(value))
  }
  return query.toString()
}

/** The Lançamentos' address for the query: Explorar with the Destaque
 * (#2715), where `/lancamentos` leads (301). */
export function releasesHref(search: ReleasesSearch): string {
  const words = releasesQuery(search)
  return `${EXPLORE_PATH}?destaque=lancamentos${words === '' ? '' : `&${words}`}`
}

/** Explorar's address (the Galeria's, `GALLERY_PATH`), here without
 * importing its module. */
const EXPLORE_PATH = '/explorar'

/** Chegou's address: Explorar with the Destaque (#2715), where `/chegou`
 * leads (301). */
export const ARRIVALS_HREF = `${EXPLORE_PATH}?destaque=chegou`

// The Lançamentos for a visitor (#2062, map #2059): the kinds, the genres, the order by popularity or by date, and Nos cinemas
// alone (`onde=cinema`, the "Ver todos" of her Hoje's row), which only compares a release's date with Today. What
// reads a Pessoa (Na minha lista, Já vi, the Nota prevista and its order) and what asks TMDB of each film (Onde
// assistir's services) are dropped, so the read is the same for every visitor.

const VISITOR_RELEASE_KEYS: ReadonlySet<string> = new Set([
  'vista',
  'data',
  'todas',
  'tipo',
  'sem-tipo',
  'genero',
  'ordem',
  'onde',
])

/** Whether the query asks for what a visitor has not (`visitorReleasesSearch` drops it). */
export const releasesAskForAPessoa = (search: ReleasesSearch): boolean =>
  Object.keys(search).some((key) => !VISITOR_RELEASE_KEYS.has(key)) ||
  search.ordem === 'nota' ||
  (search.onde !== undefined && search.onde !== 'cinema')

/** The query as a visitor reads it. */
export const visitorReleasesSearch = ({
  genero,
  ordem,
  onde,
  ...others
}: ReleasesSearch): ReleasesSearch => ({
  ...(others.vista ? releasesSearch(others) : kindFields(others)),
  ...(genero !== undefined && { genero }),
  ...(ordem === 'data' && { ordem }),
  ...(listOf(onde).includes('cinema') && { onde: 'cinema' }),
})

/** `releases`' request for the query, without the viewer. */
export function releasesRequestOf(
  search: ReleasesSearch,
): Omit<ReleasesRequest, 'viewer' | 'from' | 'to'> {
  const genres = listOf(search.genero)
  const where = listOf(search.onde).map((w) =>
    w === 'cinema' ? ('cinema' as const) : Number(w),
  )
  return {
    sort:
      search.ordem === 'nota'
        ? 'predicted'
        : search.ordem === 'data'
          ? 'date'
          : 'popularity',
    ...(anyKind(search) && { kinds: kindSides(search) }),
    ...(genres.length > 0 && { genres }),
    ...(where.length > 0 && { where }),
    ...(search.lista === 'sim' && { onWatchlist: true }),
    ...(search.visto !== undefined && {
      seen: search.visto === 'sim' ? ('seen' as const) : ('unseen' as const),
    }),
    ...(search.prevista !== undefined && { minPredicted: search.prevista }),
  }
}

/** A film's page (#472). */
export const filmPath = (film: string) => `/filme/${encodeURIComponent(film)}`

/** The id of the film page's Nota scale (#1280). */
export const FILM_RATING_ID = 'sua-nota'

/** A title's page on TMDB, its credit when the Catálogo has no page. */
export const tmdbTitleUrl = (tmdbId: number, kind: 'film' | 'show') =>
  `https://www.themoviedb.org/${kind === 'show' ? 'tv' : 'movie'}/${tmdbId}`

// Meu gosto's parts (#926, map #919). Meu gosto is one page (#2985, map #2937 D33): what she likes, her Vetos, what she
// said and her Compatibilidade. Two lists it leads to are views of it (`?aba=`): her Notas and her Programas. Dados e apps (the connector and her package) and Conta (her name, her Perfil, her
// browsers' Avisos, who keeps her, whom she blocks and, last, Excluir minha conta) are pages of their own, reached
// from Você's rows: they were tabs here too, so the same places were a tap away from two menus.
//
// A form comes back to the page that posted it without naming it: the query it comes back with already says which
// ficha it was (`em`) or what it did (`perfil`, `restauro`, `moderacao`...). One that comes back to Meu
// gosto with a ficha of Dados or Conta goes on to that page, as the old `?aba=dados` and `?aba=conta` links do.

/** Meu gosto, and the two lists it leads to. */
export type MyTasteTab = 'gosto' | 'notas' | 'programas'

/** Every part: those and the two pages that were tabs. */
export type MyTastePart = MyTasteTab | 'dados' | 'conta'

const PARTS: readonly MyTastePart[] = [
  'gosto',
  'notas',
  'programas',
  'dados',
  'conta',
]

const isPart = (value: unknown): value is MyTastePart =>
  typeof value === 'string' && (PARTS as readonly string[]).includes(value)

/** The pages Dados e apps and Conta (#1419). */
export const MY_DATA_PAGE = `${MY_TASTE}/dados`
export const ACCOUNT_PAGE = `${MY_TASTE}/conta`

/** The fichas outside Gosto, by the spot a form comes back to. */
const SPOT_PARTS: Partial<Record<string, MyTastePart>> = {
  nome: 'conta',
  cuidam: 'conta',
  // A Nota taken out of the list: on her own page, nothing else is a Já visto.
  vistos: 'notas',
}

/** The tab that went into Conta (#1364). O que você disse, once a tab, is on
 * the page itself, where an unknown name lands. */
const OLD_TABS: Partial<Record<string, MyTastePart>> = {
  avisos: 'conta',
}

/** The part an `aba` names, an old name too; undefined for none. */
export const myTasteTabParam = (value: unknown): MyTastePart | undefined =>
  isPart(value)
    ? value
    : typeof value === 'string'
      ? OLD_TABS[value]
      : undefined

/** What a query that is not a spot says of the part it came from. */
const ANSWER_PARTS: ReadonlyArray<readonly [string, MyTastePart]> = [
  ['programa', 'programas'],
  ['perfil', 'conta'],
  ['moderacao', 'conta'],
  ['moderacao-erro', 'conta'],
  ['restaurar', 'dados'],
  ['restauro', 'dados'],
  ['restauro-erro', 'dados'],
]

/** The part the query opens: `aba` when it names one, else the one the last form posted from, else Gosto. */
export function myTasteTab(search: Record<string, unknown>): MyTastePart {
  const named = myTasteTabParam(search.aba)
  if (named) return named
  if (typeof search.em === 'string') return SPOT_PARTS[search.em] ?? 'gosto'
  if (search.erro === 'meus-dados') return 'dados'
  const answer = ANSWER_PARTS.find(([key]) => search[key] !== undefined)
  return answer?.[1] ?? 'gosto'
}

const PART_PATHS: Readonly<Record<MyTastePart, string>> = {
  gosto: MY_TASTE,
  notas: `${MY_TASTE}?aba=notas`,
  programas: `${MY_TASTE}?aba=programas`,
  dados: MY_DATA_PAGE,
  conta: ACCOUNT_PAGE,
}

/** A part's address: a view of Meu gosto, or the page Dados or Conta. With `at`, the ficha in it (`#conector`). */
export const myTastePath = (part: MyTastePart, at?: string) =>
  `${PART_PATHS[part]}${at ? `#${at}` : ''}`

/** Where a Meu gosto address that opens Dados or Conta goes now (#1419): the page, with the rest of its query (`?em=nome`,
 * without `aba`); null when it opens Meu gosto itself. `query` is the address's own, as the browser sent it. */
export function movedPart(query: string): string | null {
  const params = new URLSearchParams(query)
  const part = myTasteTab(Object.fromEntries(params))
  if (part !== 'dados' && part !== 'conta') return null
  params.delete('aba')
  const rest = params.toString()
  return `${PART_PATHS[part]}${rest ? `?${rest}` : ''}`
}

// The pages the layout pass (#219, map #218) moved: each old path's route redirects to where its screen lives now,
// and the Dono's own Pessoa page is Meu gosto. Client-safe.

/** Where each old page went. */
export const MOVED_TO = {
  myTaste: MY_TASTE,
  ratings: RATINGS_PATH,
  queue: QUEUE_PATH,
  feed: '/amigos',
  // The export page became the download in Meu gosto's Notas (#222), and
  // then Importar e exportar (#1301), then Levar daqui (#1421).
  export: `${MY_TASTE}/levar`,
  imports: `${MY_TASTE}/importar`,
  personImports: (person: string) => importsPath(person, false),
  feedback: feedbackPath,
  // `/feedback`, the Sessões whose Feedback is pending, kept the query.
  pendingFeedback: (search: URLSearchParams) => {
    search.set('filtro', PENDING_FEEDBACK_FILTER)
    return `${SESSIONS_PATH}?${search}`
  },
}

/** An old path's page: off to where the screen lives now, with the same
 * query (a form's `feito` or `erro` still reaches it). */
export function moved(path: string, search: string): never {
  throw redirect({ href: `${path}${search}` })
}

// The audio and subtitle preferences (#1802) of the logged-in Dono or a Person she keeps.
export const AUDIO_PROFILE_PATH = '/reproducao'

/** Where the app's Transmitir leads (`@filmes/finder/cast-address`, #4030). */
export const CAST_PAGE = '/transmitir'
/** The guide of the TVs (`@filmes/finder/tv-guide`, #4027), for the player,
 * which reads nothing else of it. */
export const TV_GUIDE_PATH = '/na-tv'
