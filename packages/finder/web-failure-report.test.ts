import assert from 'node:assert/strict'
import { test } from 'node:test'
import { failedRequest } from './error-facts.ts'
import {
  describePlaying,
  rawOf,
  receiveFailures,
  reportFailure,
  saveWaiting,
  WAITING,
  waitingOf,
  type PageFailure,
} from './failure-report.ts'
import { browserOf, siteFailures, siteReport } from './web-failure-report.ts'

const AGENTS: [agent: string, (string | undefined)[]][] = [
  [
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
    ['chrome', '143.0', 'blink', 'linux', undefined],
  ],
  [
    'Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36',
    ['samsung', '29.0', 'blink', 'android', '16'],
  ],
  [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.3650.75',
    ['edge', '143.0', 'blink', 'windows', '10.0'],
  ],
  [
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.7499.92 Mobile/15E148 Safari/604.1',
    ['chrome', '143.0', 'webkit', 'ios', '18.5'],
  ],
  [
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15',
    ['safari', '26.1', 'webkit', 'macos', '10.15'],
  ],
  [
    'Mozilla/5.0 (X11; Linux x86_64; rv:145.0) Gecko/20100101 Firefox/145.0',
    ['firefox', '145.0', 'gecko', 'linux', undefined],
  ],
  ['curl/8', [undefined, undefined, undefined, undefined, undefined]],
]

void test('a user agent says the browser, its engine and the system', () => {
  for (const [
    agent,
    [browser, browserVersion, engine, system, version],
  ] of AGENTS)
    assert.deepEqual(browserOf(agent), {
      browser,
      browserVersion,
      engine,
      system,
      systemVersion: version,
    })
})

void test('Brave says who it is beside the user agent of Chrome', () => {
  const { browser, browserVersion, engine } = browserOf(
    'Chrome/143.0.0.0',
    true,
  )
  assert.deepEqual(
    [browser, browserVersion, engine],
    ['brave', '143.0', 'blink'],
  )
})

void test('a browser that a program drives says that a test does (#5919)', () => {
  browsesWith(AGENTS[0]![0])
  const driven = (webdriver: boolean) => {
    Object.defineProperty(navigator, 'webdriver', {
      configurable: true,
      value: webdriver,
    })
    return siteReport('V1', {}).device.test
  }
  assert.equal(driven(true), true)
  assert.equal(driven(false), undefined)
})

const browsesWith = (userAgent: string) =>
  Object.defineProperty(navigator, 'userAgent', {
    configurable: true,
    value: userAgent,
  })

/** This device: what it keeps, whether it is connected, and what the server
 * took. The page is `route`, of whoever is `who`. */
function device() {
  const kept = new Map<string, string>()
  const state = {
    online: true,
    /** null while the server cannot tell. */
    automatic: true as boolean | null,
    status: 204,
    who: 'lia' as string | undefined,
    took: [] as { watchers: string[]; report: Record<string, unknown> }[],
  }
  const localStorage = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  }
  const location = {
    origin: 'https://finder.example',
    pathname: '/filme/tt9000301',
  }
  const fetch = (_: string, init?: { body: string }) => {
    if (!state.online) return Promise.reject(new TypeError('Failed to fetch'))
    if (!init)
      return Promise.resolve(
        state.automatic === null
          ? Response.json({ automatic: false }, { status: 503 })
          : Response.json({ automatic: state.automatic }),
      )
    if (state.status === 204)
      state.took.push(JSON.parse(init.body) as (typeof state.took)[number])
    return Promise.resolve(new Response(null, { status: state.status }))
  }
  Object.assign(globalThis, { localStorage, location, fetch })
  browsesWith(AGENTS[0]![0])
  const reports = siteFailures('V1', () => ({
    route: '/_owner/filme/$id',
    who: state.who,
  }))
  return {
    state,
    waiting: () =>
      JSON.parse(kept.get(WAITING) ?? '[]') as Record<string, unknown>[],
    flush: reports.flush,
    send: reports.send,
    leave: (rows: object[]) => void kept.set(WAITING, JSON.stringify(rows)),
    /** Reports a failure and waits until it left or waits. */
    fail: async (failure: PageFailure) => {
      reports.send(failure, [])
      // One flush at a time (`navigator.locks`): this one ends after its own.
      await reports.flush()
    },
  }
}

const at = (
  place: string,
  error: Error = new TypeError('x is not a function'),
) => {
  error.stack = `${error.name}: ${error.message}\n    at f (${place})`
  return error
}
const OURS = 'https://finder.example/assets/film-AbCdEf12.js:1:20'

void test('an error of the page leaves with its kind, place and title, and nothing it said', async () => {
  const { fail, state, waiting } = device()
  const error = at(OURS, new TypeError('lia@example.org is not a function'))
  await fail({ operation: 'page', error })
  assert.equal(state.took.length, 1)
  const { report } = state.took[0]!
  assert.partialDeepStrictEqual(report, {
    client: 'site',
    operation: 'page',
    code: 'type_error',
    reason: 'not_a_function',
    route: '/_owner/filme/$id',
    film: 'tt9000301',
    stack: ['film-AbCdEf12.js:1:20'],
  })
  assert.doesNotMatch(JSON.stringify(report), /lia|example/)
  assert.deepEqual(waiting(), [])
})

void test('a failure with a name of its own keeps it over the kind of its error', async () => {
  const { fail, state } = device()
  await fail({ operation: 'page', code: 'logo_pixels', error: at(OURS) })
  assert.partialDeepStrictEqual(state.took[0]!.report, {
    code: 'logo_pixels',
    reason: 'not_a_function',
    stack: ['film-AbCdEf12.js:1:20'],
  })
})

void test('an error a page could not send leaves later as the same failure, and nothing it said waits', async () => {
  const { fail, state, waiting, flush } = device()
  const errors = [
    at(OURS, new TypeError('lia@example.org is not a function')),
    at(OURS, new DOMException('Lia said no', 'NotAllowedError')),
    at(OURS, new Error('Minified React error #418; visit lia.example')),
    at(OURS, new TypeError('Failed to fetch dynamically imported module: lia')),
    at(OURS, new Error(failedRequest('5b1c3a52-7c0b-4f43-9f0e-0a4be8b1c9d2'))),
  ]
  for (const error of errors) {
    const failure = { operation: 'page', error } as const
    const left = waitingOf(failure, [], 'V1', { who: 'lia' })
    saveWaiting([{ ...left, raw: rawOf(error) }])
    assert.doesNotMatch(JSON.stringify(waiting()[0]?.raw), /lia/i)
    await flush()
    await fail(failure)
  }
  const kinds = state.took.map(({ report }) => [
    report.code,
    report.request,
    report.stack,
  ])
  assert.deepEqual(
    kinds.filter((_, i) => i % 2 === 0),
    kinds.filter((_, i) => i % 2 === 1),
  )
  assert.deepEqual(
    kinds.filter((_, i) => i % 2 === 0).map(([code]) => code),
    [
      'type_error',
      'not_allowed_error',
      'react_418',
      'chunk_missing',
      'server_error',
    ],
  )
})

void test('with no connection it waits, counted, and leaves once there is one', async () => {
  const { fail, state, waiting, flush } = device()
  state.online = false
  await fail({ operation: 'page', error: at(OURS) })
  await fail({ operation: 'page', error: at(OURS) })
  assert.equal(waiting().length, 1)
  assert.doesNotMatch(JSON.stringify(waiting()), /is not a function/)
  await flush()
  assert.equal(waiting().length, 1)
  state.online = true
  await flush()
  assert.deepEqual(waiting(), [])
  assert.equal(state.took[0]?.report.times, 2)
  assert.equal(typeof state.took[0]?.report.waited, 'number')
})

void test('a server that is busy keeps it waiting, and one that refuses it does not', async () => {
  const { fail, state, waiting, flush } = device()
  for (const status of [503, 429]) {
    state.status = status
    await fail({ operation: 'page', error: at(OURS) })
    assert.equal(waiting().length, 1)
  }
  state.status = 400
  await flush()
  assert.deepEqual(waiting(), [])
})

void test('how slow a page was for a crawler is not told, and an error it met is', async () => {
  const CRAWLERS = [
    // Google's and Bing's on a computer name no system.
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Googlebot/2.1; +http://www.google.com/bot.html) Chrome/159.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36',
  ]
  const fps = {
    low: 7,
    mean: 13,
    worst: 150,
    ms: 2050,
    frames: 30,
    late: 21,
    launch: 9000,
    open: 3000,
  }
  const route = '/nome/$id'
  for (const agent of CRAWLERS) {
    const { state, fail, waiting } = device()
    browsesWith(agent)
    await fail({ operation: 'page', code: 'slow', route, took: 4200 })
    await fail({ operation: 'page', code: 'low_fps', route, fps })
    assert.deepEqual([state.took, waiting()], [[], []])
    await fail({ operation: 'page', error: at(OURS) })
    assert.equal(state.took[0]?.report.code, 'type_error')
  }
  // A phone's brand is not a crawler.
  const { state, fail } = device()
  browsesWith(
    'Mozilla/5.0 (Linux; Android 11; CUBOT P40) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36',
  )
  await fail({ operation: 'page', code: 'low_fps', route, fps })
  assert.equal(state.took[0]?.report.code, 'low_fps')
})

void test('a slow page leaves with its own route, title and time, and one of another route is another', async () => {
  const { fail, state, waiting, flush } = device()
  const slow = (route: string, film?: string) =>
    ({ operation: 'page', code: 'slow', route, film, took: 4200 }) as const
  state.online = false
  await fail(slow('/filme/$id', 'tt9000102'))
  await fail(slow('/filme/$id', 'tt9000102'))
  await fail(slow('/explorar'))
  await fail(slow('/voce'))
  assert.equal(waiting().length, 3)
  state.online = true
  await flush()
  const [film, explore] = state.took.map(({ report }) => report)
  assert.partialDeepStrictEqual(film, {
    code: 'slow',
    route: '/filme/$id',
    film: 'tt9000102',
    took: 4200,
    times: 2,
  })
  // Not the title of the page she went to meanwhile.
  assert.equal(explore?.route, '/explorar')
  assert.equal(explore?.film, undefined)
})

void test('while the server cannot say whether it may leave it waits, and a no deletes it', async () => {
  const { fail, state, waiting, flush } = device()
  state.automatic = null
  await fail({ operation: 'page', error: at(OURS) })
  assert.equal(waiting().length, 1)
  state.automatic = false
  await flush()
  assert.deepEqual(waiting(), [])
  assert.deepEqual(state.took, [])
})

void test('what a page that could not load this left is told as any other error, or dropped', async () => {
  const { flush, leave, state, waiting } = device()
  const row = (error: Error, when: number) => ({
    at: when,
    version: 'V1',
    who: 'lia',
    watchers: [],
    failure: { operation: 'page', route: '/' },
    raw: { name: error.name, message: error.message, stack: error.stack },
  })
  const now = Date.now()
  leave([
    row(at(OURS), now),
    row(at('chrome-extension://abc/x.js:1:1'), now + 1),
    row(at(OURS, new DOMException('stopped', 'AbortError')), now + 2),
    { ...row(at(OURS), now + 3), raw: undefined },
    row(at(OURS), now + 4),
  ])
  await flush()
  assert.equal(state.took.length, 1)
  assert.partialDeepStrictEqual(state.took[0]?.report, {
    code: 'type_error',
    reason: 'not_a_function',
    times: 2,
    stack: ['film-AbCdEf12.js:1:20'],
  })
  assert.doesNotMatch(JSON.stringify(state.took), /raw|is not a function/)
  assert.deepEqual(waiting(), [])
})

void test('a request given up by a page on its way out is none on the next one, and its other errors are', async () => {
  const { flush, state, waiting } = device()
  const left = (error: Error, leaving: boolean) => ({
    ...waitingOf({ operation: 'page', error }, [], 'V1', { who: 'lia' }),
    raw: rawOf(error),
    leaving,
  })
  const lost = at(OURS, new TypeError('Failed to fetch'))
  saveWaiting([left(lost, true), left(at(OURS), true)])
  await flush()
  saveWaiting([left(lost, false)])
  await flush()
  assert.deepEqual(
    state.took.map(({ report }) => report.code),
    ['type_error', 'network_error'],
  )
  assert.doesNotMatch(JSON.stringify(state.took), /leaving/)
  assert.deepEqual(waiting(), [])
})

void test('nothing is said while a file of her own is on the player', async () => {
  const { send, state, flush } = device()
  const stop = receiveFailures({ leaves: async () => true, send })
  const error = () => reportFailure({ operation: 'page', error: at(OURS) })
  const close = describePlaying(() => null)
  error()
  await flush()
  assert.deepEqual(state.took, [])
  close()
  error()
  await flush()
  stop()
  assert.equal(state.took.length, 1)
})

void test('only the newest 20 wait', async () => {
  const { fail, state, waiting } = device()
  state.online = false
  for (let line = 1; line <= 23; line++)
    await fail({
      operation: 'page',
      error: at(OURS.replace(':1:20', `:${line}:20`)),
    })
  assert.equal(waiting().length, 20)
  assert.match(JSON.stringify(waiting().at(-1)), /js:23:20/)
})

void test('what waited for one login never leaves in another, nor with the reports off', async () => {
  const { fail, state, waiting, flush } = device()
  state.online = false
  await fail({ operation: 'page', error: at(OURS) })
  state.online = true
  state.who = undefined
  await flush()
  assert.deepEqual(waiting(), [])
  state.automatic = false
  await fail({ operation: 'page', error: at(OURS) })
  assert.deepEqual(waiting(), [])
  assert.deepEqual(state.took, [])
})

void test('an extension, code that is not ours and someone who gave up are none', async () => {
  const { fail, state, waiting } = device()
  const errors = [
    at(`chrome-extension://abc/x.js:1:1)\n    at g (${OURS}`),
    at('moz-extension://abc/x.js:1:1'),
    at('https://ads.example/x.js:1:1'),
    new TypeError('ResizeObserver loop'),
    at(OURS, new DOMException('The user aborted a request.', 'AbortError')),
    null,
  ]
  for (const error of errors) await fail({ operation: 'page', error })
  assert.deepEqual(state.took, [])
  assert.deepEqual(waiting(), [])
})

void test('a failure the server already has goes with its number', async () => {
  const { fail, state } = device()
  const request = '0f52f556-d2d4-4609-8e2f-dd56d2d4d609'
  await fail({ operation: 'page', error: new Error(failedRequest(request)) })
  // What the answer itself says of it is no other.
  await fail({ operation: 'page', code: 'server_error', request })
  assert.equal(state.took.length, 1)
  assert.partialDeepStrictEqual(state.took[0]?.report, {
    code: 'server_error',
    request,
  })
})
