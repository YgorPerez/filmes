import assert from 'node:assert/strict'
import { createReader } from '../server/cinemark-reader.ts'
import { request } from 'node:http'
import { once } from 'node:events'
import { readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { readMap } from '../server/cinemark-browser.ts'
import { offlinePage, renderedMap } from './cinemark-pages.ts'

const expected = {
  id: '00000000-0000-4000-8000-000000000102',
  cinema: 'guarulhos' as const,
  title: 'Órbita de Vidro',
  time: '17:20',
  room: 'Sala 2',
  day: '2026-11-20',
  today: '2026-11-20',
  features: ['Legendado'],
}
const profiles = () =>
  readdirSync(tmpdir()).filter((name) =>
    name.startsWith('playwright_chromiumdev_profile-'),
  )
const original = new Set(profiles())
const socketPath =
  process.platform === 'win32'
    ? '//./pipe/cinemark-' + process.pid
    : '/tmp/cinemark-' + process.pid + '.sock'
const service = createReader((item) =>
  readMap(item, (url) => offlinePage(url, renderedMap(false))),
)
service.listen(socketPath)
await once(service, 'listening')
const chart = await new Promise<Awaited<ReturnType<typeof readMap>>>(
  (resolve, reject) => {
    const call = request({ method: 'POST', socketPath }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (chunk: string) => (body += chunk))
      res.on('end', () => resolve(JSON.parse(body)))
    })
    call.on('error', reject)
    call.end(JSON.stringify(expected))
  },
).finally(() => service.close())
assert.equal(chart.rows[1]?.[3]?.label, 'G7')
assert.equal(chart.rows[1]?.[4]?.label, 'G6')
assert.equal(chart.rows[1]?.[2], null)
assert.equal(chart.rows[1]?.[5], null)
assert.equal(chart.rows[1]?.[6], null)

for (const change of [
  { title: 'Outro filme' },
  { time: '17:30' },
  { room: 'Sala 1' },
  { features: ['Dublado'] },
  { day: '2026-11-21' },
]) {
  await assert.rejects(
    readMap({ ...expected, ...change }, (url) =>
      offlinePage(url, renderedMap(false)),
    ),
    /identity/,
  )
}

await assert.rejects(
  readMap({ ...expected, id: '../not-a-showtime' }, () => {
    throw new Error('tried unsafe target')
  }),
  /invalid screening/,
)
await assert.rejects(
  readMap(expected, () => Response.redirect('https://example.org/')),
  /redirect/,
)
await assert.rejects(
  readMap(expected, () =>
    Response.redirect(
      'https://www.cinemark.com.br/filme/orbita/assentos?sessionId=00000000-0000-4000-8000-000000000106',
    ),
  ),
  /redirect/,
)

for (const [from, to] of [
  ['Cinemark Internacional Shopping', 'Cinemark Mooca Plaza'],
  ['<p>Screen</p>', ''],
  ['data-number="6"', 'data-number="7"'],
] as const) {
  await assert.rejects(
    readMap(expected, (url) =>
      offlinePage(url, renderedMap(false).replace(from, to)),
    ),
  )
}

const uncertain = await readMap(expected, (url) =>
  offlinePage(
    url,
    renderedMap(false).replace('data-number="6"', 'data-number="?"'),
  ),
)
assert.equal(uncertain.incomplete, true)
assert.equal(uncertain.rows[1]?.[4], null)
await assert.rejects(
  readMap(expected, (url) =>
    offlinePage(url, '<p>Não foi possível carregar</p>'),
  ),
  { name: 'TimeoutError' },
)
assert.deepEqual(
  profiles().filter((name) => !original.has(name)),
  [],
)
