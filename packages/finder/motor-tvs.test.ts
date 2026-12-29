import assert from 'node:assert/strict'
import { test } from 'node:test'
import { receiveFailures } from './failure-report.ts'
import { motorTvs } from './motor-tvs.ts'
import type { WholeTvFrame } from './whole-tv.ts'

const settle = () => new Promise((done) => setTimeout(done, 5))

/** The loopback as the page sees it, and a browser that met the Motor. */
function computer({
  met = true,
  status = { tvs: true } as object | null,
  /** What it answers to the stream, and to what is asked. */
  stream = 200,
  ask = 204,
} = {}) {
  const asked: string[] = []
  const frames: WholeTvFrame[] = []
  let out: ReadableStreamDefaultController<Uint8Array> | undefined
  let ended = 0
  const fetcher = ((url: string, init: RequestInit = {}) => {
    const path = new URL(url).pathname
    if (init.method === 'POST') {
      asked.push(init.body as string)
      return Promise.resolve(new Response(null, { status: ask }))
    }
    asked.push('GET ' + path)
    if (!status) return Promise.reject(new TypeError('refused'))
    if (path === '/filmes')
      return Promise.resolve(
        Response.json({ service: 'filmes-motor', ready: false, ...status }),
      )
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => void (out = controller),
    })
    init.signal?.addEventListener('abort', () => {
      ended += 1
      out?.error(new DOMException('', 'AbortError'))
    })
    return Promise.resolve(new Response(body, { status: stream }))
  }) as typeof fetch
  const motor = motorTvs('casa-1', (frame) => void frames.push(frame), {
    met: () => met,
    fetcher,
  })
  return {
    motor,
    frames: () => frames.splice(0),
    asked: () => asked.splice(0),
    ended: () => ended,
    says: async (text: string) => {
      out?.enqueue(new TextEncoder().encode(text))
      await settle()
    },
    falls: async () => {
      out?.close()
      await settle()
    },
  }
}

const post = (body: object) => JSON.stringify(body)

void test('the list asks the Motor, and hears its frames whole', async () => {
  const pc = computer()
  pc.motor.act('search', {})
  await settle()
  assert.deepEqual(pc.asked(), ['GET /filmes', 'GET /filmes/tvs'])
  // What was asked waits for the session.
  await pc.says('{"type":"session","session":"S1"}\n{"type":"set')
  assert.deepEqual(pc.asked(), [
    post({ household: 'casa-1', do: 'search', session: 'S1' }),
  ])
  await pc.says('ups","tvs":[]}\n')
  assert.deepEqual(pc.frames(), [{ type: 'setups', tvs: [] }])
  pc.motor.act('code', { code: 'ABC123' })
  await settle()
  assert.deepEqual(pc.asked(), [
    post({ code: 'ABC123', do: 'code', session: 'S1' }),
  ])
})

void test('a browser that never met the Motor asks this computer nothing', async () => {
  const pc = computer({ met: false })
  pc.motor.act('search', {})
  pc.motor.act('cancel', {})
  await settle()
  assert.deepEqual(pc.asked(), [])
  assert.deepEqual(pc.frames(), [
    { type: 'nearby', tvs: [], trouble: 'get-motor' },
  ])
})

void test('one from before it, or that does not answer, is told apart', async () => {
  const old = computer({ status: {} })
  old.motor.act('search', {})
  await settle()
  assert.deepEqual(old.asked(), ['GET /filmes'])
  assert.deepEqual(old.frames(), [
    { type: 'nearby', tvs: [], trouble: 'old-motor' },
  ])
  const closed = computer({ status: null })
  closed.motor.act('search', {})
  await settle()
  assert.deepEqual(closed.frames(), [
    { type: 'nearby', tvs: [], trouble: 'no-motor' },
  ])
})

void test('a Motor that stops is told, and asked anew the next time', async () => {
  const pc = computer()
  pc.motor.act('search', {})
  await settle()
  await pc.says('{"type":"session","session":"S1"}\n')
  pc.asked()
  await pc.falls()
  assert.deepEqual(pc.frames(), [
    { type: 'nearby', tvs: [], trouble: 'no-motor' },
  ])
  pc.motor.act('search', {})
  await settle()
  assert.deepEqual(pc.asked(), ['GET /filmes', 'GET /filmes/tvs'])
})

void test('leaving ends the connection and says nothing', async () => {
  const pc = computer()
  pc.motor.act('search', {})
  await settle()
  await pc.says('{"type":"session","session":"S1"}\n')
  pc.motor.close()
  await settle()
  assert.equal(pc.ended(), 1)
  assert.deepEqual(pc.frames(), [])
})

void test('giving up a list never opens a connection', async () => {
  const pc = computer()
  pc.motor.act('cancel', {})
  await settle()
  assert.deepEqual(pc.asked(), [])
})

void test('a Motor that refuses leaves its status, and the list says it stopped', async (t) => {
  const said: object[] = []
  t.after(
    receiveFailures({
      leaves: () => Promise.resolve(true),
      send: (failure) => void said.push(failure),
    }),
  )
  const closed = computer({ stream: 503 })
  closed.motor.act('search', {})
  await settle()
  const lost = computer({ ask: 404 })
  lost.motor.act('search', {})
  await settle()
  await lost.says('{"type":"session","session":"S1"}\n')
  for (const pc of [closed, lost])
    assert.deepEqual(pc.frames(), [
      { type: 'nearby', tvs: [], trouble: 'no-motor' },
    ])
  assert.deepEqual(said, [
    {
      operation: 'action',
      code: 'refused_503',
      steps: [{ step: 'motor_tvs', ago: 0, status: 503 }],
    },
    {
      operation: 'action',
      code: 'refused_404',
      steps: [{ step: 'motor_ask', ago: 0, status: 404 }],
    },
  ])
})
