import { readFileSync } from 'node:fs'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { makeEngine } from '@filmes/engine'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { forgetOpenSubtitlesCom } from '../../server/subtitles/opensubtitles-com'
import { householdsFromEngine } from './households'
import { forgetServiceStatuses } from './household-services'

// The live status of the services a Casa configured (#2132, map #2129):
// OpenSubtitles answers from recordings, never the network.

const bruno = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.com',
  admin: false,
}
const casa = 'casa-do-bruno'
const LOGIN = { username: 'casa-do-bruno', password: 'fake-password' }

const recorded = (name: string) =>
  new Response(
    readFileSync(
      new URL(
        '../../../tests/fixture/gravacoes/legendas/' + name,
        import.meta.url,
      ),
    ),
  )

/** OpenSubtitles.com as `answer` says, the recordings by default; each
 * address asked is kept. */
function openSubtitles(
  answer: (path: string) => Promise<Response> | Response | undefined = () =>
    undefined,
) {
  const asked: string[] = []
  vi.stubGlobal(
    'fetch',
    async (input: string, init?: { signal?: AbortSignal }) => {
      const path = new URL(input).pathname
      asked.push(path)
      const own = answer(path)
      if (own) return own
      if (path.endsWith('/login'))
        return recorded('opensubtitles-com-login.json')
      if (path.endsWith('/infos/user'))
        return recorded('opensubtitles-com-user-info.json')
      init?.signal?.throwIfAborted()
      return new Response(null, { status: 404 })
    },
  )
  return asked
}

beforeEach(() => {
  forgetServiceStatuses()
  forgetOpenSubtitlesCom()
  vi.stubEnv('FILMES_OPENSUBTITLES_CHAVE', 'fake-app-key')
  onTestFinished(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })
})

function useHouseholds() {
  const fixture = useFixture()
  const engine = makeEngine({
    ...fixture.vars,
    FILMES_DEBRID_CHAVE: 'fake-encryption-key-for-tests',
  })
  onTestFinished(engine.dispose)
  return householdsFromEngine(engine)
}

const link = (port: ReturnType<typeof useHouseholds>) =>
  port.act(casa, { kind: 'opensubtitles', ...LOGIN }, bruno)

test('a linked OpenSubtitles account reads as active, with the downloads left today', async () => {
  const port = useHouseholds()
  openSubtitles()
  expect((await link(port)).exitCode).toBe(0)

  expect(await port.serviceStatus(casa, bruno)).toEqual({
    opensubtitles: {
      state: 'active',
      detail: {
        username: 'casa-do-bruno',
        level: 'Sub leecher',
        remaining: 17,
        allowed: 20,
      },
    },
  })
})

const vera = { ...bruno, person: 'vera', name: 'Vera', email: 'v@example.com' }

test('a Casa without an account has no status, and a Dono outside the Casa reads none', async () => {
  const port = useHouseholds()
  const asked = openSubtitles()
  expect(await port.serviceStatus(casa, bruno)).toEqual({})
  expect(asked).toEqual([])

  expect((await link(port)).exitCode).toBe(0)
  expect(await port.serviceStatus(casa, vera)).toBeNull()
})

test('a login OpenSubtitles now refuses reads as refused, and a service that fails as unavailable', async () => {
  const port = useHouseholds()
  let answer: Response | undefined
  openSubtitles((path) => (path.endsWith('/login') ? answer : undefined))
  expect((await link(port)).exitCode).toBe(0)

  answer = new Response(recorded('opensubtitles-com-login-refused.json').body, {
    status: 401,
  })
  forgetServiceStatuses()
  expect(await port.serviceStatus(casa, bruno)).toEqual({
    opensubtitles: { state: 'refused' },
  })

  answer = new Response(null, { status: 503 })
  forgetServiceStatuses()
  expect(await port.serviceStatus(casa, bruno)).toEqual({
    opensubtitles: { state: 'unavailable' },
  })
})

test('an OpenSubtitles that does not answer in 5 s reads as unavailable', async () => {
  const port = useHouseholds()
  let hang = false
  openSubtitles((path) =>
    hang && path.endsWith('/login')
      ? new Promise<Response>(() => {})
      : undefined,
  )
  expect((await link(port)).exitCode).toBe(0)

  hang = true
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const read = port.serviceStatus(casa, bruno)
  await vi.advanceTimersByTimeAsync(5000)
  expect(await read).toEqual({ opensubtitles: { state: 'unavailable' } })
})

test('the status is kept 5 minutes, and linking again or unlinking forgets it', async () => {
  const port = useHouseholds()
  const asked = openSubtitles()
  expect((await link(port)).exitCode).toBe(0)
  const logins = () => asked.filter((path) => path.endsWith('/login')).length

  await port.serviceStatus(casa, bruno)
  expect(logins()).toBe(2)
  await port.serviceStatus(casa, bruno)
  expect(logins()).toBe(2)

  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(Date.now() + 5 * 60_000)
  await port.serviceStatus(casa, bruno)
  expect(logins()).toBe(3)

  expect((await link(port)).exitCode).toBe(0)
  await port.serviceStatus(casa, bruno)
  expect(logins()).toBe(5)

  expect(
    (await port.act(casa, { kind: 'opensubtitles-remove' }, bruno)).exitCode,
  ).toBe(0)
  expect(await port.serviceStatus(casa, bruno)).toEqual({})
})

test('linking keeps a login only when OpenSubtitles takes it: refused and unavailable come back as the form refusals', async () => {
  const port = useHouseholds()
  let answer: Response | undefined
  openSubtitles((path) => (path.endsWith('/login') ? answer : undefined))

  answer = new Response('{}', { status: 401 })
  expect(await link(port)).toMatchObject({
    output: { error: { reason: 'opensubtitles_refused' } },
  })
  answer = new Response(null, { status: 502 })
  expect(await link(port)).toMatchObject({
    output: { error: { reason: 'opensubtitles_unavailable' } },
  })
  expect(await port.openSubtitles(casa, bruno)).toEqual({
    exitCode: 0,
    output: null,
  })
})
