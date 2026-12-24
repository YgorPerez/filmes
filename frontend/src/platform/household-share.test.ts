import { createHousehold, makeEngine, setHouseholdLogin } from '@filmes/engine'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  type Fixture,
  useFixture,
} from '../../../packages/engine/test/fixture.ts'
import type { HouseholdShareAction } from '#/content/household-share'
import { tvCasa, tvOrigin, tvOwner } from '../../test/finder'
import * as engines from './engine'
import { householdView, serveHouseholdLogin } from './households'
import * as owners from './owners'

// Entrar na Casa over HTTP (#3205): who the password and the link's address
// are given to, and what a browser gets by opening the link. What they are
// and when they stop is the engine's (`households/share.test.ts`).

const PASSWORD = 'uma senha da fixture'
type Asked = { owner?: typeof tvOwner; headers?: HeadersInit }

async function site(vars: Fixture['vars'], ip = '192.0.2.10') {
  const engine = makeEngine({
    ...vars,
    FILMES_DEBRID_CHAVE: 'fake-encryption-key-for-tests',
  })
  onTestFinished(engine.dispose)
  const app = vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  const currentOwner = vi.spyOn(owners, 'currentOwner')
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubEnv('APP_ORIGIN', tvOrigin)
  onTestFinished(() => {
    app.mockRestore()
    currentOwner.mockRestore()
    log.mockRestore()
    vi.unstubAllEnvs()
  })
  const saved = await engine.run(
    setHouseholdLogin(tvCasa, 'sala-bruno', PASSWORD),
    { owner: 'bruno' },
  )
  expect(saved.exitCode).toBe(0)
  const post = (
    action: HouseholdShareAction,
    body: object,
    { owner, headers }: Asked = {},
  ) => {
    currentOwner.mockResolvedValueOnce(owner ?? null)
    return serveHouseholdLogin(
      new Request(`${tvOrigin}/api/casa/${action}`, {
        method: 'POST',
        headers: {
          origin: tvOrigin,
          'x-forwarded-for': ip,
          ...Object.fromEntries(new Headers(headers)),
        },
        body: JSON.stringify(body),
      }),
      action,
    )
  }
  const asBruno = { owner: tvOwner }
  const link = async () => {
    const made = await post('compartilhar', { casa: tvCasa }, asBruno)
    expect(made.status).toBe(200)
    return (await made.json()) as { url: string; until: string; qr: string }
  }
  return { engine, post, asBruno, link, log }
}

test('a Dono signed in to the site is given the password and the link, never kept by a cache', async () => {
  const { post, asBruno, link } = await site(useFixture().vars)
  const shown = await post('senha', { casa: tvCasa }, asBruno)
  expect(shown.headers.get('cache-control')).toBe('private, no-store')
  expect(await shown.json()).toEqual({
    identifier: 'sala-bruno',
    password: PASSWORD,
  })
  const { url, until, qr } = await link()
  // After the `#`: no browser sends it, so no server's log has it.
  expect(url).toMatch(/^https:\/\/finder\.example\/entrar-na-casa#[\w-]{43}$/)
  expect(until).toBe('27 nov 2026')
  expect(qr).toMatch(/^<svg/)
  expect(url + qr).not.toContain(PASSWORD)
})

test('no one else is given them: a visitor, another Casa’s Dono, a device or phone token, another site', async () => {
  const { post, asBruno } = await site(useFixture().vars)
  const vera = { ...tvOwner, person: 'vera', name: 'Vera' }
  const others: Asked[] = [
    {},
    { owner: vera },
    { ...asBruno, headers: { authorization: 'Bearer token' } },
    { ...asBruno, headers: { origin: 'https://other.example' } },
  ]
  for (const action of ['senha', 'compartilhar', 'cancelar'] as const)
    for (const asked of others) {
      const refused = await post(action, { casa: tvCasa }, asked)
      expect(refused.status).toBeGreaterThanOrEqual(400)
      expect(await refused.text()).not.toMatch(/fixture|sala-bruno|#/)
    }
})

test('who opens the link sees the Casa’s name and enters, and the Casa’s session it gives cannot read the password', async () => {
  const { post, link, log } = await site(useFixture().vars)
  const chave = (await link()).url.split('#')[1]
  const seen = await post('convite', { chave })
  expect(await seen.json()).toEqual({
    name: 'Casa do Bruno',
    signedIn: false,
    leaves: false,
  })
  expect(seen.headers.get('set-cookie')).toBeNull()

  const entered = await post('aceitar', { chave })
  expect(entered.status).toBe(200)
  const cookie = entered.headers.get('set-cookie')!
  expect(cookie).toMatch(/^finder_casa=[\w-]{43}; Path=\/; HttpOnly; .*Secure$/)
  expect(cookie).not.toContain(chave)
  const headers = { cookie: cookie.split(';')[0]! }
  const view = await householdView(
    new Request(tvOrigin + '/perfis', { headers }),
    '',
    '',
  )
  expect(view?.profiles.map((p) => p.person)).toEqual(['bruno', 'iara', 'teo'])
  for (const action of ['senha', 'compartilhar', 'cancelar'] as const)
    expect((await post(action, { casa: tvCasa }, { headers })).status).toBe(403)
  expect(JSON.stringify(log.mock.calls)).not.toContain(chave)
})

test('a browser signed in to a Conta sees the name and keeps its Conta', async () => {
  const { post, asBruno, link } = await site(useFixture().vars)
  const chave = (await link()).url.split('#')[1]
  const seen = await post('convite', { chave }, asBruno)
  expect(await seen.json()).toEqual({
    name: 'Casa do Bruno',
    signedIn: true,
    leaves: false,
  })
  const refused = await post('aceitar', { chave }, asBruno)
  expect(refused.status).toBe(403)
  expect(refused.headers.get('set-cookie')).toBeNull()
})

test('a cancelled link and a made-up one are the same 404, and many of them make the client wait', async () => {
  const { post, asBruno, link } = await site(useFixture().vars, '192.0.2.11')
  const chave = (await link()).url.split('#')[1]
  expect((await post('cancelar', { casa: tvCasa }, asBruno)).status).toBe(200)
  const cancelled = await post('convite', { chave })
  const madeUp = await post('aceitar', { chave: 'x'.repeat(43) })
  expect(cancelled.status).toBe(404)
  expect(madeUp.status).toBe(404)
  expect(await cancelled.text()).toBe(await madeUp.text())
  for (let i = 0; i < 8; i++) await post('convite', { chave })
  expect((await post('convite', { chave })).status).toBe(429)
  // The Dono on the same network still shares.
  await link()
})

/** What the browser's own cookie is after it entered. */
const cookieOf = (entered: Response) => ({
  cookie: entered.headers.get('set-cookie')!.split(';')[0]!,
})
const seesProfiles = async (headers: { cookie: string }) =>
  (await householdView(new Request(tvOrigin + '/perfis', { headers }), '', ''))
    ?.profiles !== undefined

/** A second Casa of Bruno's, and its link's token. */
async function secondCasa({
  engine,
  post,
  asBruno,
}: Awaited<ReturnType<typeof site>>) {
  const made = await engine.run(createHousehold({ name: 'Sítio' }), {
    owner: 'bruno',
  })
  if (made.exitCode !== 0) throw new Error('no second Casa')
  const { household } = made.output
  await engine.run(setHouseholdLogin(household, 'sitio-bruno', PASSWORD), {
    owner: 'bruno',
  })
  const shared = await post('compartilhar', { casa: household }, asBruno)
  const { url } = (await shared.json()) as { url: string }
  return url.split('#')[1]
}

test('a client that enters many times waits, by the link and by the password', async () => {
  const { post, link } = await site(useFixture().vars, '192.0.2.12')
  const chave = (await link()).url.split('#')[1]
  for (let i = 0; i < 20; i++)
    expect((await post('aceitar', { chave })).status).toBe(200)
  const waits = await post('aceitar', { chave })
  expect(waits.status).toBe(429)
  expect(waits.headers.get('set-cookie')).toBeNull()

  const form = new FormData()
  form.set('identificador', 'sala-bruno')
  form.set('senha', PASSWORD)
  const byPassword = await serveHouseholdLogin(
    new Request(`${tvOrigin}/api/casa/entrar`, {
      method: 'POST',
      headers: { origin: tvOrigin, 'x-forwarded-for': '192.0.2.12' },
      body: form,
    }),
    'entrar',
  )
  expect(byPassword.headers.get('location')).toBe('/perfis?erro=limite')
  expect(byPassword.headers.get('set-cookie')).toBeNull()
})

test('a Casa with many browsers in it lets go of its own oldest, never of another Casa’s', async () => {
  const here = await site(useFixture().vars, '192.0.2.13')
  const { post, link } = here
  const chave = (await link()).url.split('#')[1]
  const other = cookieOf(
    await post('aceitar', { chave: await secondCasa(here) }),
  )
  const from = (i: number) => ({
    headers: { 'x-forwarded-for': `198.51.100.${i}` },
  })
  const first = cookieOf(await post('aceitar', { chave }, from(1)))
  const second = cookieOf(await post('aceitar', { chave }, from(2)))
  for (let i = 3; i <= 129; i++) await post('aceitar', { chave }, from(i))

  expect(await seesProfiles(first)).toBe(false)
  expect(await seesProfiles(second)).toBe(true)
  expect(await seesProfiles(other)).toBe(true)
})

test('a browser in another Casa hears that it will leave it', async () => {
  const here = await site(useFixture().vars, '192.0.2.14')
  const { post, link } = here
  const chave = (await link()).url.split('#')[1]
  const headers = cookieOf(await post('aceitar', { chave }))
  const asked = async (token: string | undefined) =>
    (await post('convite', { chave: token }, { headers })).json()

  expect(await asked(await secondCasa(here))).toEqual({
    name: 'Sítio',
    signedIn: false,
    leaves: true,
  })
  expect(await asked(chave)).toMatchObject({ leaves: false })
})
