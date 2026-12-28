// The site as production's Nginx serves it, for the timings that need the
// real weight (`slow-navigation.e2e.ts`, `first-command.e2e.ts`).

import { once } from 'node:events'
import { createServer, request as ask } from 'node:http'
import { createGzip } from 'node:zlib'

// The fixture serves raw assets. Mirror the production Nginx compression
// for these reads without Playwright routing, which disables HTTP caching.
export async function compressedSite(origin: string) {
  const server = createServer((request, response) => {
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
  server.listen(0, '127.0.0.1')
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
