// The one way out of the agent's sandbox: a server on a Unix socket. It reads each request to the model whole, passes
// on the ones `model-request.ts` allows with the real login, which the sandbox never holds, and opens a tunnel to the
// hosts it was given. Everything else is refused.

import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http'
import { request as httpsRequest } from 'node:https'
import { connect } from 'node:net'
import { modelRequest } from './model-request.ts'

/** What the sandbox says in place of the login. */
export const PLACEHOLDER = 'held-outside-the-sandbox'

const MODEL_PATHS = /^\/v1\/messages(\/count_tokens)?(\?beta=true)?$/
const HEADERS =
  /^(accept|accept-encoding|content-type|user-agent|x-app|anthropic-version|anthropic-beta|anthropic-dangerous-direct-browser-access|x-stainless-[a-z-]+|x-claude-code-[a-z-]+)$/
/** The API's own limit for one request. */
const MAX_BYTES = 32 * 1024 * 1024

/** The body of a request, or null when it is too long or compressed. */
async function bodyOf(request: IncomingMessage) {
  if (request.headers['content-encoding'] !== undefined) return null
  const parts: Buffer[] = []
  let size = 0
  for await (const part of request as AsyncIterable<Buffer>) {
    size += part.length
    if (size > MAX_BYTES) return null
    parts.push(part)
  }
  return Buffer.concat(parts).toString('utf8')
}

export type GatewayOptions = {
  socket: string
  /** The login of Claude Code (`claude setup-token`). */
  login: string
  /** `host:port` a tunnel may reach: the host of the case's temporary link. */
  hosts: readonly string[]
  /** The model's API; a test puts its own here. */
  api?: string
  /** Told the status of each answer of the model, which the sandbox cannot
   * make up. */
  heard?: (status: number) => unknown
}

export async function openGateway({
  socket,
  login,
  hosts,
  api = 'https://api.anthropic.com',
  heard,
}: GatewayOptions): Promise<Server> {
  const upstream = new URL(api)
  const send = upstream.protocol === 'https:' ? httpsRequest : httpRequest
  const model = async (request: IncomingMessage, response: ServerResponse) => {
    const path = request.url ?? ''
    const asked =
      request.method === 'POST' && MODEL_PATHS.test(path)
        ? modelRequest((await bodyOf(request)) ?? '')
        : null
    if (asked === null) {
      response.writeHead(403, { connection: 'close' }).end()
      return
    }
    const headers = Object.fromEntries(
      Object.entries(request.headers).filter(([name]) => HEADERS.test(name)),
    )
    const passed = send(
      new URL(path, upstream),
      {
        method: 'POST',
        headers: {
          ...headers,
          authorization: `Bearer ${login}`,
          'content-length': Buffer.byteLength(asked),
        },
      },
      (answer) => {
        const status = answer.statusCode ?? 502
        heard?.(status)
        response.writeHead(status, answer.headers)
        answer.pipe(response)
      },
    )
    passed.on('error', () => {
      if (response.headersSent) response.destroy()
      else response.writeHead(502).end()
    })
    response.on('close', () => passed.destroy())
    passed.end(asked)
  }
  const server = createServer((request, response) => {
    // The other side went away in the middle.
    model(request, response).catch(() => response.destroy())
  })
  server.on('connect', (request, inside) => {
    inside.on('error', () => inside.destroy())
    if (!hosts.includes(request.url ?? '')) {
      inside.end('HTTP/1.1 403 Forbidden\r\n\r\n')
      return
    }
    const { hostname, port } = new URL(`http://${request.url}`)
    const outside = connect(Number(port || 80), hostname, () => {
      inside.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      outside.pipe(inside).pipe(outside)
    })
    outside.on('error', () => inside.destroy())
    inside.on('close', () => outside.destroy())
  })
  await new Promise<void>((ready, failed) => {
    server.once('error', failed).listen(socket, ready)
  })
  return server
}
