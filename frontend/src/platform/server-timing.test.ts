// Each engine call of a request, timed into its `Server-Timing` and, over
// 500 ms, into the log (#888), on the real engine fixture.
import { makeEngine, personStats, readPeople } from '@filmes/engine'
import { describe, expect, it } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { requestTimings, withRequestScope } from './request-scope'
import {
  callerOf,
  serverTimingHeader,
  timedEngine,
  withServerTiming,
} from './server-timing'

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
