import { sessionLinkSearch } from './session-link-address'

/** "Excluir minha conta" (#606): the confirmation page. */
export const ACCOUNT_DELETION_PAGE = '/meu-gosto/excluir-conta'

/** The login page's query after a deletion: it says the Conta is gone. */
export const ACCOUNT_DELETED = 'conta=excluida'

/** Why the page came back: the handle typed was not hers, or the server
 * cannot delete now. */
const ERRORS = ['handle', 'indisponivel', 'falha'] as const
export type AccountDeletionError = (typeof ERRORS)[number]
export const isAccountDeletionError = (
  value: unknown,
): value is AccountDeletionError =>
  (ERRORS as readonly unknown[]).includes(value)

// Where Meu gosto and the Pessoas' screens live since the layout pass (#219,
// map #218): Meu gosto is the logged-in Dono's own Pessoa page, with her
// Notas, import and queue under it; the export is a download from the
// Notas section of any Pessoa's page (#222). The Sessões' are in
// `paths.ts`.
// The old paths (`/notas`, `/fila`, `/exportar`, `/importar`, `/feedback`)
// redirect here (`moved.ts`). Shared by the pages and the server routes that answer a
// form. Client-safe.

const slug = (value: string) => encodeURIComponent(value)

/** What the Estatísticas and the Retrospectiva count (#629): the films,
 * the Séries de TV, or both. */
export type StatsKind = 'films' | 'shows' | 'all'

/** The address word of each kind; the films are the page without one. */
export const KIND_PARAM: Readonly<Record<StatsKind, string | null>> = {
  films: null,
  shows: 'series',
  all: 'tudo',
}

/** `?ano=2025&tipo=series`, the parts that are not the default. */
const query = (year: number | null, kind: StatsKind) => {
  const parts = [
    year === null ? null : `ano=${year}`,
    KIND_PARAM[kind] === null ? null : `tipo=${KIND_PARAM[kind]}`,
  ].filter((part) => part !== null)
  return parts.length === 0 ? '' : `?${parts.join('&')}`
}

/** The example `/entrar` links to (#1178): a made-up night's Cartaz, open
 * to anyone (`routes/exemplo.tsx`). */
export const EXAMPLE_PATH = '/exemplo'

export const MY_TASTE = '/meu-gosto'
export const RATINGS_PATH = `${MY_TASTE}/notas`
export const QUEUE_PATH = `${MY_TASTE}/fila`

/** The home with her Prateleiras drawn by the server (#1280): the
 * browser without the script cannot take them streamed in. */
export const SHELVES_NOW_PATH = '/?prateleiras=agora'

/** The path whose tab the bar marks: another Pessoa's queue (`?de=`,
 * from her import page) is hers, under Pessoas, though its address is
 * Meu gosto's (#348). */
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

/** Levar daqui (#1421): her files for other apps and the send to her
 * Trakt, apart from the import, under her page. */
export const exportPath = (person: string, self: boolean) =>
  `${personPath(person, self)}/levar`

/** Her Estatísticas (#620), the Dono's own too; with a year, its tab
 * (#621). */
export const statsPath = (
  person: string,
  year: number | null = null,
  kind: StatsKind = 'films',
) => `/pessoas/${slug(person)}/estatisticas${query(year, kind)}`

/** Her Retrospectiva of a year (#624); with a kind, its switch (#629). */
export const yearInReviewPath = (
  person: string,
  year: number,
  kind: StatsKind = 'films',
) => `/pessoas/${slug(person)}/retrospectiva/${year}${query(null, kind)}`

/** `?como=` of her own Perfil in the follower's view (#1683, map #1676),
 * "Como os outros me veem". */
export const AS_FOLLOWER = 'seguidor'

/** `/u/<handle>?como=seguidor`: her Perfil as one of her followers sees
 * it. */
export const followerViewPath = (handle: string) =>
  `/u/${encodeURIComponent(handle)}?como=${AS_FOLLOWER}`

/** Her Estatísticas on her Perfil (#627); with a year, its tab. */
export const publicStatsPath = (
  handle: string,
  year: number | null = null,
  kind: StatsKind = 'films',
) => `/u/${slug(handle)}/estatisticas${query(year, kind)}`

/** Her Retrospectiva of a year on her Perfil (#627). */
export const publicYearInReviewPath = (
  handle: string,
  year: number,
  kind: StatsKind = 'films',
) => `/u/${slug(handle)}/retrospectiva/${year}${query(null, kind)}`

/** Her Retrospectiva's share image (#628): the link's preview (`og`) or a
 * phone's story. */
export const publicYearInReviewImagePath = (
  handle: string,
  year: number,
  format: 'og' | 'story',
) =>
  `${publicYearInReviewPath(handle, year)}/imagem.png${format === 'story' ? '?formato=story' : ''}`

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

/** Her current Watchlist as the CSV Letterboxd's watchlist imports
 * (#1301). */
export const letterboxdWatchlistCsvPath = (person: string) =>
  `/exportar/letterboxd-watchlist.csv?pessoa=${slug(person)}`

/** One of her Listas as the CSV Letterboxd's list import reads (#1301). */
export const letterboxdListCsvPath = (list: string) =>
  `/exportar/letterboxd-lista.csv?lista=${encodeURIComponent(list)}`

/** The Estatísticas of a group of Pessoas (#623): the Sessions they were
 * all in. */
export const groupStatsPath = (people: ReadonlyArray<string>) =>
  `/estatisticas/grupo?p=${people.map(slug).join(',')}`

/** The Retrospectiva of a group's year (#625): the Sessions they were
 * all in. */
export const groupYearInReviewPath = (
  people: ReadonlyArray<string>,
  year: number,
) => `/estatisticas/retrospectiva/${year}?p=${people.map(slug).join(',')}`

/** The Retrospectiva of a Casa's year (#625): its own Sessions. */
export const householdYearInReviewPath = (household: string, year: number) =>
  `/casas/${slug(household)}/retrospectiva/${year}`

/** A title's page (#472, #529): a film's under `/filme`, a Série de TV's
 * under `/serie`. */
export const titlePath = (id: string, kind: 'film' | 'show') =>
  `/${kind === 'show' ? 'serie' : 'filme'}/${slug(id)}`
/** Every public Lista a title is in (#1174); with a page after the
 * first. */
export const titleListsPath = (id: string, kind: 'film' | 'show', page = 1) =>
  `${titlePath(id, kind)}/listas${page > 1 ? `?pagina=${page}` : ''}`
/** `?pagina=` of that page: 1 and up, 1 for anything else. */
export const listsPage = (value: unknown): number => {
  const page = Number(value)
  return Number.isInteger(page) && page >= 1 ? page : 1
}
/** Her Diário (#593): the entries, and the form that registers a film. */
export const DIARY_PATH = '/diario'

/** Where the Diário's forms post. */
export const DIARY_SEND_PATH = `${DIARY_PATH}/enviar`

// The Link de reivindicação's addresses and queries (#521): the keeper's
// page under the Pessoa's, the public page the link opens, and the Google
// login that claims. Client-safe.

export const CLAIM_PATH = '/reivindicar'

/** Where a claim lands: Meu gosto, with `reivindicada=1`, which invites
 * her to bring her Letterboxd or Trakt (#1295). */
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

/** Why the login did not claim: the engine's reasons, in the page's
 * words. `notas`: her own Pessoa has Notas; `email`: another Pessoa has
 * the Google e-mail. */
const CLAIM_REFUSALS = ['notas', 'email'] as const
export type ClaimRefusal = (typeof CLAIM_REFUSALS)[number]

export const claimSearch = (search: Record<string, unknown>) => ({
  chave: key(search.chave),
  recusa: oneOf(CLAIM_REFUSALS)(search.recusa),
})

/** Whether a value is a key the app could have issued. */
export const isClaimKey = (value: unknown): value is string =>
  key(value) !== undefined

// Where a login goes back to (#1175): a title's page, which anyone opens,
// sends a visitor to `/entrar?voltar=<its path>`, and the login lands her
// there again. Only a film's or a series' own page, or a name's (#1633), is
// a way back: the value travels in a link anyone can write, so it is never
// an address.
// Client-safe and tiny: `/entrar` reads it in the entry chunk.

const TITLE_PAGE = /^\/(?:(?:filme|serie)\/tt|nome\/Q)\d{1,12}$/

/** `voltar` when it is a title's page; anything else is no way back. */
export const loginBack = (value: unknown): string | undefined =>
  typeof value === 'string' && TITLE_PAGE.test(value) ? value : undefined

/** `/entrar`, coming back to `back` after the login. */
export const signInPath = (back: string) =>
  `/entrar?voltar=${encodeURIComponent(back)}`

/** Where "Entrar com Google" starts the login, with the way back. */
export const googleLoginPath = (back?: string) =>
  back ? `/auth/google?voltar=${encodeURIComponent(back)}` : '/auth/google'

/** Why `/entrar` shows a refusal: the `recusa` of its query, which the
 * server's `/auth/*` redirects write (`platform/auth.ts`). */
const LOGIN_REFUSALS = [
  // A Pessoa already has the Google e-mail and is not this account's: only
  // a claim gives it to her (#497, #518).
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

// The Perguntas par a par's address (#181), `/participar/perguntas`, shared
// by the pages and the server, so nothing here imports the engine.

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

// The Como foi [quickReaction] page's address (#581, map #457):
// `/como-foi/<sessao>/<pessoa>?chave=…`, where one Presente gives her Nota
// in one tap. Shared by the page and the server, so nothing here imports
// the engine.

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

/** Como foi's page to bring her Letterboxd or Trakt (#1356): a guest's,
 * after the night too, on the same key. */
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

// Where a Sessão's screens live since the layout pass (#219, map #218): its
// Feedback is under the Sessão, at `contar`. `/feedback` redirects here
// (`moved.ts`). Client-safe.

export const SESSIONS_PATH = '/sessoes'
export const PENDING_FEEDBACK_FILTER = 'para-contar'
export const PENDING_FEEDBACK_PATH = `${SESSIONS_PATH}?filtro=${PENDING_FEEDBACK_FILTER}`
/** The list after Excluir (#936): it says "Sessão excluída.". */
export const SESSION_DELETED_NOTICE = 'excluida'
export const SESSION_DELETED = `feito=${SESSION_DELETED_NOTICE}`

export const sessionPath = (session: string) =>
  `${SESSIONS_PATH}/${encodeURIComponent(session)}`

/** Where the Dono tells how the Sessão went. */
export const feedbackPath = (session: string) =>
  `${sessionPath(session)}/contar`

export const sessionDeletePath = (session: string) =>
  `${sessionPath(session)}/excluir`
