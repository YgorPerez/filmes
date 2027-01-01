import { afterEach, expect, test, vi } from 'vite-plus/test'
import { PhoneBrowser } from './browser'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function fixture(failure = '') {
  const devtools = 'http://127.0.0.1:18189'
  const endpoint = 'ws://127.0.0.1:18189/devtools/browser'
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
  })
  const open = async () =>
    (
      await browser.newContext({
        origin: 'http://test.localhost:18180',
        cookies: [],
        network: 'slow',
      })
    ).newPage()
  return { browser, open, sockets, closed, marker: () => marker }
}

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
