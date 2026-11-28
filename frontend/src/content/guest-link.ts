import { sessionLinkSearch } from './session-link-address'

// A guest on the Link da Sessão (#399): "Não estou na lista" posts her name
// to `/participar/entrar`; once she is a Presente, she brings her own
// Letterboxd or Trakt on `/participar/importar`, which posts to
// `/participar/importar/enviar`. Shared by the pages and the server, so
// nothing here imports the engine.

export const GUEST_JOIN_ACTION = '/participar/entrar'

/** Why her name did not get her in, on the link's names (`entrada`). */
export const JOIN_REFUSALS = ['nome', 'longo', 'existe', 'falha'] as const
export type JoinRefusal = (typeof JOIN_REFUSALS)[number]

const isJoinRefusal = (value: unknown): value is JoinRefusal =>
  (JOIN_REFUSALS as readonly unknown[]).includes(value)

/** The link's search on its names: the link's, and `entrada` when her
 * name was refused. */
export const guestJoinSearch = (search: Record<string, unknown>) => ({
  ...sessionLinkSearch(search),
  entrada: isJoinRefusal(search.entrada) ? search.entrada : undefined,
})

const linkQuery = (session: string, token: string, person: string) =>
  new URLSearchParams({ sessao: session, chave: token, presente: person })

/** `/participar/importar`, for the guest the link chose. */
export const guestImportPath = (
  session: string,
  token: string,
  person: string,
): string => `/participar/importar?${linkQuery(session, token, person)}`

/** Where the import's forms post: the link rides in the address, so the
 * server knows whose page to go back to before it reads the upload. */
export const guestImportAction = (
  session: string,
  token: string,
  person: string,
): string => `/participar/importar/enviar?${linkQuery(session, token, person)}`

/** Why an import from the link did not run. */
export const GUEST_IMPORT_REFUSALS = [
  // No file, a file too big, or one that is neither Letterboxd's nor Trakt's.
  'arquivo',
  'grande',
  'origem',
  // No Letterboxd or Trakt profile by that name, or a private Trakt one.
  'usuario',
  'trakt-usuario',
  'trakt-privado',
  // Letterboxd or Trakt off the air, or Trakt off on this server.
  'fonte',
  'trakt-off',
  'pedido',
  'falha',
  'indisponivel',
] as const
export type GuestImportRefusal = (typeof GUEST_IMPORT_REFUSALS)[number]

/** What an import from the link did: a new file or profile read, or a
 * file that had come in before. */
export const GUEST_IMPORT_NOTICES = ['novo', 'repetido'] as const
export type GuestImportNotice = (typeof GUEST_IMPORT_NOTICES)[number]

const oneOf = <A extends string>(list: readonly A[], value: unknown) =>
  (list as readonly unknown[]).includes(value) ? (value as A) : undefined

const count = (value: unknown) => {
  const n = Number(value)
  return Number.isInteger(n) && n >= 0 ? n : undefined
}

/** The import page's search: the link's, and what the last post did. */
export const guestImportSearch = (search: Record<string, unknown>) => ({
  ...sessionLinkSearch(search),
  erro: oneOf(GUEST_IMPORT_REFUSALS, search.erro),
  feito: oneOf(GUEST_IMPORT_NOTICES, search.feito),
  notas: count(search.notas),
  vistos: count(search.vistos),
})

export type GuestImportSearch = ReturnType<typeof guestImportSearch>
