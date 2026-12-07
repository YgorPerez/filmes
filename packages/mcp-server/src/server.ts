// The MCP server on the engine, transport-free: stdio, `InMemoryTransport`
// in the tests and Streamable HTTP in the app (#120) all connect to what
// `createMcpServer` builds. One server per logged-in Pessoa: her slug is the
// `Owner` of every call (the commit author, "Você", the Dono of "dono"), and
// the app's server also runs every call as her Conta (#524), which sees only
// the Pessoas and Sessions it has Acesso to (#516).

import { Effect } from 'effect'
import type { AdminJobs, Engine, EvaluationProgress } from '@filmes/engine'
import { McpServer, type ServerContext } from '@modelcontextprotocol/server'
import { INSTRUCTIONS } from './instructions.ts'
import { isAdmin, type Tool, type ToolContext } from './tool.ts'
import { TOOLS } from './tools/index.ts'

export interface McpServerOptions {
  /** The process's engine (`makeEngine`), shared by every server. */
  readonly engine: Engine
  /** The logged-in Pessoa's slug, or null to let the engine take the Dono
   * of the data (the first `owner: true`), as the stdio server does. */
  readonly owner: string | null
  /** The Conta every call runs as (#524), when the edge knows it (the
   * HTTP login's grant): it sees only the Pessoas it has Acesso to and
   * their Sessions. Unset, the Conta whose own Pessoa is `owner`; with no
   * `owner` either (stdio), everything. */
  readonly account?: string
  /** The tools to serve; all of them by default. */
  readonly tools?: ReadonlyArray<Tool>
  /** Whether the Pessoa has `admin: true`, when the edge knows it (the
   * HTTP login reads it with the Owner): false leaves the admin tools out
   * of the server, so they are neither listed nor callable; true serves
   * them. Unset (stdio), each call of an admin tool reads the Dono's file
   * and answers `ADMIN_ONLY` to a non-admin. */
  readonly admin?: boolean
  /** The OAuth scope required by the HTTP bearer check, when applicable. */
  readonly oauthScope?: string
  /** Signs the Link da Sessão of a Session (#396), when the server runs in
   * the app: `recommend` and `billboard` give it to the Dono, who opens the
   * Cartaz in the app (#899). */
  readonly sessionLink?: (session: string) => string | null
  /** The process's heavy admin reads in a worker thread (#1032), when the
   * server runs in the app: `evaluate` waits on the worker there, and the
   * app keeps answering meanwhile. Unset (stdio), it runs on the engine. */
  readonly adminJobs?: AdminJobs
}

export const SERVER_INFO = { name: 'filmes', version: '0.2.0' }

/** The answer to a call of an admin tool by a Pessoa without `admin: true`:
 * coded as the engine's errors, though the engine never runs. */
export const ADMIN_ONLY = {
  error: {
    code: 'admin_only',
    message:
      'só uma Pessoa com admin: true no repo de dados usa esta ferramenta',
  },
} as const

/** Progress notifications for the call, if its client sent a token, and
 * the edge's Link da Sessão. */
const contextOf = (
  ctx: ServerContext,
  {
    sessionLink,
    adminJobs,
  }: Pick<McpServerOptions, 'sessionLink' | 'adminJobs'>,
): ToolContext => {
  const token = ctx.mcpReq._meta?.progressToken
  return {
    ...(sessionLink && { sessionLink }),
    ...(adminJobs && { adminJobs }),
    progress: (event: EvaluationProgress) =>
      token === undefined
        ? Effect.void
        : Effect.tryPromise(
            () =>
              ctx.mcpReq.notify({
                method: 'notifications/progress',
                params: { progressToken: token, ...event },
              }),
            // A client gone mid-run loses its progress, not the run.
          ).pipe(Effect.ignore),
  }
}

/** An absolute path of the server's disk, as an engine message may carry
 * one ("não há Sessão 'x' em /srv/.../sessions"). */
const SERVER_PATH = /(?:\/[^\s/'"`]+){2,}\/?/gu

/** The engine's error without the server's paths: the chat shows its
 * message, and only the last folder says anything
 * to them (#277). */
const withoutPaths = (output: unknown): unknown => {
  if (typeof output !== 'object' || output === null || !('error' in output))
    return output
  const { error } = output as { error: { message?: unknown } }
  if (typeof error.message !== 'string') return output
  const message = error.message.replaceAll(
    SERVER_PATH,
    (path) => path.split('/').findLast(Boolean) ?? path,
  )
  return { ...output, error: { ...error, message } }
}

const answer = (output: unknown, isError: boolean) => ({
  content: [
    {
      type: 'text' as const,
      text: JSON.stringify(isError ? withoutPaths(output) : output),
    },
  ],
  isError,
})

export function createMcpServer({
  engine,
  owner,
  account,
  tools = TOOLS,
  admin,
  oauthScope,
  sessionLink,
  adminJobs,
}: McpServerOptions): McpServer {
  const server = new McpServer(SERVER_INFO, { instructions: INSTRUCTIONS })
  for (const tool of tools.filter((t) => !t.admin || admin !== false))
    server.registerTool(
      tool.name,
      {
        description: tool.description,
        inputSchema: tool.input,
        annotations: tool.annotations,
        ...(oauthScope && {
          _meta: {
            securitySchemes: [{ type: 'oauth2', scopes: [oauthScope] }],
          },
        }),
      },
      async (input: unknown, ctx: ServerContext) => {
        const options = {
          ...(owner !== null && { owner }),
          ...(account !== undefined && { account }),
        }
        if (tool.admin && admin === undefined) {
          const allowed = await engine.run(isAdmin, options)
          if (allowed.exitCode !== 0 || !allowed.output)
            return answer(ADMIN_ONLY, true)
        }
        const outcome = await engine.run(
          tool.run(input as never, contextOf(ctx, { sessionLink, adminJobs })),
          options,
        )
        return answer(outcome.output, outcome.exitCode !== 0)
      },
    )
  return server
}
