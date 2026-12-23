// The one way out of the agent's sandbox: a server on a Unix socket. It passes the model's requests on with the real
// login, which the sandbox never holds, and opens a tunnel to the hosts it was given. Everything else is refused.

import { createServer, request as httpRequest, type Server } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { connect } from 'node:net'

/** What the sandbox says in place of the login. */
export const PLACEHOLDER = 'held-outside-the-sandbox'

const MODEL_PATHS = /^\/v1\/(messages(\/count_tokens)?|models(\/[\w.-]+)?)$/

export type GatewayOptions = {
  socket: string
  /** The login of Claude Code (`claude setup-token`). */
  login: string
  /** `host:port` a tunnel may reach: the host of the case's temporary link. */
  hosts: readonly string[]
  /** The model's API; a test puts its own here. */
  api?: string
}

export async function openGateway({
  socket,
  login,
  hosts,
  api = 'https://api.anthropic.com',
}: GatewayOptions): Promise<Server> {
  const upstream = new URL(api)
  const send = upstream.protocol === 'https:' ? httpsRequest : httpRequest
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://gateway')
    if (!MODEL_PATHS.test(url.pathname)) {
      response.writeHead(403).end()
      return
    }
    const { host: _, 'x-api-key': __, ...headers } = request.headers
    const passed = send(
      new URL(url.pathname + url.search, upstream),
      {
        method: request.method,
        headers: { ...headers, authorization: `Bearer ${login}` },
      },
      (answer) => {
        response.writeHead(answer.statusCode ?? 502, answer.headers)
        answer.pipe(response)
      },
    )
    passed.on('error', () => {
      if (response.headersSent) response.destroy()
      else response.writeHead(502).end()
    })
    response.on('close', () => passed.destroy())
    request.pipe(passed)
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
