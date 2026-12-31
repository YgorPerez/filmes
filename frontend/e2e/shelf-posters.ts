// A poster for every title of the fixture (#4428): it has almost none, and
// the shelves' timings ask when each picture is ready and whose it is.

import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:https'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Page } from '@playwright/test'

const RECORDINGS = join(import.meta.dirname, '../../tests/fixture/gravacoes')

interface Answer {
  readonly movie_results?: readonly object[]
  readonly tv_results?: readonly object[]
}

/** Copies the recorded answers to `folder`, where TMDB knows each title of
 * `database` and gives it a poster named by its id. */
export function recordPosters(database: string, folder: string) {
  cpSync(RECORDINGS, folder, { recursive: true })
  using db = new DatabaseSync(database, { readOnly: true })
  for (const row of db.prepare('SELECT id, titulo, kind FROM filmes').all()) {
    const id = String(row.id)
    const file = join(folder, 'tmdb', `find-${id}-pt-BR.json`)
    const poster_path = `/${id}.jpg`
    const show = row.kind === 'show'
    const entry = {
      id: Number(id.slice(2)),
      title: row.titulo,
      original_title: row.titulo,
      name: row.titulo,
      original_name: row.titulo,
    }
    const answer = existsSync(file)
      ? (JSON.parse(readFileSync(file, 'utf8')) as Answer)
      : {
          movie_results: show ? [] : [entry],
          tv_results: show ? [entry] : [],
        }
    const posters = (entries: readonly object[] = []) =>
      entries.map((one) => ({ ...one, poster_path }))
    writeFileSync(
      file,
      JSON.stringify({
        ...answer,
        movie_results: posters(answer.movie_results),
        tv_results: posters(answer.tv_results),
      }),
    )
  }
}

/** A certificate for TMDB's images, made in `folder`. */
function certificateIn(folder: string) {
  const [key, cert] = [join(folder, 'key.pem'), join(folder, 'cert.pem')]
  execFileSync(
    'openssl',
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

/** A stand-in for TMDB's images over HTTPS: a JPEG of its own for each title
 * and width, drawn by `painter`, as heavy as the ones TMDB gives. Its
 * certificate goes in `folder`. */
export async function posterSite(painter: Page, folder: string) {
  const drawn = new Map<string, Promise<Buffer>>()
  /** Asked ahead, so that no timing waits for the drawing. */
  const draw = (id: string, width: number) => {
    const name = `${id}-${width}`
    const jpeg =
      drawn.get(name) ??
      painter.evaluate(paint, { id, width }).then((url) => {
        return Buffer.from(url.split(',')[1]!, 'base64')
      })
    drawn.set(name, jpeg)
    return jpeg
  }
  const server = createServer(certificateIn(folder), (request, response) => {
    const [, width, id] =
      /\/t\/p\/w(\d+)\/(\w+)\.jpg$/u.exec(request.url ?? '') ?? []
    if (!width || !id) return response.writeHead(404).end()
    void draw(id, Number(width)).then((jpeg) =>
      response
        .writeHead(200, {
          'content-type': 'image/jpeg',
          'access-control-allow-origin': '*',
          'cache-control': 'public, max-age=31536000',
        })
        .end(jpeg),
    )
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string')
    throw new Error('Missing HTTPS port')
  return {
    port: address.port,
    draw,
    [Symbol.dispose]() {
      server.close()
      server.closeAllConnections()
    },
  }
}

/** In the page: blocks of colour from the picture's name, with some grain. A
 * name that starts with `wide` is a still, not a poster. */
export function paint({ id, width }: { id: string; width: number }) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = Math.round(id.startsWith('wide') ? width / 1.78 : width * 1.5)
  const context = canvas.getContext('2d')!
  let seed =
    Array.from(id).reduce((sum, char) => sum * 31 + char.charCodeAt(0), 7) %
    2_147_483_647
  const next = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647
  for (let i = 0; i < 400; i++) {
    context.fillStyle = `hsl(${next() * 360} 60% ${next() * 70}% / 0.6)`
    const size = (next() * width) / 3
    context.fillRect(
      next() * width - size / 2,
      next() * canvas.height - size / 2,
      size,
      size,
    )
  }
  return canvas.toDataURL('image/jpeg', 0.8)
}
