// @vitest-environment happy-dom
// What the site says of how fast the page the browser loaded was (#3484), over a browser that tells its own times.
import { QueryClient } from '@tanstack/react-query'
import { afterEach, expect, it, onTestFinished, vi } from 'vite-plus/test'

type Entry = { entryType: string; startTime: number } & Partial<{
  duration: number
  interactionId: number
}>

const content = (startTime: number): Entry => ({
  entryType: 'largest-contentful-paint',
  startTime,
})
const first = (startTime: number, duration: number): Entry => ({
  entryType: 'first-input',
  startTime,
  duration,
})
const touch = (startTime: number, duration: number, id = 1): Entry => ({
  entryType: 'event',
  startTime,
  duration,
  interactionId: id,
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.resetModules()
})

/** A page loaded at `path`, whose browser already saw `entries`. */
async function page(
  path: string,
  entries: Entry[],
  { coarse = true, hidden = false, online = true, now = 1e6 } = {},
) {
  const observers: {
    type?: string
    tell: (list: { getEntries: () => Entry[] }) => void
  }[] = []
  vi.stubGlobal(
    'PerformanceObserver',
    class {
      static supportedEntryTypes = [
        'largest-contentful-paint',
        'first-input',
        'event',
      ]
      type?: string
      constructor(
        readonly tell: (list: { getEntries: () => Entry[] }) => void,
      ) {
        observers.push(this)
      }
      observe({ type }: { type: string }) {
        this.type = type
        this.tell({
          getEntries: () => entries.filter((e) => e.entryType === type),
        })
      }
      takeRecords() {
        return []
      }
      disconnect() {
        this.type = undefined
      }
    },
  )
  const sent = vi.fn<
    (address: string, options: RequestInit) => Promise<Response>
  >(async () => new Response(null))
  vi.stubGlobal('fetch', sent)
  vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: coarse } as never)
  vi.spyOn(performance, 'getEntriesByType').mockImplementation((type) =>
    type === 'navigation'
      ? ([{ name: `https://finder.example${path}` }] as never)
      : [],
  )
  let time = now
  vi.spyOn(performance, 'now').mockImplementation(() => time)
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online)
  let seen = !hidden
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => !seen)
  let leave: (going: object) => void = () => {}
  const router = {
    latestLocation: { pathname: path.split('?')[0] },
    getMatchedRoutes: () => [[]],
    subscribe: (_: string, then: typeof leave) => {
      leave = then
      return () => {}
    },
  } as never
  // As the site does: the openings from the start, the speed once loaded.
  const { watchOpeningsOf } = await import('./page-openings')
  const { watchSpeed } = await import('./page-speed')
  onTestFinished(watchOpeningsOf(router, new QueryClient()))
  watchSpeed(router)
  return {
    sent,
    /** The browser sees more. */
    sees: (...more: Entry[]) => {
      for (const { type, tell } of observers)
        tell({ getEntries: () => more.filter((e) => e.entryType === type) })
    },
    /** The router opens another page `at` a time. */
    goes: (at: number) => {
      time = at
      leave({ pathChanged: true })
    },
    hides: () => {
      seen = false
      document.dispatchEvent(new Event('visibilitychange'))
      seen = true
    },
  }
}

const said = ({ sent }: { sent: ReturnType<typeof vi.fn> }) =>
  sent.mock.calls.map(([, { body }]) => JSON.parse(body) as unknown)

it('says four facts once, as the page is left: never the address, the title, a cookie or where she is', async () => {
  const film = await page('/filme/tt9000301?q=duna', [
    content(900),
    content(1843.4),
    first(4000, 96),
    touch(5200, 208),
  ])
  expect(film.sent).not.toHaveBeenCalled()
  film.hides()
  film.hides()
  expect(film.sent.mock.calls).toEqual([
    [
      '/api/velocidade',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          page: 'film',
          device: 'phone',
          content: 1843,
          answer: 208,
        }),
        // Neither the login's cookie nor the page's address goes along.
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        keepalive: true,
      },
    ],
  ])
})

it.each([
  ['/', 'home'],
  ['/explorar?genero=terror', 'explore'],
  ['/serie/tt9000401', 'series'],
  ['/nome/nm9000001', 'name'],
  ['/u/lia', 'profile'],
  ['/sessoes/2026-11-20-abc', 'session'],
  ['/participar?chave=segredo', 'session'],
  ['/pessoas/vera', 'other'],
  ['/constructor', 'other'],
])('calls %s only %s', async (path, kind) => {
  const open = await page(path, [content(700)], { coarse: false })
  open.hides()
  expect(said(open)).toEqual([{ page: kind, device: 'computer', content: 700 }])
})

it('counts the first ten seconds of touches, on the page the browser loaded', async () => {
  const open = await page('/filme/tt9000301', [
    content(700),
    first(2000, 48),
    // The pointer that only passed over.
    touch(2100, 900, 0),
  ])
  open.sees(touch(11_900, 120), touch(12_100, 700))
  open.goes(11_950)
  open.sees(touch(11_960, 400))
  open.hides()
  expect(said(open)).toEqual([
    { page: 'film', device: 'phone', content: 700, answer: 120 },
  ])
})

it('says nothing of a page opened hidden, with no connection, or with no time to say', async () => {
  const behind = await page('/', [content(90_000)], { hidden: true })
  behind.hides()
  expect(behind.sent).not.toHaveBeenCalled()
  vi.resetModules()
  const offline = await page('/', [content(700)], { online: false })
  offline.hides()
  expect(offline.sent).not.toHaveBeenCalled()
  vi.resetModules()
  const silent = await page('/', [])
  silent.hides()
  expect(silent.sent).not.toHaveBeenCalled()
})

it('a send that fails says nothing to her and leaves why in the failure reports', async () => {
  const open = await page('/', [content(700)])
  const failures = vi.fn<(failure: object) => void>()
  const { receiveFailures } = await import('@filmes/finder/failure-report')
  receiveFailures({ leaves: async () => true, send: failures })
  const lost = new TypeError('Failed to fetch')
  open.sent.mockRejectedValue(lost)
  open.hides()
  await vi.waitFor(() => expect(failures).toHaveBeenCalled())
  expect(failures.mock.calls[0]?.[0]).toMatchObject({
    operation: 'page',
    error: lost,
  })
})
