import { expect, test, describe, it } from 'vite-plus/test'
import { attemptLimit } from './auth'
import {
  withRequestLog,
  fromThisSite,
  requestTimings,
  withRequestScope,
  callerOf,
  serverTimingHeader,
  timedEngine,
  withServerTiming,
} from './server-env'
import { makeEngine, personStats, readPeople } from '@filmes/engine'
import { useFixture } from '../../../packages/engine/test/fixture.ts'

const MINUTE = 60_000
const limit = () => attemptLimit({ max: 5, windowMs: MINUTE, waitMs: MINUTE })

test('five wrong attempts in a minute make the client wait a minute', () => {
  const brake = limit()
  for (let s = 0; s < 4; s++) brake.wrong('a', s * 1000)
  expect(brake.waiting('a', 4000)).toBe(false)
  brake.wrong('a', 4000)

  expect(brake.waiting('a', 5000)).toBe(true)
  expect(brake.waiting('b', 5000)).toBe(false)
  expect(brake.waiting('a', 4000 + MINUTE - 1)).toBe(true)
  expect(brake.waiting('a', 4000 + MINUTE)).toBe(false)
  expect(brake.waitLeft('a', 5000)).toBe(MINUTE - 1000)
  expect(brake.waitLeft('a', 4000 + MINUTE)).toBe(0)
})

test('wrong attempts spread over more than a minute never make it wait', () => {
  const brake = limit()
  for (let n = 0; n < 10; n++) {
    brake.wrong('a', n * 15_000)
    expect(brake.waiting('a', n * 15_000)).toBe(false)
  }
})

function setup(response: () => Response | Promise<Response>) {
  const lines: string[] = []
  let clock = 1000
  const fetch = withRequestLog(async () => response(), {
    write: (line) => lines.push(line),
    now: () => (clock += 12),
  })
  return { fetch, lines }
}

describe("the server's log of each request", () => {
  test('keeps only method, path, status and time', async () => {
    const { fetch, lines } = setup(() => new Response('ok', { status: 200 }))

    await fetch(
      new Request(
        'https://cinema.temestudo.cloud/oauth/callback?code=s3cr3t&state=xyz#top',
      ),
    )

    expect(lines).toEqual(['GET /oauth/callback 200 12ms'])
    expect(lines.join('\n')).not.toMatch(/s3cr3t|xyz|[?&=#]/)
  })

  test("leaves out a Stremio add-on's token (#698)", async () => {
    const { fetch, lines } = setup(() => new Response('{}', { status: 200 }))

    await fetch(
      new Request(
        'https://cinema.temestudo.cloud/stremio/s3cr3tT0ken/subtitles/movie/tt1.json',
      ),
    )

    expect(lines).toEqual(['GET /stremio/-/subtitles/movie/tt1.json 200 12ms'])
  })

  test('leaves out the body, the cookies, the e-mail and the IP', async () => {
    const { fetch, lines } = setup(() => new Response('{}', { status: 201 }))

    await fetch(
      new Request('https://cinema.temestudo.cloud/_serverFn/abc?x=1', {
        method: 'POST',
        headers: {
          'x-forwarded-for': '203.0.113.7',
          cookie: 'session=abc',
        },
        body: JSON.stringify({ email: 'ana@example.com' }),
      }),
    )

    expect(lines).toEqual(['POST /_serverFn/abc 201 12ms'])
  })

  test('the response goes on as it came', async () => {
    const { fetch } = setup(
      () => new Response('ok', { headers: { 'content-type': 'text/html' } }),
    )

    const response = await fetch(new Request('https://cinema.temestudo.cloud/'))

    expect(response.headers.get('content-type')).toBe('text/html')
    expect(await response.text()).toBe('ok')
  })

  test('a request that blows up on the server becomes a line with status 500', async () => {
    const { fetch, lines } = setup(() => {
      throw new Error('broke')
    })

    await expect(
      fetch(new Request('https://cinema.temestudo.cloud/x?y=1')),
    ).rejects.toThrow('broke')
    expect(lines).toEqual(['GET /x 500 12ms'])
  })
})

const ORIGIN = 'https://cinema.example'
const from = (headers: Record<string, string>) =>
  new Request(`${ORIGIN}/participar/votos`, { method: 'POST', headers })

describe('fromThisSite', () => {
  it("takes the link's no-referrer form, told apart by Sec-Fetch-Site", () => {
    expect(
      fromThisSite(
        from({ origin: 'null', 'sec-fetch-site': 'same-origin' }),
        ORIGIN,
      ),
    ).toBe(true)
    expect(
      fromThisSite(
        from({ origin: 'null', 'sec-fetch-site': 'cross-site' }),
        ORIGIN,
      ),
    ).toBe(false)
    expect(
      fromThisSite(
        from({ origin: ORIGIN, 'sec-fetch-site': 'same-site' }),
        ORIGIN,
      ),
    ).toBe(false)
  })

  it('falls back to the Origin without Fetch Metadata', () => {
    expect(fromThisSite(from({ origin: ORIGIN }), ORIGIN)).toBe(true)
    expect(fromThisSite(from({ origin: 'null' }), ORIGIN)).toBe(false)
    expect(
      fromThisSite(from({ origin: 'https://elsewhere.example' }), ORIGIN),
    ).toBe(false)
    expect(fromThisSite(from({}), ORIGIN)).toBe(false)
    expect(fromThisSite(from({ origin: ORIGIN }), undefined)).toBe(false)
  })
})

// Each engine call of a request, timed into its `Server-Timing` and, over
// 500 ms, into the log (#888), on the real engine fixture.

/** A clock that moves `steps` milliseconds at each read. */
const clock = (...steps: number[]) => {
  let at = 0
  let i = 0
  return () => (at += steps[i++ % steps.length] ?? 0)
}

describe('timedEngine', () => {
  it('keeps each call in the request, named by its caller, and logs the slow one', async () => {
    const fixture = useFixture()
    const base = makeEngine(fixture.vars)
    const lines: string[] = []
    // Each call starts at one read of the clock and ends at the next: the
    // first takes 20 ms, the second 700.
    const engine = timedEngine(base, {
      now: clock(0, 20, 0, 700),
      write: (line) => lines.push(line),
    })
    try {
      const timings = await withRequestScope(async () => {
        async function listThePeople() {
          return engine.run(readPeople)
        }
        expect((await listThePeople()).exitCode).toBe(0)
        expect((await listThePeople()).exitCode).toBe(0)
        return requestTimings()
      }, 'GET /pessoas')
      expect(timings).toEqual([
        { name: 'listThePeople', ms: 20 },
        { name: 'listThePeople', ms: 700 },
      ])
      expect(lines).toEqual(['engine: slow listThePeople 700ms (GET /pessoas)'])
    } finally {
      await base.dispose()
    }
  })
})

describe('server timing parts and request boundaries', () => {
  it('keeps each part a call names, as the caller’s, after the call', async () => {
    const fixture = useFixture()
    const base = makeEngine(fixture.vars)
    const engine = timedEngine(base, { write: () => {} })
    try {
      const timings = await withRequestScope(async () => {
        async function statsPage() {
          return engine.run(personStats({ person: 'bruno', period: 'all' }))
        }
        expect((await statsPage()).exitCode).toBe(0)
        return requestTimings()
      }, 'GET /pessoas/bruno/estatisticas')
      expect(timings.map((t) => t.name)).toEqual([
        'statsPage.filmSet',
        'statsPage.totals',
        'statsPage.ratings',
        'statsPage.decades',
        'statsPage.calendar',
        'statsPage.genres',
        'statsPage.countries',
        'statsPage.languages',
        'statsPage.crew',
        'statsPage.mostWatchedFilms',
        'statsPage.crowd',
        'statsPage.progress',
        'statsPage.themes',
        'statsPage.shows',
        'statsPage',
      ])
      expect(timings.filter((t) => t.part === true)).toHaveLength(14)
    } finally {
      await base.dispose()
    }
  })

  it('keeps nothing outside a request', async () => {
    const fixture = useFixture()
    const base = makeEngine(fixture.vars)
    try {
      expect((await timedEngine(base).run(readPeople)).exitCode).toBe(0)
      expect(requestTimings()).toEqual([])
    } finally {
      await base.dispose()
    }
  })
})

describe('callerOf', () => {
  it('names the first frame after the wrapper, never a path', () => {
    const stack = [
      'Error: engine call',
      '    at timedEngineRun (/app/server/chunks/engine-Ab12.mjs:10:5)',
      '    at Object.options (/app/server/chunks/sessions-Cd34.mjs:200:9)',
      '    at async appRequestOptions (/app/server/x.mjs:1:1)',
    ].join('\n')
    expect(callerOf(stack)).toBe('options')
  })

  it('names an anonymous caller by its file', () => {
    const stack = [
      'Error: engine call',
      '    at timedEngineRun (/app/a.mjs:1:1)',
      '    at /app/server/chunks/seed-grid.mjs:3:4',
    ].join('\n')
    expect(callerOf(stack)).toBe('seed-grid')
    expect(callerOf(undefined)).toBe('engine')
  })
})

describe('Server-Timing', () => {
  it('gives the total and each call, in order', () => {
    expect(
      serverTimingHeader([
        { name: 'options', ms: 12.34 },
        { name: 'seedTiles', ms: 1500 },
      ]),
    ).toBe(
      'engine;desc="2 engine calls";dur=1512.3, e1;desc="options";dur=12.3, e2;desc="seedTiles";dur=1500',
    )
    expect(serverTimingHeader([])).toBeUndefined()
  })

  it('leaves the parts out of the total, which they are inside of', () => {
    expect(
      serverTimingHeader([
        { name: 'statsPage.crew', ms: 300, part: true },
        { name: 'statsPage', ms: 400 },
      ]),
    ).toBe(
      'engine;desc="1 engine calls";dur=400, e1;desc="statsPage.crew";dur=300, e2;desc="statsPage";dur=400',
    )
  })

  it('goes on a response whose headers are fixed, and not on one with no call', async () => {
    const fetched = Response.redirect('https://example.org/', 303)
    const timed = withServerTiming(fetched, [{ name: 'options', ms: 1 }])
    expect(timed.status).toBe(303)
    expect(timed.headers.get('Server-Timing')).toContain('desc="options"')
    const plain = new Response('ok')
    expect(withServerTiming(plain, [])).toBe(plain)
    expect(plain.headers.has('Server-Timing')).toBe(false)
  })
})
