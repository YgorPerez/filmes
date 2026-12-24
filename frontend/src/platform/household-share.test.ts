import {
  cancelHouseholdLink,
  createHousehold,
  householdTvs,
  makeEngine,
  readHouseholdAccess,
  setHouseholdLogin,
  tvProfiles,
} from '@filmes/engine'
import { sharedAccess } from '../../server/administration'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  type Fixture,
  useFixture,
} from '../../../packages/engine/test/fixture.ts'
import type { HouseholdShareAction } from '#/content/household-share'
import { tvCasa, tvOrigin, tvOwner } from '../../test/finder'
import * as engines from './engine'
import { householdView, serveHouseholdLogin, serveTv } from './households'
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
  const appLink = vi.spyOn(engines, 'appLinkEngine').mockReturnValue(engine)
  const currentOwner = vi.spyOn(owners, 'currentOwner')
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubEnv('APP_ORIGIN', tvOrigin)
  onTestFinished(() => {
    app.mockRestore()
    appLink.mockRestore()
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
  expect(until).toBe('26 nov 2026')
  expect(qr).toMatch(/^<svg/)
  expect(url + qr).not.toContain(PASSWORD)
})

test('the Casa says the last day its link works, not the day it stops', async () => {
  const { engine, link } = await site(useFixture().vars)
  await link()
  const access = sharedAccess(
    await engine.run(readHouseholdAccess({ household: tvCasa }), {
      owner: 'bruno',
    }),
  )
  expect(access).toMatchObject({ status: { linkUntil: '26 nov 2026' } })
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

/** What the site and a device answer to the identifier with a password. */
async function byPassword(
  password: string,
  ip: string,
): Promise<string | number | null> {
  const body = new FormData()
  body.set('identificador', 'sala-bruno')
  body.set('senha', password)
  const answered = await serveHouseholdLogin(
    new Request(`${tvOrigin}/api/casa/entrar`, {
      method: 'POST',
      headers: { origin: tvOrigin, 'x-forwarded-for': ip },
      body,
    }),
    'entrar',
  )
  return answered.headers.get('location')
}
const byDevice: typeof byPassword = async (password, ip) =>
  (
    await serveTv(
      new Request(`${tvOrigin}/api/tv/entrar`, {
        method: 'POST',
        headers: { 'x-forwarded-for': ip },
        body: JSON.stringify({ identifier: 'sala-bruno', password }),
      }),
      'entrar',
    )
  ).status
const times = <A>(count: number, ask: () => Promise<A>) =>
  Promise.all(Array.from({ length: count }, ask))
const howMany = <A>(answers: readonly A[], one: A) =>
  answers.filter((answer) => answer === one).length

test('entries asked for at once count as those one after the other', async () => {
  const { post, link } = await site(useFixture().vars)
  const chave = (await link()).url.split('#')[1]
  const headers = { 'x-forwarded-for': '192.0.2.20' }
  const enter = async () =>
    (await post('aceitar', { chave }, { headers })).status
  const byLink = await times(30, enter)
  expect(howMany(byLink, 200)).toBe(20)
  expect(howMany(byLink, 429)).toBe(10)

  const other = { 'x-forwarded-for': '192.0.2.21' }
  for (let i = 0; i < 16; i++)
    await post('aceitar', { chave }, { headers: other })
  const entered = await times(8, () => byPassword(PASSWORD, '192.0.2.21'))
  expect(howMany(entered, '/perfis')).toBe(4)
  expect(howMany(entered, '/perfis?erro=limite')).toBe(4)
})

test('the limits count an IPv6 network as one client', async () => {
  const { post, link } = await site(useFixture().vars)
  const chave = (await link()).url.split('#')[1]
  const from = (network: string, i: number) => ({
    headers: { 'x-forwarded-for': `2001:db8:0:${network}::${i}` },
  })
  for (let i = 1; i <= 20; i++) await post('aceitar', { chave }, from('1', i))
  expect((await post('aceitar', { chave }, from('1', 21))).status).toBe(429)
  expect(await byPassword(PASSWORD, '2001:db8:0:1::22')).toBe(
    '/perfis?erro=limite',
  )
  expect((await post('aceitar', { chave }, from('2', 1))).status).toBe(200)

  for (let i = 1; i <= 10; i++)
    await post('convite', { chave: 'x'.repeat(43) }, from('3', i))
  expect((await post('convite', { chave }, from('3', 11))).status).toBe(429)
  for (let i = 1; i <= 10; i++)
    await byDevice('outra senha', `2001:db8:0:4::${i}`)
  expect(await byDevice(PASSWORD, '2001:db8:0:4::11')).toBe(429)
})

test.each([
  ['the site', byPassword, '/perfis?erro=entrada', '/perfis?erro=limite'],
  ['a device', byDevice, 401, 429],
] as const)(
  'passwords tried at once on %s: past the limit none is answered, a right one included',
  async (where, attempt, wrong, waits) => {
    const f = useFixture()
    const { engine } = await site(f.vars)
    const ip = where === 'the site' ? '192.0.2.22' : '192.0.2.23'
    const path = `households/${tvCasa}.md`
    const before = f.docs.read(path)
    // The right one is checked first and answered last.
    const run = engine.run
    let finish = () => {}
    const others = new Promise<void>((resolve) => (finish = resolve))
    const held = vi
      .spyOn(engine, 'run')
      .mockImplementationOnce(async (...asked: Parameters<typeof run>) => {
        const checked = await run(...asked)
        await others
        return checked
      })
    onTestFinished(() => held.mockRestore())
    const right = attempt(PASSWORD, ip)
    await vi.waitFor(() => expect(held).toHaveBeenCalledOnce())
    const tried = await times(13, () => attempt('outra senha', ip))
    finish()

    expect(howMany(tried, wrong)).toBe(10)
    expect(howMany(tried, waits)).toBe(3)
    expect(await right).toBe(waits)
    expect(f.docs.read(path)).toBe(before)
  },
)

const fromApp = async (
  action: 'casa-convite' | 'casa-entrar',
  chave: unknown,
  ip: string,
  headers: Record<string, string> = {},
) =>
  serveTv(
    new Request(`${tvOrigin}/api/tv/${action}`, {
      method: 'POST',
      headers: { 'x-forwarded-for': ip, ...headers },
      body: JSON.stringify({ chave }),
    }),
    action,
  )

test('the app reads whose Casa the link is of and enters it, as with the password (#3206)', async () => {
  const { link, engine, log } = await site(useFixture().vars)
  const chave = (await link()).url.split('#')[1]
  const seen = await fromApp('casa-convite', chave, '192.0.2.30')
  expect(seen.headers.get('cache-control')).toContain('no-store')
  expect(await seen.json()).toEqual({
    name: 'Casa do Bruno',
    household: tvCasa,
  })
  const entered = await fromApp('casa-entrar', chave, '192.0.2.30')
  expect(entered.headers.get('set-cookie')).toBeNull()
  const paired = (await entered.json()) as { deviceToken: string }
  const inside = await engine.run(tvProfiles(paired.deviceToken))
  expect(inside.output).toMatchObject({ household: tvCasa, target: false })
  expect(JSON.stringify(paired)).not.toContain(chave)
  expect(JSON.stringify(log.mock.calls)).not.toContain(chave)

  await engine.run(setHouseholdLogin(tvCasa, 'sala-bruno', 'outra senha'), {
    owner: 'bruno',
  })
  expect((await engine.run(tvProfiles(paired.deviceToken))).exitCode).not.toBe(
    0,
  )
})

test('a page of any site, a cookie or a token cannot enter for the app (#3206)', async () => {
  const { link } = await site(useFixture().vars)
  const chave = (await link()).url.split('#')[1]
  const others: Record<string, string>[] = [
    { origin: tvOrigin },
    { origin: 'https://other.example' },
    { cookie: 'finder_casa=x' },
    { authorization: 'Bearer token' },
  ]
  for (const headers of others)
    for (const action of ['casa-convite', 'casa-entrar'] as const)
      expect((await fromApp(action, chave, '192.0.2.31', headers)).status).toBe(
        403,
      )
})

test('in the app a cancelled link, a made-up one and no link are the same 404 (#3206)', async () => {
  const { post, asBruno, link } = await site(useFixture().vars)
  const chave = (await link()).url.split('#')[1]
  await post('cancelar', { casa: tvCasa }, asBruno)
  const said = new Set<string>()
  for (const action of ['casa-convite', 'casa-entrar'] as const)
    for (const token of [chave, 'x'.repeat(43), 'curto']) {
      const refused = await fromApp(action, token, '192.0.2.32')
      said.add(refused.status + (await refused.text()))
    }
  expect([...said]).toEqual(['404{"error":"not_found"}'])
  expect((await fromApp('casa-entrar', 7, '192.0.2.32')).status).toBe(400)
  expect(
    (await fromApp('casa-entrar', 'x'.repeat(65), '192.0.2.32')).status,
  ).toBe(400)
})

test('the app and the site share the limits of the link, asked for at once too (#3206)', async () => {
  const { post, link } = await site(useFixture().vars)
  const chave = (await link()).url.split('#')[1]
  const at = (ip: string) => ({ headers: { 'x-forwarded-for': ip } })
  for (let i = 0; i < 12; i++)
    await post('aceitar', { chave }, at('192.0.2.33'))
  const entered = (
    await times(20, () => fromApp('casa-entrar', chave, '192.0.2.33'))
  ).map(({ status }) => status)
  expect(howMany(entered, 200)).toBe(8)
  expect(howMany(entered, 429)).toBe(12)
  expect((await post('aceitar', { chave }, at('192.0.2.33'))).status).toBe(429)

  const wrong = 'x'.repeat(43)
  for (const [ip, ask] of [
    ['192.0.2.34', () => fromApp('casa-entrar', wrong, '192.0.2.34')],
    ['192.0.2.35', () => fromApp('casa-convite', wrong, '192.0.2.35')],
    ['192.0.2.36', () => post('convite', { chave: wrong }, at('192.0.2.36'))],
  ] as const) {
    const tried = (await times(25, ask)).map(({ status }) => status)
    expect(howMany(tried, 404)).toBe(10)
    expect(howMany(tried, 429)).toBe(15)
    expect((await fromApp('casa-entrar', chave, ip)).status).toBe(429)
    expect((await post('aceitar', { chave }, at(ip))).status).toBe(429)
  }

  for (let i = 0; i < 10; i++) await byDevice('errada', '192.0.2.37')
  expect((await fromApp('casa-entrar', chave, '192.0.2.37')).status).toBe(429)
})

test('a device’s entries by the password count with those by the link, asked for at once too', async () => {
  const { post, link } = await site(useFixture().vars)
  const chave = (await link()).url.split('#')[1]
  const ip = '192.0.2.38'
  for (let i = 0; i < 14; i++)
    expect((await fromApp('casa-entrar', chave, ip)).status).toBe(200)
  const entered = await times(9, () => byDevice(PASSWORD, ip))
  expect(howMany(entered, 200)).toBe(6)
  expect(howMany(entered, 429)).toBe(3)
  expect(await byDevice(PASSWORD, ip)).toBe(429)
  expect((await fromApp('casa-entrar', chave, ip)).status).toBe(429)
  const headers = { 'x-forwarded-for': ip }
  expect((await post('aceitar', { chave }, { headers })).status).toBe(429)
})

test('a link cancelled while someone enters by it lets no one in, a device or a browser', async () => {
  const here = await site(useFixture().vars)
  const { engine, post, link } = here
  const chave = (await link()).url.split('#')[1]
  const headers = cookieOf(
    await post('aceitar', { chave: await secondCasa(here) }),
  )
  const { run } = engine
  /** Cancels it right after it proved good, before what comes next. */
  const cancelNext = () => {
    const held = vi
      .spyOn(engine, 'run')
      .mockImplementation(async (...asked: Parameters<typeof run>) => {
        const done = await run(...asked)
        if (JSON.stringify(done.output ?? null).includes('"session"')) {
          held.mockRestore()
          const casa = cancelHouseholdLink({ household: tvCasa })
          await engine.run(casa, { owner: 'bruno' })
        }
        return done
      })
  }
  cancelNext()
  const device = await fromApp('casa-entrar', chave, '192.0.2.39')
  expect(device.status).toBe(404)
  expect(await device.json()).toEqual({ error: 'not_found' })
  const devices = await engine.run(householdTvs(tvCasa), { owner: 'bruno' })
  expect(devices.output).toEqual([])

  const next = (await link()).url.split('#')[1]
  cancelNext()
  const browser = await post('aceitar', { chave: next }, { headers })
  expect(browser.status).toBe(404)
  expect(browser.headers.get('set-cookie')).toBeNull()
  // The Casa this browser was in stays.
  expect(await seesProfiles(headers)).toBe(true)
})
