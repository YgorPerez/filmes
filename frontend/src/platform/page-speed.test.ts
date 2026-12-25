import { makeEngine, pageSpeeds } from '@filmes/engine'
import {
  afterAll,
  beforeAll,
  expect,
  onTestFinished,
  test,
  vi,
} from 'vite-plus/test'
import { asAdmin } from '../../../packages/engine/test/data/accounts.ts'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { tvOrigin } from '../../test/finder'
import * as engines from './engine'
import { handlePageSpeed } from './page-speed'

// `/api/velocidade` (#3484): where the site says how fast a page was, by four facts and nothing else.

const FILM = { page: 'film', device: 'phone', content: 1800, answer: 120 }

// The hour the sources are kept for is the process's, so the clock is too.
beforeAll(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})
afterAll(() => {
  vi.useRealTimers()
})

/** Each test's own address, as Nginx gives it: the limit is of the process. */
let address = 0

function site(fixture: Fixture) {
  const engine = makeEngine(fixture.vars)
  const app = vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  vi.stubEnv('APP_ORIGIN', tvOrigin)
  onTestFinished(async () => {
    app.mockRestore()
    vi.unstubAllEnvs()
    await engine.dispose()
  })
  const here = `198.51.100.${++address}`
  return {
    app,
    send: async (body: unknown, headers: Record<string, string> = {}) => {
      const answer = await handlePageSpeed(
        new Request(tvOrigin + '/api/velocidade', {
          method: 'POST',
          headers: { origin: tvOrigin, 'x-forwarded-for': here, ...headers },
          body: typeof body === 'string' ? body : JSON.stringify(body),
        }),
      )
      return answer?.status
    },
    kept: async () => engine.run(pageSpeeds, await asAdmin(fixture)),
  }
}

test('a page that says the four facts is counted, whoever is logged in', async () => {
  const { send, kept } = site(useFixture())
  expect(await send(FILM, { cookie: 'filmes_session=whoever' })).toBe(204)
  expect(await kept()).toMatchObject({
    output: [
      { page: 'film', device: 'phone', content: { count: 1, median: 1800 } },
    ],
  })
})

test('it refuses any other field, another site and what is no small JSON, and keeps nothing', async () => {
  const { send, kept } = site(useFixture())
  expect(await send({ ...FILM, path: '/filme/tt9000102' })).toBe(400)
  expect(await send('{')).toBe(400)
  expect(await send(JSON.stringify(FILM) + ' '.repeat(1000))).toBe(400)
  expect(await send(FILM, { origin: 'https://outro.example' })).toBe(403)
  expect(await kept()).toMatchObject({ output: [] })
})

test('one source sends 60 an hour, another is not held by it, and an hour later nothing of it is known', async () => {
  const { send, app } = site(useFixture())
  const keeps = vi.fn<() => Promise<object>>(async () => ({
    exitCode: 0,
    output: undefined,
  }))
  app.mockReturnValue({ run: keeps } as never)
  for (let i = 0; i < 60; i++) expect(await send(FILM)).toBe(204)
  expect(await send(FILM)).toBe(429)
  expect(keeps).toHaveBeenCalledTimes(60)
  expect(await send(FILM, { 'x-forwarded-for': '203.0.113.200' })).toBe(204)
  vi.advanceTimersByTime(3_600_000)
  expect(await send(FILM)).toBe(204)
})

test('an engine that cannot keep it now says so', async () => {
  const { send, app } = site(useFixture())
  vi.spyOn(console, 'error').mockImplementation(() => {})
  app.mockReturnValue({
    run: async () => ({
      exitCode: 1,
      output: { error: { code: 'internal', message: 'locked' } },
    }),
  } as never)
  expect(await send(FILM)).toBe(503)
})

test('only a POST to its address is its own', async () => {
  const get = new Request(tvOrigin + '/api/velocidade')
  expect(handlePageSpeed(get)).toBeNull()
  const other = new Request(tvOrigin + '/api/falhas', { method: 'POST' })
  expect(handlePageSpeed(other)).toBeNull()
})
