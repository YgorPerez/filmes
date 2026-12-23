// The MCP server of `packages/mcp-server` over Streamable HTTP at `/mcp`, the URL of claude.ai's custom connector
// (#120). The SDK does the resource server's half: the protected resource metadata (RFC 9728), the bearer check and
// the `401` whose `WWW-Authenticate` points Claude to the metadata. The tokens come from `auth.ts`.
//
// Each request builds its own server for the account the token belongs to (`createMcpHandler`'s factory), and each
// tool call runs on the process's one engine as that account (#524), with her own Pessoa as the Owner, in its own
// Run: it sees only what the account has Acesso to (#516).

import {
  createMcpServer,
  type McpServerOptions,
  TOOLS,
} from '@filmes/mcp-server'
import type { AdminJobs, Engine } from '@filmes/engine'
import {
  buildOAuthProtectedResourceMetadata,
  createMcpHandler,
  requireBearerAuth,
  type McpHttpHandler,
} from '@modelcontextprotocol/server'
import {
  authFromEnvironment,
  type Auth,
  accountOf,
  adminOf,
  MCP_SCOPE,
  ownerOf,
  type OAuthServer,
} from './owners'
import { failureLinks } from '../../server/failure-link'
import { appAdminJobs, appEngine } from './engine'
import { servePersonal } from './finder-personal'
import { serverEnv } from './server-env'
import { signedSessionLink } from './session-link'

const METADATA_PATH = '/.well-known/oauth-protected-resource'

// The pilot includes the recommendation and Cartaz flow, plus the Session's Feedback, title lookup and Markdown
// fallback: the tools marked `session`.
const SESSION_TOOLS = TOOLS.filter((tool) => tool.session)

const plain = (status: number, message: string) =>
  new Response(message, {
    status,
    headers: {
      'cache-control': 'no-store',
      'content-type': 'text/plain; charset=utf-8',
    },
  })

/** The `/mcp` handler of the SDK over `engine`, one per process, with
 * `evaluate` in the process's admin worker (`adminJobs`, #1032) when given. */
export function mcpHandler(
  engine: () => Engine,
  adminJobs?: () => AdminJobs,
  tellAdmins?: McpServerOptions['tellAdmins'],
): McpHttpHandler {
  return createMcpHandler((ctx) => {
    const owner = ownerOf(ctx.authInfo)
    const account = accountOf(ctx.authInfo)
    // `mcpRequest` passes a verified token on every request.
    if (!owner || !account)
      throw new Error('MCP request without a verified account')
    // A non-admin's server has no `consult` nor `evaluate` at all.
    // `recommend` and `billboard` give the Dono the Link da Sessão the app
    // signs (#396), to open the Cartaz in the app (#899).
    const { APP_ORIGIN, AUTH_DATABASE_PATH } = serverEnv()
    return createMcpServer({
      engine: engine(),
      owner,
      account,
      admin: adminOf(ctx.authInfo),
      failureLinks: failureLinks(engine(), { owner, account }),
      ...(adminJobs && { adminJobs: adminJobs() }),
      ...(tellAdmins && { tellAdmins }),
      oauthScope: MCP_SCOPE,
      ...(ctx.authInfo?.extra?.chatgpt === true && { tools: SESSION_TOOLS }),
      ...(APP_ORIGIN && {
        sessionLink: (session: string) =>
          signedSessionLink(session, AUTH_DATABASE_PATH, APP_ORIGIN),
      }),
    })
  })
}

/** RFC 9728, at the root and at the path-aware address the SDK's clients
 * try first (`/.well-known/oauth-protected-resource/mcp`). */
function protectedResource(oauth: OAuthServer) {
  const origin = new URL(oauth.resource).origin
  const document = buildOAuthProtectedResourceMetadata({
    oauthMetadata: oauth.metadata(),
    resourceServerUrl: new URL(oauth.resource),
    scopesSupported: [MCP_SCOPE],
    resourceName: 'Finder',
    // Only a local origin (the e2e) is http; the login refuses any other.
    dangerouslyAllowInsecureIssuerUrl: origin.startsWith('http://'),
  })
  return Response.json(document, {
    headers: {
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
    },
  })
}

/** The SDK's bearer check over the tokens of `oauth`: the `401` that
 * points to the metadata, or the verified token with its Owner. */
const bearer = (oauth: OAuthServer) =>
  requireBearerAuth({
    verifier: {
      verifyAccessToken: (token) => oauth.verifyAccessToken(token),
    },
    requiredScopes: [MCP_SCOPE],
    resourceMetadataUrl: `${new URL(oauth.resource).origin}${METADATA_PATH}`,
    expectedResource: new URL(oauth.resource),
  })

/** The answer for the connector's paths (`/mcp`, the OAuth ones and their
 * metadata), or null for any other. */
export async function mcpRequest(
  request: Request,
  auth: Auth,
  handler: McpHttpHandler,
): Promise<Response | null> {
  const { pathname } = new URL(request.url)
  const oauth = auth.oauth
  if (pathname === METADATA_PATH || pathname === `${METADATA_PATH}/mcp`)
    return oauth && request.method === 'GET'
      ? protectedResource(oauth)
      : plain(404, 'Página não encontrada.')
  if (pathname !== '/mcp') return oauth ? oauth.handle(request) : null
  if (!oauth) return plain(503, 'O conector do Finder ainda não está ligado.')
  const authInfo = await bearer(oauth)(request)
  if (authInfo instanceof Response) return authInfo
  return handler.fetch(request, { authInfo })
}

let handler: McpHttpHandler | undefined

/** `mcpRequest` with the app's Auth (`authFromEnvironment`) and engine, and
 * its push to the admins. */
export const handleMcpRequest = (
  request: Request,
  tellAdmins?: McpServerOptions['tellAdmins'],
) =>
  mcpRequest(
    request,
    authFromEnvironment(),
    (handler ??= mcpHandler(appEngine, appAdminJobs, tellAdmins)),
  )

/** The Entrada pessoal of the Android phone (#2102), the other door of the
 * OAuth server's tokens, on the app's engine. */
export const handlePersonalRequest = (request: Request, action: string) =>
  servePersonal(request, action, appEngine())
