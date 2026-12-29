import { appFailures } from './app-failure-report.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  atPlace,
  connectionLost,
  listRead,
  screenOpening,
  screenSeen,
  timedReads,
} from './app-openings.ts'
import { receiveConnection } from './connection.ts'
import { receiveFailures } from './failure-report.ts'
import { openingPath } from './routes.ts'

/** One clock for the file, as one app has: it never goes back. */
let time = 0

/** The app of Ana on her Início, over a clock the test moves. */
function app(t: { mock: { method: typeof import('node:test').mock.method } }) {
  time += 1000
  t.mock.method(performance, 'now', () => time)
  const said: unknown[][] = []
  receiveFailures({
    leaves: () => Promise.resolve(true),
    send: (...failure) => void said.push(failure),
  })
  atPlace({ path: '/', watchers: ['ana'] })
  return { said, pass: (ms: number) => void (time += ms) }
}
const slow = (route: string, took: number, film?: string) => [
  { operation: 'page', code: 'slow', route, film, took },
  ['ana'],
]
const settled = () => new Promise((done) => setImmediate(done))

void test('a screen slow to open says so once it is here, by the pattern of its path', (t) => {
  const { said, pass } = app(t)
  const opened = screenOpening()
  pass(4100)
  assert.deepEqual(said, [])
  opened('/filme/tt9000301')
  assert.deepEqual(said, [slow('/filme/$id', 4100, 'tt9000301')])
})

void test('one that failed or was left says where it was going', (t) => {
  const { said, pass } = app(t)
  const failed = screenOpening()
  pass(10_000)
  failed(openingPath({ shape: 'list', tab: 'you' }))
  screenOpening(openingPath({ shape: 'film', tab: 'today' }))
  pass(3000)
  screenOpening()('/')
  assert.deepEqual(said, [slow('/voce', 10_000), slow('/filme/$id', 3000)])
})

void test('a list says so as it comes or as she leaves it, and not what comes later', async (t) => {
  const { said, pass } = app(t)
  atPlace({ path: '/sessoes/42-ana', watchers: ['ana'] })
  let resolve = () => {}
  listRead(new Promise<void>((done) => (resolve = done)))
  pass(3300)
  resolve()
  await settled()
  const leave = listRead(new Promise(() => {}))
  pass(5000)
  leave()
  leave()
  assert.deepEqual(said, [
    slow('/sessoes/$id', 3300),
    slow('/sessoes/$id', 5000),
  ])
})

void test('time behind another app or without a connection is not the screen’s', async (t) => {
  const { said, pass } = app(t)
  const opened = screenOpening()
  screenSeen(false)
  pass(60_000)
  screenSeen(true)
  pass(100)
  opened('/')
  const offline = Object.assign(new Error('no'), { code: 'offline' })
  let reject: (error: Error) => void = () => {}
  listRead(new Promise((_, no) => (reject = no)))
  pass(9000)
  receiveConnection(() => false)
  reject(offline)
  await settled()
  receiveConnection(() => true)
  const kept = screenOpening()
  pass(9000)
  connectionLost()
  kept('/')
  assert.deepEqual(said, [])
})

void test('a page’s read asks for the server’s own time and the wait before it, says them in the report and gives the page without them', async (t) => {
  const { said, pass } = app(t)
  const asked: (string | null)[] = []
  const read = timedReads((_, body) => {
    asked.push(body)
    pass(3200)
    return Promise.resolve('{"serverMs":239,"serverWaitMs":2700,"rows":[]}')
  })
  const opened = screenOpening()
  assert.deepEqual(await read('prateleiras', { person: 'ana' }), { rows: [] })
  pass(400)
  opened('/')
  assert.deepEqual(asked, [
    '{"person":"ana","serverTime":true,"serverWait":true}',
  ])
  assert.deepEqual(said, [
    [
      {
        operation: 'page',
        code: 'slow',
        route: '/',
        film: undefined,
        took: 3600,
        answer: 3200,
        server: 239,
        serverWait: 2700,
        after: 400,
      },
      ['ana'],
    ],
  ])
})

void test('a change she makes goes as it is, and a read that fails still fails', async (t) => {
  app(t)
  const asked: (string | null)[] = []
  const change = timedReads((_, body) => {
    asked.push(body)
    return Promise.resolve('{"serverMs":1}')
  })
  assert.deepEqual(await change('acao', { film: 'tt9000301' }), { serverMs: 1 })
  assert.deepEqual(await change('perfis'), {})
  assert.deepEqual(asked, ['{"film":"tt9000301"}', null])
  const no = Object.assign(new Error('no'), { code: 'offline' })
  await assert.rejects(
    timedReads(() => Promise.reject(no))('prateleiras', {}),
    no,
  )
})

void test('a page that did not open leaves why, and nothing the error says (#4972)', (t) => {
  const { said } = app(t)
  const failure = (message: string, code?: string) =>
    Object.assign(new Error(message), code && { code })
  screenOpening('/perfis').failed(failure('Page timed out', 'timeout'))
  screenOpening('/perfis').failed(failure('ana could not read', 'offline'))
  receiveConnection(() => false)
  screenOpening('/perfis').failed(failure('ana could not read', 'offline'))
  receiveConnection(() => true)
  screenOpening('/perfis').failed(failure('Broke'))
  assert.deepEqual(
    said.map(([failure, watchers]) => {
      const { error: _, ...rest } = failure as { error?: unknown }
      return [rest, watchers]
    }),
    ['timeout', 'offline', 'no_connection', 'unknown'].map((reason) => [
      {
        operation: 'page',
        route: '/perfis',
        film: undefined,
        steps: [{ step: 'open_page', ago: 0, reason }],
      },
      ['ana'],
    ]),
  )
})

void test('a page failure never sends an arbitrary error code (#4972)', (t) => {
  app(t)
  const sent: string[] = []
  receiveFailures(
    appFailures(
      async (_, body) => {
        sent.push(body)
        return '{}'
      },
      () => false,
      'finder-1146.js',
    ),
  )
  const secret = 'private@example.test'
  screenOpening('/perfis').failed(
    Object.assign(new Error(secret), { code: secret }),
  )
  assert.equal(sent.length, 1)
  assert.ok(!sent[0]!.includes(secret))
  assert.deepEqual(JSON.parse(sent[0]!).report.steps, [
    { step: 'open_page', ago: 0, reason: 'unknown' },
  ])
})

void test('a page she left before it failed leaves nothing', (t) => {
  const { said } = app(t)
  screenOpening('/perfis').failed(new Error('late'), false)
  assert.deepEqual(said, [])
})
