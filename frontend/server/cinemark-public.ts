import { createServer } from 'node:http'
import { get as secureGet } from 'node:https'
import { lookup } from 'node:dns/promises'
import { connect } from 'node:net'
import type { Duplex } from 'node:stream'
import { publicAddress } from './public-address.ts'

export const site = 'https://www.cinemark.com.br'
export const assets = 'https://br-www-frontend-ext-prod.cinemark.com.br'

async function addressOf(hostname: string, signal: AbortSignal) {
  signal.throwIfAborted()
  const timeout = new Promise<never>((_, reject) =>
    signal.addEventListener('abort', () => reject(new Error('timeout')), {
      once: true,
    }),
  )
  const { address } = await Promise.race([
    lookup(hostname, { family: 4 }),
    timeout,
  ])
  if (!publicAddress(address)) throw new Error('unsafe address')
  return address
}

// Verify the single partner redirect without following it.
export async function readPartner(url: URL, signal: AbortSignal) {
  const address = await addressOf(url.hostname, signal)
  return new Promise<Response>((resolve, reject) => {
    const request = secureGet(
      url,
      {
        agent: false,
        family: 4,
        lookup: (_host, _options, done) => done(null, address, 4),
        signal,
      },
      (reply) => {
        reply.destroy()
        resolve(
          new Response(null, {
            status: reply.statusCode ?? 500,
            headers: { location: reply.headers.location ?? '' },
          }),
        )
      },
    )
    request.on('error', reject)
  })
}

// The browser owns TLS and the site's public requests. A loopback-only,
// short-lived tunnel pins public IPs even on redirects and limits total bytes.
export async function tunnel(signal: AbortSignal) {
  const hosts = await Promise.all(
    [site, assets].map(async (origin) => {
      const host = new URL(origin).hostname
      return [host + ':443', await addressOf(host, signal)] as const
    }),
  )
  const sockets = new Set<Duplex>()
  let remaining = 24 * 1024 * 1024
  const server = createServer((_req, res) => res.writeHead(403).end())
  server.maxConnections = 24
  server.on('connect', (req, client, head) => {
    const address = hosts.find(([host]) => req.url === host)?.[1]
    if (!address || remaining <= 0 || signal.aborted) {
      client.destroy()
      return
    }
    const upstream = connect({ host: address, port: 443, signal }, () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      if (head.length) upstream.write(head)
      client.pipe(upstream).pipe(client)
    })
    const stop = () => {
      upstream.destroy()
      client.destroy()
      sockets.delete(client)
    }
    sockets.add(client)
    client.on('close', stop).on('error', (error) => {
      console.warn('Cinema tunnel failure', error.name)
      stop()
    })
    upstream.on('close', stop).on('error', (error) => {
      console.warn('Cinema connection failure', error.name)
      stop()
    })
    upstream.on('data', (chunk: Buffer) => {
      remaining -= chunk.length
      if (remaining <= 0) stop()
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const close = () => {
    server.close()
    server.closeAllConnections()
    for (const socket of sockets) socket.destroy()
  }
  const address = server.address()
  if (!address || typeof address === 'string') {
    close()
    throw new Error('socket')
  }
  return { proxy: 'http://127.0.0.1:' + address.port, close }
}
