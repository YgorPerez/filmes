import { afterEach, expect, test, vi } from 'vite-plus/test'
import { voteClock, voteTimes, voteFailure } from '../vote-timing'
import { PhoneBrowser } from './browser'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function fixture(failure = '') {
  const devtools = 'http://127.0.0.1:18189'
  const endpoint = 'ws://127.0.0.1:18189/devtools/browser'
  const fifo: Array<() => void> = []
  const sockets: string[] = []
  const closed: string[] = []
  let marker = ''
  vi.stubGlobal('fetch', async (url: string) => {
    if (url === devtools + '/json/version')
      return Response.json({ webSocketDebuggerUrl: endpoint })
    if (url === devtools + '/json/list')
      return Response.json([
        { type: 'page', id: 'owner', url: marker + 'other' },
        { type: 'page', id: 'new', url: marker },
        ...(failure === 'ambiguous'
          ? [{ type: 'page', id: 'second', url: marker }]
          : []),
      ])
    if (url.startsWith(devtools + '/json/close/')) {
      closed.push(url.split('/').at(-1)!)
      return new Response()
    }
    throw new Error('unexpected request')
  })
  vi.stubGlobal(
    'WebSocket',
    class {
      static OPEN = 1
      readyState = 1
      onopen = () => {}
      onerror = () => {}
      onclose = () => {}
      onmessage = (_event: { data: string }) => {}
      constructor(url: string) {
        sockets.push(url)
        queueMicrotask(() => {
          if (failure === 'socket' && url !== endpoint) this.onerror()
          else this.onopen()
        })
      }
      send(data: string) {
        const { id, method, params } = JSON.parse(data) as {
          id: number
          method: string
          params: { url: string }
        }
        if (method === 'Target.createTarget') {
          marker = params.url
          if (failure === 'timeout' || failure === 'ambiguous') return
        }
        if (failure === 'fifo' && method === 'Input.dispatchTouchEvent') {
          fifo.push(() =>
            this.onmessage({ data: JSON.stringify({ id, result: {} }) }),
          )
          return
        }
        const reply =
          method === failure
            ? { error: { code: -32000, message: 'private detail' } }
            : { result: { targetId: 'new' } }
        this.onmessage({ data: JSON.stringify({ id, ...reply }) })
      }
      close() {
        this.onclose()
      }
    },
  )
  const browser = new PhoneBrowser({
    devtools,
    pictures: 'http://localhost:18183',
    emulate: false,
    strictCleanup: true,
  })
  const open = async () =>
    (
      await browser.newContext({
        origin: 'http://test.localhost:18180',
        cookies: [],
        network: 'slow',
      })
    ).newPage()
  return { fifo, browser, open, sockets, closed, marker: () => marker }
}

test('a rejected origin cleanup closes the gesture tab and prevents a receipt', async () => {
  const { browser, open, closed } = fixture('Storage.clearDataForOrigin')
  await open()
  await expect(browser.sweep()).rejects.toThrow('Gesture cleanup failed')
  expect(closed).toEqual(['new'])
})

test('opens a distinct loopback target and closes only its id', async () => {
  const { browser, open, sockets, closed, marker } = fixture()
  await open()
  const first = marker()
  expect(first).toMatch(/^http:\/\/127\.0\.0\.1:18180\/saude\?probe=.+/u)
  expect(sockets).toEqual([
    'ws://127.0.0.1:18189/devtools/browser',
    'ws://127.0.0.1:18189/devtools/page/new',
  ])
  await browser.sweep()
  expect(closed).toEqual(['new'])
  await open()
  expect(marker()).not.toBe(first)
  await browser.sweep()
})

test.each(['socket', 'Page.enable'])(
  'cleans up after failed %s without exposing protocol text',
  async (failure) => {
    const { browser, open, closed } = fixture(failure)
    await expect(open()).rejects.toThrow(
      /^DevTools (socket unavailable|command rejected \(-32000\))$/u,
    )
    await browser.sweep()
    expect(closed).toEqual(['new'])
  },
)

test.each(['timeout', 'ambiguous'])(
  'recovers only a unique marker after %s',
  async (failure) => {
    vi.useFakeTimers()
    const { open, closed, sockets } = fixture(failure)
    const failed = open().catch((error: Error) => error.message)
    await vi.runAllTimersAsync()
    expect(await failed).toBe('DevTools timeout: Target.createTarget')
    expect(closed).toEqual(failure === 'timeout' ? ['new'] : [])
    expect(sockets).toHaveLength(1)
  },
)

test('a rejected creation never borrows an existing tab', async () => {
  const { open, closed, sockets } = fixture('Target.createTarget')
  await expect(open()).rejects.toThrow('DevTools command rejected (-32000)')
  expect(closed).toEqual([])
  expect(sockets).toHaveLength(1)
})

const answer = { taken: 416, landed: 416, strayed: 0, already: false }

test('queued vote commands keep their host spacing even when delivered together', async () => {
  const { fifo, open, browser } = fixture('fifo')
  const { tab } = await open()
  vi.useFakeTimers()
  const clock = voteClock()
  tab.voteClock = clock
  clock.point()
  await tab.send('Input.dispatchTouchEvent', { type: 'touchStart' })
  vi.advanceTimersByTime(50)
  await tab.send('Input.dispatchTouchEvent', { type: 'touchEnd' })
  expect(fifo).toHaveLength(2)
  const pending = clock.snapshot()
  vi.advanceTimersByTime(55)
  fifo.shift()!()
  vi.advanceTimersByTime(3)
  fifo.shift()!()
  expect(pending.down.ack).toBeNull()
  expect(pending.up.ack).toBeNull()
  expect(clock.snapshot()).toMatchObject({
    down: { sent: 0, ack: 105 },
    up: { sent: 50, ack: 108 },
  })
  const times = voteTimes(
    [
      { type: 'pointerdown', at: 10292.1, capture: 10300 },
      { type: 'pointerup', at: 10295.2, capture: 10323.4 },
    ],
    7675.7,
    8187.5,
  )
  expect(times.hold).toBeCloseTo(3.1)
  expect(times.late).toBeCloseTo(104.6)
  expect(times.interval).toBeCloseTo(2104.6)
  expect(times.clickCapture).toBeNull()
  const check = vi.fn<() => Promise<void>>(async () => {})
  expect(await voteFailure(answer, times.late!, check)).toBe('cadence')
  expect(check).not.toHaveBeenCalled()
  expect(fifo).toHaveLength(0)
  await browser.sweep()
})

test('the vote window includes both limits and distinguishes a bad deck', async () => {
  const check = vi.fn<() => Promise<void>>(async () => {})
  for (const late of [-100, 100])
    expect(await voteFailure(answer, late, check)).toBeNull()
  for (const late of [-100.1, 100.1])
    expect(await voteFailure(answer, late, check)).toBe('cadence')
  expect(check).toHaveBeenCalledTimes(2)
  expect(
    await voteFailure(answer, 0, async () => {
      throw new Error('private detail')
    }),
  ).toBe('deck')
  expect(voteTimes([], 70, null)).toMatchObject({
    due: 570,
    down: null,
    late: null,
    interval: null,
    hold: null,
  })
})

test('pair mode checks the deck even on a cadence miss', async () => {
  expect(
    await voteFailure(
      answer,
      101,
      async () => {
        throw new Error('wrong draft')
      },
      true,
    ),
  ).toBe('deck')
  expect(await voteFailure(answer, -101, async () => {}, true)).toBe('cadence')
  expect(await voteFailure(answer, 100, async () => {}, true)).toBeNull()
})

test('host deadlines and wake times use the same monotonic origin as sends', () => {
  vi.useFakeTimers()
  const clock = voteClock(true)
  const wake = clock.timer('down', 500)!
  vi.advanceTimersByTime(521)
  wake()
  vi.advanceTimersByTime(2)
  clock.send('touchStart')
  expect(clock.snapshot().down).toMatchObject({
    start: 0,
    deadline: 500,
    wake: 521,
    sent: 523,
  })
})
