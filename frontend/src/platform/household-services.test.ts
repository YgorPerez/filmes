import { outsideLog } from '../../test/outside-log'
import { readFileSync } from 'node:fs'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { makeEngine } from '@filmes/engine'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { forgetOpenSubtitlesCom } from '../../server/subtitles/opensubtitles-com'
import { householdsFromEngine } from './households'
import { forgetServiceStatuses } from './household-services'
import { serviceClock } from '../../test/service-clock'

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
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const path = new URL(input).pathname
    asked.push(path)
    // The login and its token never follow a redirect: a fetch that would
    // fails the check, and the test with it.
    const login = path.endsWith('/login') || path.endsWith('/infos/user')
    if (login && init?.redirect !== 'error') throw new Error('redirect')
    const own = answer(path)
    if (own) return own
    if (path.endsWith('/login')) return recorded('opensubtitles-com-login.json')
    if (path.endsWith('/infos/user'))
      return recorded('opensubtitles-com-user-info.json')
    init?.signal?.throwIfAborted()
    return new Response(null, { status: 404 })
  })
  return asked
}

beforeEach(() => {
  forgetServiceStatuses()
  forgetOpenSubtitlesCom()
  vi.stubEnv('FILMES_OPENSUBTITLES_CHAVE', 'fake-app-key')
  onTestFinished(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })
})

function useHouseholds(clock = serviceClock()) {
  const fixture = useFixture()
  const engine = makeEngine({
    ...fixture.vars,
    FILMES_DEBRID_CHAVE: 'fake-encryption-key-for-tests',
  })
  onTestFinished(engine.dispose)
  return householdsFromEngine(engine, clock)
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
  const lines = outsideLog()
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

  expect(lines()).toEqual([])

  answer = new Response(null, { status: 503 })
  forgetServiceStatuses()
  expect(await port.serviceStatus(casa, bruno)).toEqual({
    opensubtitles: { state: 'unavailable' },
  })
  expect(lines()).toEqual(['outside: opensubtitles account: status 503'])
})

test('an OpenSubtitles that does not answer in 5 s reads as unavailable', async () => {
  const clock = serviceClock()
  const port = useHouseholds(clock)
  let hang = false
  openSubtitles((path) =>
    hang && path.endsWith('/login')
      ? new Promise<Response>(() => {})
      : undefined,
  )
  expect((await link(port)).exitCode).toBe(0)

  hang = true
  clock.late = true
  expect(await port.serviceStatus(casa, bruno)).toEqual({
    opensubtitles: { state: 'unavailable' },
  })
  expect(clock.deadlines).toEqual([5000, 5000])
})

test('the status is kept 5 minutes, and linking again or unlinking forgets it', async () => {
  const clock = serviceClock()
  const port = useHouseholds(clock)
  const asked = openSubtitles()
  expect((await link(port)).exitCode).toBe(0)
  const logins = () => asked.filter((path) => path.endsWith('/login')).length

  await port.serviceStatus(casa, bruno)
  expect(logins()).toBe(2)
  await port.serviceStatus(casa, bruno)
  expect(logins()).toBe(2)

  clock.time += 5 * 60_000 - 1
  await port.serviceStatus(casa, bruno)
  expect(logins()).toBe(2)
  clock.time += 1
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

// DeepL's Free API (#2133): its usage answer, stubbed per test.
const KEY = 'fake-deepl-key:fx'

/** DeepL as `answer` says, a month of 1234 out of 500000 characters by
 * default; each key asked is kept. */
function deepl(
  answer: () => Promise<Response> | Response | undefined = () => undefined,
) {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    expect(input).toBe('https://api-free.deepl.com/v2/usage')
    expect(init?.redirect).toBe('error')
    asked.push(new Headers(init?.headers).get('authorization') ?? '')
    return (
      (await answer()) ??
      Response.json({ character_count: 1234, character_limit: 500000 })
    )
  })
  return asked
}

const saveKey = (port: ReturnType<typeof useHouseholds>, key = KEY) =>
  port.act(casa, { kind: 'deepl', key }, bruno)

test('a DeepL key the Free API takes is kept, and reads as active with the characters used this month', async () => {
  const port = useHouseholds()
  const asked = deepl()
  expect((await saveKey(port)).exitCode).toBe(0)
  expect(asked).toEqual(['DeepL-Auth-Key ' + KEY])
  expect(await port.deepl(casa, bruno)).toEqual({ configuredOn: '2026-11-20' })

  expect(await port.serviceStatus(casa, bruno)).toEqual({
    deepl: { state: 'active', detail: { used: 1234, limit: 500000 } },
  })
  expect(await port.serviceStatus(casa, vera)).toBeNull()
})

test('a DeepL key the Free API refuses, or a DeepL that does not answer, comes back as the form refusals and keeps nothing', async () => {
  const port = useHouseholds()
  let answer: Response | undefined
  deepl(() => answer)

  answer = new Response('{"message":"Wrong endpoint"}', { status: 403 })
  expect(await saveKey(port)).toMatchObject({
    output: { error: { reason: 'deepl_refused' } },
  })
  answer = new Response(null, { status: 503 })
  expect(await saveKey(port)).toMatchObject({
    output: { error: { reason: 'deepl_unavailable' } },
  })
  expect(await port.deepl(casa, bruno)).toBeNull()
})

test('a kept DeepL key now refused reads as refused, and one that does not answer in 5 s as unavailable', async () => {
  const clock = serviceClock()
  const port = useHouseholds(clock)
  let answer: () => Promise<Response> | Response | undefined = () => undefined
  deepl(() => answer())
  expect((await saveKey(port)).exitCode).toBe(0)

  answer = () => new Response(null, { status: 401 })
  expect(await port.serviceStatus(casa, bruno)).toEqual({
    deepl: { state: 'refused' },
  })

  answer = () => new Promise<Response>(() => {})
  forgetServiceStatuses()
  clock.late = true
  expect(await port.serviceStatus(casa, bruno)).toEqual({
    deepl: { state: 'unavailable' },
  })
  expect(clock.deadlines.at(-1)).toBe(5000)
})

test('the DeepL status is kept 5 minutes, and saving or removing the key forgets it', async () => {
  const port = useHouseholds()
  const asked = deepl()
  expect((await saveKey(port)).exitCode).toBe(0)

  await port.serviceStatus(casa, bruno)
  await port.serviceStatus(casa, bruno)
  expect(asked).toHaveLength(2)

  expect((await saveKey(port, 'other-deepl-key:fx')).exitCode).toBe(0)
  await port.serviceStatus(casa, bruno)
  expect(asked.at(-1)).toBe('DeepL-Auth-Key other-deepl-key:fx')
  expect(asked).toHaveLength(4)

  expect((await port.act(casa, { kind: 'deepl-remove' }, bruno)).exitCode).toBe(
    0,
  )
  expect(await port.serviceStatus(casa, bruno)).toEqual({})
})
