import {
  type Result,
  authorize,
  destination,
  identity,
  isResult,
  rejected,
} from './form-post'
import type { GrantHolder, GrantRow, Owner } from './owners'
import { ACCOUNT_PAGE } from '#/content/paths'
import type { DisconnectCommand } from '#/content/connections'

// Meu gosto's "Aparelhos e apps conectados" (#2112, map #2090): the OAuth grants of the logged-in Conta, a phone's
// Entrada pessoal (`finder`) and each MCP connector (`mcp`), with the app's name, what it may do and when it was last
// used, and "Desconectar", which deletes the grant with its access and refresh tokens at once. Only her own: a grant of
// another Conta is never listed and never disconnected. Server only.

/** What she can do about her grants: the OAuth server's two calls. */
export type GrantStore = {
  grantsOf(holder: GrantHolder): GrantRow[]
  endGrant(holder: GrantHolder, grantId: string): boolean
}

/** What a grant lets its app do, as the list says it. */
export type ConnectionKind = 'phone' | 'connector'

export type ConnectionView = {
  id: string
  /** The name the app gave itself when it registered. */
  app: string
  kind: ConnectionKind
  /** ISO days, in São Paulo. */
  since: string
  lastUsed: string | null
}

/** Where the list sits on the Conta page. */
const CONNECTIONS_SPOT = 'conexoes'

const day = (ms: number) =>
  new Date(ms).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' })

const kindOf = (scopes: readonly string[]): ConnectionKind =>
  scopes.includes('finder') ? 'phone' : 'connector'

/** Her grants, the last used first. */
export function connections(
  store: GrantStore,
  holder: GrantHolder,
): ConnectionView[] {
  return store.grantsOf(holder).map((grant) => ({
    id: grant.id,
    app: grant.client.trim() || 'App sem nome',
    kind: kindOf(grant.scopes),
    since: day(grant.createdAt),
    lastUsed: grant.usedAt === null ? null : day(grant.usedAt),
  }))
}

/** "Desconectar": `conexao` names one of her grants. Back to the list; 404
 * for an id no grant of hers has. */
export function disconnect(
  request: { headers: Headers; data: { grant?: string } },
  owner: Owner | null,
  account: string | undefined,
  store: GrantStore | null,
  origin: string | undefined,
): Result {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  if (!account || !store) return rejected('Indisponível', 503)
  const grant = request.data.grant?.trim()
  if (!grant) return rejected('Pedido inválido', 400)
  return store.endGrant({ account, email: poster.email }, grant)
    ? destination(`${ACCOUNT_PAGE}#${CONNECTIONS_SPOT}`)
    : rejected('Conexão não encontrada', 404)
}

// --- the app's ---------------------------------------------------------------

/** Her grants for Meu gosto; null without the OAuth server or a Conta. */
export async function appConnections(
  owner: Owner,
): Promise<ConnectionView[] | null> {
  const [{ authFromEnvironment }, { requestAccount }] = await Promise.all([
    import('./owners'),
    import('./server-env'),
  ])
  const store = authFromEnvironment().oauth
  const account = requestAccount()
  return store && account
    ? connections(store, { account, email: owner.email })
    : null
}

/** "Desconectar"'s route for the app. */
export async function serveDisconnect(
  request: DisconnectCommand,
): Promise<Result> {
  const [{ owner, origin }, { authFromEnvironment }, { requestAccount }] =
    await Promise.all([
      identity(request.http),
      import('./owners'),
      import('./server-env'),
    ])
  return disconnect(
    request,
    owner,
    requestAccount(),
    authFromEnvironment().oauth,
    origin,
  )
}
