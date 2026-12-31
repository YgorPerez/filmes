// A stand-in for the hosts of pictures over HTTPS (#6042): the browser's `load` waits
// for every picture of a page, so one the real host never answered held a test
// until its time ran out. The browsers of a run ask this one by the name of the
// host (`imageRules`), whatever context or service worker asks.
import { execFileSync } from 'node:child_process'
import { createHash, X509Certificate } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:https'
import type { RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'

const PICTURE = join(
  import.meta.dirname,
  '../src/ui/fixture-posters/tt9000101.svg',
)

/** On Windows it comes with Git, off the PATH. */
const GIT_OPENSSL = 'C:\\Program Files\\Git\\usr\\bin\\openssl.exe'
const openssl = () =>
  process.platform === 'win32' && existsSync(GIT_OPENSSL)
    ? GIT_OPENSSL
    : 'openssl'

/** A certificate for TMDB's images, made in `folder`. */
function certificateIn(folder: string) {
  const [key, cert] = [join(folder, 'key.pem'), join(folder, 'cert.pem')]
  execFileSync(
    openssl(),
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '2',
      '-subj',
      '/CN=image.tmdb.org',
      '-keyout',
      key,
      '-out',
      cert,
    ],
    { stdio: 'ignore' },
  )
  return { key: readFileSync(key), cert: readFileSync(cert) }
}

/** `answer` over HTTPS on a port of its own, as a host of pictures. `key` is
 * what a browser takes the certificate by. Its files go in `folder`. */
export async function httpsImages(folder: string, answer: RequestListener) {
  const certificate = certificateIn(folder)
  const server = createServer(certificate, answer).listen(0, '127.0.0.1')
  await once(server, 'listening')
  return {
    port: (server.address() as AddressInfo).port,
    key: createHash('sha256')
      .update(
        new X509Certificate(certificate.cert).publicKey.export({
          type: 'spki',
          format: 'der',
        }),
      )
      .digest('base64'),
    [Symbol.dispose]() {
      server.close()
      server.closeAllConnections()
    },
  }
}

/** TMDB's posters and stills, and YouTube's of the trailers. */
const HOSTS = ['image.tmdb.org', 'i.ytimg.com']
const PICTURES = /^\/(?:t\/p|vi)\//u

/** The image host of a run: one drawing for every picture. The workers inherit
 * where it is. */
export async function imageHost(folder: string) {
  const picture = readFileSync(PICTURE)
  const host = await httpsImages(folder, (request, response) => {
    if (!PICTURES.test(request.url ?? '')) return response.writeHead(404).end()
    response
      .writeHead(200, {
        'content-type': 'image/svg+xml',
        'access-control-allow-origin': '*',
        'cache-control': 'public, max-age=31536000',
      })
      .end(picture)
  })
  process.env.E2E_IMAGES = `${host.port} ${host.key}`
  return host
}

/** The rule and the arguments that send a Chrome of this run there. Only the
 * workers have them: the config is read once before the run starts. */
export function imageRules() {
  const [port, key] = process.env.E2E_IMAGES?.split(' ') ?? []
  return port && key
    ? {
        rules: HOSTS.map((host) => `MAP ${host}:443 127.0.0.1:${port}`),
        args: [`--ignore-certificate-errors-spki-list=${key}`],
      }
    : { rules: [], args: [] }
}
