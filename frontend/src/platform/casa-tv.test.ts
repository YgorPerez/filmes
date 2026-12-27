// What a browser that entered by the Casa's password does with a TV (#4068, ADR 0014), through the app: its
// environment, its engine and its real entry. What is proved here is mostly where it stops.
import { expect, test, vi } from 'vite-plus/test'

vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import { createHousehold, setHouseholdLogin } from '@filmes/engine'
import { PAGE_PROFILE } from '@filmes/finder/web-profile'
import {
  type Fixture,
  useFixture,
} from '../../../packages/engine/test/fixture.ts'
import { casaSite, PASSWORD } from '../../test/casa-site'
import { CASA, HOUR, PIN } from '../../test/profile-site'
import { type Browser, withTvs } from '../../test/tv-site'

type Casa = Awaited<ReturnType<typeof casaSite>>['casa']
const here = async (fixture: Fixture) => {
  const it = await withTvs(await casaSite(fixture))
  vi.stubEnv('FILMES_CAST_RECEIVER', 'ABCD1234')
  const drawnFor = async (browser: Pick<Casa, 'inUse'>) => ({
    [PAGE_PROFILE]: await browser.inUse(),
    'x-finder-device': '',
  })
  /** A TV's page that `browser` confirmed. */
  const connected = async (browser: Browser) => {
    const tv = it.browser()
    const { code, pollToken } = await it.code(tv)
    const done = await it.approve(code, browser, null)
    return { tv, done, status: (await it.collect(tv, pollToken)).status }
  }
  /** What the live channel asks before it lets `browser` near a TV. */
  const controls = async (browser: Casa, person: string, household = CASA) =>
    it.ask(browser, 'controle', await drawnFor(browser), { household, person })
  const remembered = async (tv: Browser) =>
    (
      (await (await it.ask(tv, 'controles')).json()) as {
        remotes: { id: string; name: string; person: string }[]
      }
    ).remotes
  /** The Casa of Vera alone, with a password of its own. */
  const veras = async () => {
    const as = { owner: 'vera', account: it.accounts['vera']! }
    const { household } = await it.fixture.ok(
      createHousehold({ name: 'Sítio' }),
      {},
      as,
    )
    await it.fixture.ok(
      setHouseholdLogin(household, 'sitio-vera', 'senha do sitio'),
      {},
      as,
    )
    return household
  }
  return { ...it, drawnFor, connected, controls, remembered, veras }
}

test('it connects a TV to its Casa, and the TV leaves when the password changes', async () => {
  const it = await here(useFixture())
  await it.casa.page('teo')
  const { tv, done, status } = await it.connected(it.casa)
  expect(done).toMatchObject({ to: `/casas/${CASA}?feito=tv` })
  expect(status).toBe(200)
  expect(await (await it.ask(tv, 'perfis')).json()).toMatchObject({
    household: CASA,
    target: true,
  })
  const kept = it.browser()
  const { code, pollToken } = await it.code(kept)
  await it.approve(code)
  await it.collect(kept, pollToken)

  await it.password('outra senha da Casa')
  expect((await it.ask(tv, 'perfis')).status).toBe(401)
  // One that a login of the Casa confirmed stays.
  expect((await it.ask(kept, 'perfis')).status).toBe(200)
  // And that browser confirms no other.
  expect((await it.connected(it.casa)).status).toBe(202)
})

test('the TV app is confirmed there too, and no browser sees its token', async () => {
  const it = await here(useFixture())
  await it.casa.page('teo')
  const app = it.browser()
  const device = { 'x-finder-device': 'android-tv' }
  const { code, pollToken } = (await (
    await it.ask(app, 'codigo', device)
  ).json()) as { code: string; pollToken: string }
  const done = await it.approve(code, it.casa, null)
  const { deviceToken } = (await (
    await it.ask(app, 'token', {
      ...device,
      authorization: `Bearer ${pollToken}`,
    })
  ).json()) as { deviceToken: string }
  expect(deviceToken).toMatch(/^casa-do-bruno\./)
  expect(JSON.stringify(done)).not.toContain(deviceToken.split('.')[1])
  const bearer = { ...device, authorization: `Bearer ${deviceToken}` }
  expect((await it.ask(app, 'perfis', bearer, {}, 'GET')).status).toBe(200)
  await it.password(PASSWORD)
  expect((await it.ask(app, 'perfis', bearer, {}, 'GET')).status).toBe(401)
})

test('it confirms, controls and casts nothing of another Casa, though who watches is in it', async () => {
  const it = await here(useFixture())
  const other = await it.veras()
  await it.casa.page('vera')
  const tv = it.browser()
  const { code, pollToken } = await it.code(tv)
  expect(await it.approve(code, it.casa, other)).toMatchObject({
    to: '/tv?erro=casa',
  })
  expect((await it.collect(tv, pollToken)).status).toBe(202)
  expect((await it.controls(it.casa, 'vera')).status).toBe(200)
  expect((await it.controls(it.casa, 'vera', other)).status).toBe(403)
  const cast = async (household: string) =>
    (
      await it.ask(it.casa, 'transmissao', await it.drawnFor(it.casa), {
        household,
        film: 'tt9000403',
      })
    ).status
  expect(await cast(CASA)).toBe(200)
  expect(await cast(other)).toBe(403)
  // Nor plays: the title's page is of the Casa this browser is in.
  const plays = async (action: string, household: string) =>
    (
      await it.ask(it.casa, action, await it.drawnFor(it.casa), {
        household,
        film: 'tt9000403',
        ...(action === 'posicao'
          ? { person: 'vera' }
          : { attendees: ['vera'], chooser: 'vera' }),
      })
    ).status
  expect(await plays('posicao', CASA)).toBe(200)
  expect(await plays('posicao', other)).toBe(400)
  expect(await plays('resolver', other)).toBe(400)
  const { appFilmPage } = await import('./film-page')
  const page = await it.casa.asks(async (request) =>
    appFilmPage('tt9000403', await it.owners.currentActor(request)),
  )
  expect(page).toMatchObject({
    viewer: { playbackPosition: { household: CASA } },
  })
  // `/tv` names that Casa alone.
  const { appTvHouseholds } = await import('./households')
  const offered = await it.casa.asks(appTvHouseholds)
  expect(offered?.map(({ household }) => household)).toEqual([CASA])
})

test('the TV remembers it while it is in the Casa', async () => {
  const it = await here(useFixture())
  await it.casa.page('teo')
  const { tv } = await it.connected(it.casa)
  const [remote, ...others] = await it.remembered(tv)
  expect(others).toEqual([])
  expect(remote).toMatchObject({ name: 'Navegador de Teo', person: 'teo' })
  // The same it says of itself to the live channel, and not its cookie.
  const said = await it.controls(it.casa, 'teo')
  expect(await said.json()).toEqual({ id: remote!.id })
  expect(remote!.id).toMatch(/^browser-[\w-]{16}$/)
  expect(it.casa.jar.get('finder_casa')).not.toContain(remote!.id.slice(8))
  // Whoever comes to watch there controls it as themselves.
  await it.casa.page('iara')
  expect((await it.controls(it.casa, 'iara')).status).toBe(200)
  expect((await it.controls(it.casa, 'teo')).status).toBe(400)

  // The TV, connected by who left, stays; the browser is forgotten.
  await it.casa.post('sair', {})
  expect((await it.controls(it.casa, 'iara')).status).toBe(403)
  expect(await it.remembered(tv)).toEqual([])
  expect((await it.connected(it.casa)).status).toBe(202)
})

test('a new password, and a day, end the control of a TV that stays', async () => {
  const it = await here(useFixture())
  const { rememberRemote } = await import('@filmes/engine')
  const kept = it.browser()
  const { code, pollToken } = await it.code(kept)
  await it.approve(code)
  await it.collect(kept, pollToken)
  const remembers = async (browser: Casa) => {
    const id = it.owners
      .authFromEnvironment()
      .browserRemote(browser.request('/'))!
    await it.fixture.ok(rememberRemote(kept.jar.get('local-tv')!, id, 'teo'))
    return async () =>
      (await it.remembered(kept)).some((remote) => remote.id === id)
  }
  await it.casa.page('teo')
  const first = await remembers(it.casa)
  expect(await first()).toBe(true)
  await it.password(PASSWORD)
  expect(await first()).toBe(false)
  expect((await it.controls(it.casa, 'teo')).status).toBe(403)

  const again = await it.enters(it.browser())
  await again.page('teo')
  const second = await remembers(again)
  expect(await second()).toBe(true)
  it.pass(24 * HOUR + 1)
  expect(await second()).toBe(false)
})

test('it disconnects no device, and reaches no key, password or approval of the Casa', async () => {
  const it = await here(useFixture())
  await it.casa.page('bruno')
  const { tv } = await it.connected(it.casa)
  const [{ id }] = await it.devices()
  const { serveTvAction } = await import('./households')
  const http = it.casa.request('/')
  const acts = (data: { device?: string; unused?: string }) =>
    it.scope.withRequestScope(() =>
      serveTvAction({
        http,
        headers: http.headers,
        data: { household: CASA, ...data },
      } as Parameters<typeof serveTvAction>[0]),
    )
  const refused = 'borrowed_profile'
  await expect(acts({ device: id })).rejects.toThrow(refused)
  await expect(acts({ unused: id })).rejects.toThrow(refused)
  const own = await it.drawnFor(it.casa)
  await expect(it.ask(it.casa, 'aprovar', own)).rejects.toThrow(refused)
  expect((await it.ask(it.casa, 'administrar', own)).status).not.toBe(200)
  await expect(
    it.casa.post(
      'salvar',
      {
        casa: CASA,
        identificador: 'sala-bruno',
        senha: 'uma senha qualquer',
      },
      'bruno',
    ),
  ).rejects.toThrow(refused)
  expect((await it.ask(tv, 'perfis')).status).toBe(200)
  await it.enters(it.browser())
})

test('with nobody watching there, it confirms nothing', async () => {
  const it = await here(useFixture())
  await it.pin('bruno', PIN)
  // In the Casa, and past nobody's PIN.
  expect((await it.connected(it.casa)).status).toBe(202)
  await it.casa.page('bruno')
  expect((await it.connected(it.casa)).status).toBe(202)
  // The PIN of a profile is still asked on the TV it connects.
  await it.casa.page('teo')
  const { tv } = await it.connected(it.casa)
  const { profiles } = (await (await it.ask(tv, 'perfis')).json()) as {
    profiles: { person: string; locked?: boolean }[]
  }
  expect(profiles.find(({ person }) => person === 'bruno')?.locked).toBe(true)
  const tries = async (pin: string) =>
    (await it.ask(tv, 'desbloquear', undefined, { person: 'bruno', pin }))
      .status
  expect(await tries('0000')).toBe(403)
  const statuses = []
  for (let i = 0; i < 12; i++) statuses.push(await tries('0000'))
  expect(statuses.at(-1)).toBe(429)
})

test('wrong codes make that network wait, and nobody signed in with it', async () => {
  const it = await here(useFixture())
  await it.casa.page('vera')
  for (let i = 0; i < 12; i++) await it.approve('ZZZZZZZZ', it.casa, null)
  const { code } = await it.code(it.browser())
  expect(await it.approve(code, it.casa, null)).toMatchObject({
    to: '/tv?erro=limite',
  })
  expect(await it.approve(code)).toMatchObject({
    to: `/casas/${CASA}?ajustes=tecnicos&feito=tv`,
  })
})

test('who signed in confirms by their own Conta, whoever’s profile is open', async () => {
  const it = await here(useFixture())
  await it.vera.open('teo')
  expect(await it.vera.inUse()).toBe('teo')
  const { done, status, tv } = await it.connected(it.vera)
  // No Casa in it: theirs may be more than one.
  expect(done).toMatchObject({ to: '/tv?erro=casa' })
  expect(status).toBe(202)
  const { code, pollToken } = await it.code(tv)
  expect(await it.approve(code)).toMatchObject({
    to: `/casas/${CASA}?ajustes=tecnicos&feito=tv`,
  })
  expect((await it.collect(tv, pollToken)).status).toBe(200)
  // It stays when the Casa has another password.
  await it.password('outra senha da Casa')
  expect((await it.ask(tv, 'perfis')).status).toBe(200)
})

const TO_TV = '/tv?codigo=ABCDEFGH'
test('from the code to the Casa’s password and back to the code', async () => {
  const it = await here(useFixture())
  const { takeBack } = await import('./shared-browsers')
  const browser = it.browser()
  const enter = async (senha: string, voltar: string) =>
    browser
      .keep(
        await it.scope.withRequestScope(() =>
          it.casas.serveHouseholdLogin(
            browser.request('/api/casa/entrar', {
              identificador: 'sala-bruno',
              senha,
              voltar,
            }),
            'entrar',
          ),
        ),
      )
      .headers.get('location')
  expect(await enter('errada', TO_TV)).toBe(
    '/perfis?erro=entrada&voltar=' + encodeURIComponent(TO_TV),
  )
  expect(await enter(PASSWORD, TO_TV)).toBe('/perfis')
  const goes = () => takeBack(browser.request('/'))
  // Not before somebody watches there.
  expect(goes()).toBeNull()
  const page = (person: string) =>
    browser.asks((request) =>
      it.casas.goToProfiles(request, { person, session: '', mode: 'saved' }),
    )
  await page('teo')
  expect(goes()).toBe(TO_TV)
  // Once.
  expect(goes()).toBeNull()

  // Only to a TV's page, and for ten minutes.
  for (const away of [
    'https://other.example/tv',
    '//other.example/tv',
    '/tv/../conta',
    '/conta',
  ]) {
    expect(await enter(PASSWORD, away)).toBe('/perfis')
    await page('teo')
    expect(goes()).toBeNull()
  }
  await enter(PASSWORD, TO_TV)
  it.pass(10 * 60_000 + 1)
  await page('teo')
  expect(goes()).toBeNull()
})

test('a browser already in the Casa goes by who is watching, and not by a login', async () => {
  const it = await here(useFixture())
  const login = '/entrar?voltar=' + encodeURIComponent(TO_TV)
  expect(await it.casa.login(login)).toBe('/perfis')
  const { takeBack } = await import('./shared-browsers')
  await it.casa.page('teo')
  expect(takeBack(it.casa.request('/'))).toBe(TO_TV)
  // `/tv` there is where it confirms, and never the page of a TV.
  expect(it.page(it.casa, '/tv')).toBeNull()
  await it.casa.post('sair', {})
  expect(it.page(it.casa, '/tv')).not.toBeNull()
})

test('its Chromecast plays while it is in the Casa, as who had it open', async () => {
  const it = await here(useFixture())
  await it.pin('bruno', PIN)
  const RECEIVER = { 'x-finder-device': 'chromecast' }
  const title = { household: CASA, film: 'tt9000403' }
  const casts = async (browser: Casa, person: string) => {
    const given = await it.ask(
      browser,
      'transmissao',
      await it.drawnFor(browser),
      title,
    )
    expect(given.status).toBe(200)
    const { code } = (await given.json()) as { code: string }
    const tv = it.browser()
    const traded = await it.ask(tv, 'receber', RECEIVER, { code })
    expect(traded.status).toBe(200)
    expect(await traded.text()).not.toContain(tv.jar.get('local-cast')!)
    const reads = async (who = person) =>
      (
        await it.ask(tv, 'posicao', RECEIVER, {
          ...title,
          attendees: [who],
          chooser: who,
        })
      ).status
    expect(await reads()).toBe(200)
    return reads
  }
  await it.casa.page('teo')
  const left = await casts(it.casa, 'teo')
  expect(await left('iara')).toBe(403)
  // Someone else comes to watch there: what plays is still Teo's.
  await it.casa.page('iara')
  expect(await left()).toBe(200)
  await it.casa.post('sair', {})
  expect(await left()).toBe(401)

  const second = await it.enters(it.browser())
  await second.page('teo')
  await second.post('trocar', { pessoa: 'bruno', pin: PIN })
  await second.page('bruno')
  const proven = await casts(second, 'bruno')
  await second.page('teo')
  const open = await casts(second, 'teo')
  expect(await open()).toBe(200)
  // That browser forgot the PIN.
  expect(await proven()).toBe(401)
  await it.password(PASSWORD)
  expect(await open()).toBe(401)
})
