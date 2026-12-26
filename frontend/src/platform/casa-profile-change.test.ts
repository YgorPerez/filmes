import { makeEngine, setHouseholdLogin } from '@filmes/engine'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  type Fixture,
  useFixture,
} from '../../../packages/engine/test/fixture.ts'
import { setFinderPin, tvCasa, tvOrigin, tvOwner } from '../../test/finder'
import { cookiesOf } from '../../test/cookies'
import { signedInAs } from '../../test/signed-in'
import { receiveFailures } from '@filmes/finder/failure-report'
import { changeCasaProfile } from '#/content/profile-change'
import * as engines from './engine'
import { householdView, serveHouseholdLogin } from './households'
import type * as owners from './owners'

// Changing profile from the face (#3674), `POST /api/casa/trocar`, in a
// browser that entered with the Casa's password: the PIN answered in place,
// and what each answer leaves open.

const PASSWORD = 'uma senha da fixture'

/** What `/perfis` shows for `person`, as a navigation or as the page
 * already open reads itself again (`refresh`). */
async function shownTo(cookie: string, person: string, mode?: 'refresh') {
  const view = await householdView(
    new Request(tvOrigin + '/perfis', { headers: { cookie } }),
    person,
    '',
    undefined,
    undefined,
    mode,
  )
  return (
    view?.selected?.viewers.map((p) => p.person) ??
    (view?.locked && 'asks ' + view.locked.person)
  )
}

/** What the menu does with the answer, in this browser. */
const menuOver =
  (post: (action: string, form: Record<string, string>) => Promise<Response>) =>
  async (person: string, pin?: string) => {
    const told: unknown[] = []
    const stop = receiveFailures({
      leaves: async () => true,
      send: ({ code }) => void told.push(code),
    })
    vi.stubGlobal('fetch', async (address: string, { body }: RequestInit) =>
      post(
        address.replace('/api/casa/', ''),
        Object.fromEntries(body as URLSearchParams),
      ),
    )
    const answer = await changeCasaProfile({ person }, pin)
    stop()
    vi.unstubAllGlobals()
    return { answer, told }
  }

async function casaBrowser({ vars }: Fixture, ip: string) {
  const engine = makeEngine(vars)
  onTestFinished(engine.dispose)
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  vi.spyOn(engines, 'appLinkEngine').mockReturnValue(engine)
  /** Another tab of this browser signed in with a Conta, or out of it. */
  let signOut = signedInAs(null)
  const signIn = (owner: owners.Owner | null) => {
    signOut()
    signOut = signedInAs(owner)
  }
  vi.stubEnv('APP_ORIGIN', tvOrigin)
  onTestFinished(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })
  await setFinderPin(engine, 'iara', '0482')
  const saved = await engine.run(
    setHouseholdLogin(tvCasa, 'sala-bruno', PASSWORD),
    { owner: 'bruno' },
  )
  expect(saved.exitCode).toBe(0)
  let cookie = ''
  const post = (
    action: string,
    form: Record<string, string>,
    origin = tvOrigin,
  ) =>
    serveHouseholdLogin(
      new Request(`${tvOrigin}/api/casa/${action}`, {
        method: 'POST',
        headers: { origin, cookie, 'x-forwarded-for': ip },
        body: new URLSearchParams(form),
      }),
      action,
    )
  const entered = await post('entrar', {
    identificador: 'sala-bruno',
    senha: PASSWORD,
  })
  cookie = cookiesOf(entered)
  const page = (person: string, mode?: 'refresh') =>
    shownTo(cookie, person, mode)
  const change = async (pessoa: string, pin: string) => {
    const answer = await post('trocar', { pessoa, pin })
    expect(answer.headers.get('cache-control')).toContain('no-store')
    return { status: answer.status, body: (await answer.json()) as unknown }
  }
  const fromMenu = menuOver(post)
  /** The cookie of a session the server no longer has. */
  const forgotten = () => void (cookie = cookie.replace(/=.*/, '=gone'))
  return { engine, post, page, change, signIn, fromMenu, forgotten }
}

test('a right PIN opens her profile, and leaving it closes it again', async () => {
  const { page, change } = await casaBrowser(useFixture(), '192.0.2.31')
  expect(await page('bruno')).toEqual(['bruno'])
  expect(await change('iara', '0482')).toEqual({
    status: 200,
    body: { href: '/perfis?pessoa=iara' },
  })
  expect(await page('iara')).toEqual(['iara'])
  expect(await page('bruno')).toEqual(['bruno'])
  expect(await page('iara')).toBe('asks iara')
})

test('a wrong PIN leaves the page she was on open, with its own PIN proved', async () => {
  const { engine, page, change } = await casaBrowser(useFixture(), '192.0.2.32')
  await setFinderPin(engine, 'teo', '1357')
  await page('bruno')
  await change('iara', '0482')
  await page('iara')
  expect(await change('teo', '0000')).toEqual({
    status: 403,
    body: { error: 'pin' },
  })
  expect(await page('iara', 'refresh')).toEqual(['iara'])
  await change('teo', '1357')
  expect(await page('teo')).toEqual(['teo'])
  expect(await page('iara')).toBe('asks iara')
})

test('the PINs of the menu and of the page count for one limit', async () => {
  const { post, change } = await casaBrowser(useFixture(), '192.0.2.33')
  const statuses = []
  for (let i = 0; i < 6; i++)
    statuses.push((await change('iara', '000' + i)).status)
  expect(statuses.at(-1)).toBe(429)
  expect(await change('iara', '0482')).toMatchObject({
    status: 429,
    body: { error: 'limite' },
  })
  const form = await post('desbloquear', { pessoa: 'iara', pin: '0482' })
  expect(form.status).not.toBe(200)
})

test('only a browser inside the Casa changes, and never from another site or with a Conta', async () => {
  const { post, signIn } = await casaBrowser(useFixture(), '192.0.2.34')
  const right = { pessoa: 'iara', pin: '0482' }
  expect((await post('trocar', right, 'https://other.example')).status).toBe(
    403,
  )
  const outsider = await post('trocar', { pessoa: 'vera', pin: '0482' })
  expect(outsider.status).toBe(403)
  signIn(tvOwner)
  expect((await post('trocar', right)).status).toBe(403)
})

test('a browser the Casa no longer knows goes to the login, and its refusal is told by its status (#3671)', async () => {
  const casa = await casaBrowser(useFixture(), '192.0.2.35')
  const { engine, page, fromMenu, signIn, forgotten } = casa
  expect(await fromMenu('iara', '0000')).toEqual({
    answer: { error: 'pin' },
    told: [],
  })
  const login = { href: '/perfis' }
  // Another tab signed in with a Conta.
  signIn(tvOwner)
  expect(await fromMenu('iara', '0482')).toEqual({
    answer: login,
    told: ['refused_403'],
  })
  signIn(null)
  // The Casa's password changed.
  await engine.run(setHouseholdLogin(tvCasa, 'sala-bruno', 'outra senha 1'), {
    owner: 'bruno',
  })
  expect(await fromMenu('iara', '0482')).toEqual({
    answer: login,
    told: ['refused_400'],
  })
  expect(await page('bruno')).toBeUndefined()
  // A deploy drops every session.
  forgotten()
  expect(await fromMenu('iara', '0482')).toEqual({
    answer: login,
    told: ['refused_401'],
  })
})

test('the face says how long the wait of the profile is (#3675)', async () => {
  const { fromMenu } = await casaBrowser(useFixture(), '192.0.2.36')
  for (const _ of Array(4))
    expect((await fromMenu('iara', '0000')).answer).toEqual({ error: 'pin' })
  // The fifth starts the wait, and the right one is not taken before its end.
  for (const pin of ['0000', '0482'])
    expect(await fromMenu('iara', pin)).toEqual({
      answer: { error: 'limite', wait: expect.closeTo(60, -1) },
      told: [],
    })
})
