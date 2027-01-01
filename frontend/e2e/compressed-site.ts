// The site as production's Nginx serves it, for the timings that need the
// real weight (`slow-navigation.e2e.ts`, `first-command.e2e.ts`).

import { once } from 'node:events'
import { createReadStream, existsSync } from 'node:fs'
import {
  createServer,
  request as ask,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http'
import { join } from 'node:path'
import { createGzip } from 'node:zlib'

const PUBLIC = join(import.meta.dirname, '../.output/public')

/** Gives the Brotli copy the build made of a script or a style sheet to who
 * takes it, as `nginx/filmes.conf` does (#4913); false when there is none. */
function sendCopy(request: IncomingMessage, response: ServerResponse) {
  const [path = ''] = (request.url ?? '').split('?')
  const [, kind] = /^\/assets\/[\w.-]+\.(js|css)$/.exec(path) ?? []
  const takes = /\bbr\b/.test(String(request.headers['accept-encoding']))
  const copy = join(PUBLIC, `${path}.br`)
  if (!kind || !takes || !existsSync(copy)) return false
  response.writeHead(200, {
    'content-type': kind === 'js' ? 'application/javascript' : 'text/css',
    'content-encoding': 'br',
    'cache-control': 'public, max-age=31536000, immutable',
    vary: 'Accept-Encoding',
  })
  createReadStream(copy).pipe(response)
  return true
}

// The fixture serves raw assets. Mirror the production Nginx compression
// for these reads without Playwright routing, which disables HTTP caching.
export async function compressedSite(origin: string, port = 0) {
  const server = createServer((request, response) => {
    if (sendCopy(request, response)) return
    const upstream = ask(
      origin + (request.url ?? '/'),
      {
        method: request.method,
        // The site takes a change only from its own origin.
        headers: {
          ...request.headers,
          ...(request.headers.origin && { origin: new URL(origin).origin }),
        },
      },
      (reply) => {
        const headers = { ...reply.headers }
        const compress =
          !headers['content-encoding'] &&
          /text\/|javascript|json|svg/.test(headers['content-type'] ?? '')
        if (compress) {
          headers['content-encoding'] = 'gzip'
          delete headers['content-length']
        }
        response.writeHead(reply.statusCode ?? 502, headers)
        const body = compress ? reply.pipe(createGzip({ level: 5 })) : reply
        body.pipe(response)
      },
    )
    // The page posts its own speed as it leaves.
    request.pipe(upstream)
    upstream.on('error', () => response.destroy())
    response.on('close', () => upstream.destroy())
  })
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string')
    throw new Error('Missing HTTP port')
  return {
    origin: `http://127.0.0.1:${address.port}`,
    [Symbol.dispose]() {
      server.close()
      server.closeAllConnections()
    },
  }
}
