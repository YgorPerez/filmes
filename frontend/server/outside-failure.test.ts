import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import { outsideLog } from '../test/outside-log'
import { AnswerError, outsideFailed } from './outside-failure'
import { call } from './real-debrid'

const KEY = 'secret-key'
const LINK = 'https://cdn.example/d/SECRETLINK/Invented.Film.mkv?token=secret'

test.each([
  [new AnswerError(503), 'status 503'],
  [new AnswerError('malformed'), 'malformed'],
  [new AnswerError('empty'), 'empty'],
  [new SyntaxError(`Unexpected token in ${LINK}`), 'malformed'],
  [new TypeError(`fetch failed: ${LINK} ${KEY}`), 'unreachable'],
  [new DOMException(`timed out: ${LINK}`, 'TimeoutError'), 'timeout'],
  [new Error(`Bruno ${KEY} ${LINK}`), 'failed'],
  [`${KEY} ${LINK}`, 'failed'],
])(
  'the line says how the service failed, and never what the error says (%#)',
  (error, kind) => {
    const lines = outsideLog()
    outsideFailed('deepl', 'translate', error)
    expect(lines()).toEqual([`outside: deepl translate: ${kind}`])
  },
)

test.each([
  [
    () => Response.json({ error: KEY, error_code: 22 }, { status: 503 }),
    'status 503 code 22',
  ],
  [() => new Response(LINK, { status: 502 }), 'status 502'],
  [() => new Response(LINK), 'malformed'],
  [() => Promise.reject(new TypeError(LINK)), 'unreachable'],
  [() => Promise.reject(new DOMException(LINK, 'TimeoutError')), 'timeout'],
])(
  "Real-Debrid's failure too, with its own code (%#)",
  async (answer, kind) => {
    vi.stubGlobal('fetch', async () => answer())
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
    const lines = outsideLog()
    await call(KEY, AbortSignal.timeout(5000), 'link', 'streaming/x').catch(
      (error: unknown) => outsideFailed('real-debrid', 'converted file', error),
    )
    expect(lines()).toEqual([`outside: real-debrid converted file: ${kind}`])
  },
)

test('equal lines within ten minutes are only counted, and the count goes on the next one', () => {
  const start = Date.now()
  vi.useFakeTimers({ now: start, toFake: ['Date'] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const lines = outsideLog()
  const down = () => outsideFailed('introdb', 'markers', new AnswerError(503))
  down()
  down()
  down()
  outsideFailed('introdb', 'markers', new AnswerError(500))
  vi.setSystemTime(start + 11 * 60_000)
  down()
  expect(lines()).toEqual([
    'outside: introdb markers: status 503',
    'outside: introdb markers: status 500',
    'outside: introdb markers: status 503 (and 2 more before)',
  ])
})
