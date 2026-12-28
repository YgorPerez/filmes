import assert from 'node:assert/strict'
import { createReader, failureReason } from '../server/cinemark-reader.ts'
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
for (const [from, to, code] of [
  ['<p>Screen</p>', '', 'ambiguous page'],
  ['<p>H</p>', '<p>?</p>', 'unlabeled row'],
  [
    '<input type="checkbox">',
    '<input type="checkbox" checked>',
    'already numbered',
  ],
] as const) {
  await assert.rejects(
    readMap(expected, (url) =>
      offlinePage(url, renderedMap(false).replace(from, to)),
    ),
    (error: unknown) => {
      assert.equal(failureReason(error), code)
      return true
    },
  )
}
assert.equal(
  failureReason(Object.assign(new Error('sensitive'), { name: 'sensitive' })),
  'unknown',
)
// A second room heading in the same container makes the time ambiguous.
await assert.rejects(
  readMap({ ...expected, cinema: 'mooca', id: undefined }, (url) => {
    const html = url.pathname.endsWith('/assentos')
      ? renderedMap(false).replace(
          'Cinemark Internacional Shopping',
          'Mooca Plaza Shopping',
        )
      : `<button>Órbita de Vidro</button><div><div><p>SHOWTIMES AT: MOOCA PLAZA SHOPPING</p></div>
      <div><div><div><p>2D · LEGENDADO · ROOM 2</p><p>2D · LEGENDADO · ROOM 3</p></div>
      <div><div onclick="location.href='/filme/orbita-de-vidro/assentos?sessionId=${expected.id}'"><div><p>Hoje, 20 Nov</p><p>17h20</p></div></div></div></div></div></div>`
    return new Response(html, {
      headers: { 'content-type': 'text/html;charset=utf-8' },
    })
  }),
  /identity/,
)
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
const payload = await new Promise<string>((resolve, reject) => {
  const call = request({ method: 'POST', socketPath }, (res) => {
    let body = ''
    res.setEncoding('utf8')
    res.on('data', (chunk: string) => (body += chunk))
    res.on('error', reject)
    res.on('end', () => {
      if (res.statusCode === 200) resolve(body)
      else reject(new Error('Reader status ' + res.statusCode))
    })
  })
  call.on('error', reject)
  call.end(JSON.stringify(expected))
}).finally(() => service.close())
const chart: unknown = JSON.parse(payload)
assert(
  chart &&
    typeof chart === 'object' &&
    'rows' in chart &&
    Array.isArray(chart.rows),
)
assert.deepEqual(chart.rows[1], [
  { label: 'G1', status: 'available', dBox: false },
  { label: 'G2', status: 'available', dBox: false },
  null,
  { label: 'G7', status: 'available', dBox: false },
  { label: 'G6', status: 'available', dBox: false },
  null,
  null,
])

assert.deepEqual(chart.rows[2], [
  { label: 'H4', status: 'available', dBox: true },
  { label: 'H7', status: 'available', dBox: true },
  null,
  null,
  null,
  null,
  null,
])

assert('dBoxCheck' in chart && chart.dBoxCheck === 'number')
for (const label of ['8', '9']) {
  await assert.rejects(
    readMap(expected, (url) =>
      offlinePage(
        url,
        renderedMap(false).replace(
          'data-number="' + label + '"',
          'data-number="4"',
        ),
      ),
    ),
    /duplicate/,
  )
}
await assert.rejects(
  readMap(expected, (url) =>
    offlinePage(
      url,
      renderedMap(false).replace(
        'cell.dataset.number',
        "cell.dataset.number + '</p><p>8'",
      ),
    ),
  ),
  /duplicate/,
)
const ordinary = await readMap(expected, (url) =>
  offlinePage(
    url,
    renderedMap(false)
      .replace('<p>D-BOX</p>', '<p>Other</p>')
      .replace(/<div class="row">.*\n/g, (row) =>
        row.includes('<p>A</p>') ? row : '',
      )
      .replace('data-number="6"', 'data-number="?"'),
  ),
)
assert.equal(ordinary.dBoxCheck, undefined)
assert.equal(ordinary.unreadableNumbers, true)
const unclearStatus = await readMap(expected, (url) =>
  offlinePage(
    url,
    renderedMap(false).replaceAll('<path fill="white"', '<path fill="orange"'),
  ),
)
assert.equal(unclearStatus.dBoxCheck, 'availability')
assert.equal(unclearStatus.rows[2]?.[0], null)
assert.equal(unclearStatus.rows[1]?.[3]?.label, 'G7')

const hiddenLegend = await readMap(expected, (url) =>
  offlinePage(
    url,
    renderedMap(false).replace(
      '</style>',
      'div:has(>div>p) > svg {visibility:hidden}</style>',
    ),
  ),
)
assert.equal(hiddenLegend.dBoxCheck, 'type')
assert.equal(hiddenLegend.rows[2]?.[0], null)
assert.equal(hiddenLegend.rows[1]?.[3]?.label, 'G7')

const ambiguous = await readMap(expected, (url) =>
  offlinePage(
    url,
    renderedMap(false).replace(
      'cell.dataset.number',
      "cell.dataset.number + '</p><p>?'",
    ),
  ),
)
assert.equal(ambiguous.rows[2]?.[0], null)

await assert.rejects(
  readMap(expected, (url) =>
    offlinePage(
      url,
      renderedMap(false).replaceAll(
        '<path fill="white" d="M2 2h16v16H2Z"/>',
        '<rect width="20" height="20" rx="3.4" fill="white"/>',
      ),
    ),
  ),
  /legend/,
)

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
  /invalid showtime/,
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
