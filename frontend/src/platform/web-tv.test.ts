// The page of a TV's browser (#4024, ADR 0014), through the app: its environment, its engine and its real login. What
// is proved here is mostly what its cookie does not do.
import { expect, test, vi } from 'vite-plus/test'

// The sqlite store: the git store refuses to delete a Conta (research #590).
vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import {
  acceptPlaybackTerms,
  childBirthYearSet,
  householdTvs,
  PLAYBACK_TERMS,
  revokeTv,
  setHouseholdDebrid,
} from '@filmes/engine'
import {
  type Fixture,
  useFixture,
} from '../../../packages/engine/test/fixture.ts'
import { AS_BRUNO, CASA, ORIGIN, site } from '../../test/profile-site'
import { serveWebTv } from './web-tv'

const LG = 'Mozilla/5.0 (Web0S; Linux/SmartTV) Chrome/68.0.3440.106 Safari/537'
const MARK = { 'x-finder-device': 'web-tv' }
const COOKIE = 'local-tv'
const PIN = '0482'
type Site = Awaited<ReturnType<typeof site>>
type Browser = ReturnType<Site['browser']>

async function living(fixture: Fixture) {
  const it = await site(fixture)
  const [{ serveTv, serveTvAction }, { tvPage }] = await Promise.all([
    import('./households'),
    import('./tv-page'),
  ])
  /** `browser` asks `/api/tv/<action>` with these headers, its cookies among them. */
  const ask = async (
    browser: Browser,
    action: string,
    headers: Record<string, string> = MARK,
    body: object = {},
    method = 'POST',
  ) => {
    const { headers: own } = browser.request('/')
    const sent = new Headers({ cookie: own.get('cookie')! })
    for (const name of ['origin', 'x-forwarded-for'])
      sent.set(name, own.get(name)!)
    for (const [name, value] of Object.entries(headers))
      if (value) sent.set(name, value)
      else sent.delete(name)
    const reply = await it.scope.withRequestScope(() =>
      serveTv(
        new Request(`${ORIGIN}/api/tv/${action}`, {
          method,
          headers: sent,
          ...(method === 'POST' && { body: JSON.stringify(body) }),
        }),
        action,
      ),
    )
    return browser.keep(reply)
  }
  const code = async (browser: Browser, agent = LG) =>
    (await (
      await ask(browser, 'codigo', { ...MARK, 'user-agent': agent })
    ).json()) as { code: string; pollToken: string }
  /** Vera confirms the code in her browser. */
  const approve = (typed: string, browser: Browser = it.vera) =>
    it.scope.withRequestScope(() => {
      const http = browser.request('/')
      return serveTvAction({
        http,
        headers: http.headers,
        data: { code: typed, household: CASA },
      } as Parameters<typeof serveTvAction>[0])
    })
  const collect = (browser: Browser, pollToken: string, headers = MARK) =>
    ask(browser, 'token', { ...headers, authorization: `Bearer ${pollToken}` })
  const pair = async (browser: Browser, agent?: string) => {
    const { code: shown, pollToken } = await code(browser, agent)
    await approve(shown)
    return collect(browser, pollToken)
  }
  const page = (browser: Browser, path: string) =>
    it.scope.withRequestScope(() => tvPage(browser.request(path)))
  const devices = () => it.fixture.ok(householdTvs(CASA), {}, AS_BRUNO)
  return { ...it, ask, code, approve, collect, pair, page, devices }
}

test('the page pairs with a cookie its script never sees, and the TV stays in the Casa', async () => {
  const { browser, ask, code, approve, collect } = await living(useFixture())
  const tv = browser()
  const { code: shown, pollToken } = await code(tv)
  expect((await collect(tv, pollToken)).status).toBe(202)
  expect(await approve(shown)).toMatchObject({
    to: `/casas/${CASA}?ajustes=tecnicos&feito=tv`,
  })
  const paired = await collect(tv, pollToken)
  const [cookie, ...others] = paired.headers.getSetCookie()
  expect(others).toEqual([])
  expect(cookie).toMatch(
    /^local-tv=casa-do-bruno\.[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=\d+$/,
  )
  const secret = tv.jar.get(COOKIE)!.split('.')[1]!
  expect(Object.keys((await paired.json()) as object)).toEqual(['id'])
  // As after a reload: nothing but the cookie.
  const casa = await ask(tv, 'perfis')
  expect(casa.status).toBe(200)
  const said = await casa.text()
  expect(JSON.parse(said)).toMatchObject({ household: CASA, target: true })
  expect(said).not.toContain(secret)
})

test('over https the cookie is Secure and of this host alone', async () => {
  const reply = await serveWebTv(
    new Request('https://finder.example/api/tv/token', {
      method: 'POST',
      headers: { ...MARK, origin: 'https://finder.example' },
    }),
    'token',
    'https://finder.example',
    async () => Response.json({ deviceToken: 'casa.segredo', id: 'a' }),
  )
  expect(reply.headers.get('set-cookie')).toMatch(
    /^__Host-tv=casa\.segredo; Path=\/; HttpOnly; SameSite=Strict; Max-Age=\d+; Secure$/,
  )
  expect(await reply.json()).toEqual({ id: 'a' })
})

test('a grant asked by the page is never handed to who does not say it is the page', async () => {
  const { browser, code, approve, collect } = await living(useFixture())
  const tv = browser()
  const { code: shown, pollToken } = await code(tv)
  await approve(shown)
  for (const headers of [
    { 'x-finder-device': '' },
    { 'x-finder-device': 'android-tv' },
    { ...MARK, origin: 'https://other.example' },
    { ...MARK, origin: '' },
  ]) {
    const refused = await collect(tv, pollToken, headers)
    expect(refused.status).toBe(403)
    expect(await refused.text()).not.toContain('deviceToken')
    expect(refused.headers.getSetCookie()).toEqual([])
  }
  // And none of them spent it.
  expect((await collect(tv, pollToken)).status).toBe(200)
})

test('the cookie counts for nothing on a request not marked as the page', async () => {
  const { browser, ask, pair } = await living(useFixture())
  const tv = browser()
  await pair(tv)
  for (const device of ['', 'android-tv', 'android-phone', 'WEB-TV'])
    for (const [action, method] of [
      ['perfis', 'GET'],
      ['controles', 'POST'],
      ['sair', 'POST'],
      ['posicao', 'POST'],
      ['resolver', 'POST'],
      ['desbloquear', 'POST'],
      ['legendas', 'POST'],
      ['nome', 'POST'],
    ] as const) {
      const reply = await ask(
        tv,
        action,
        { 'x-finder-device': device },
        {},
        method,
      )
      expect([device, action, reply.status]).toEqual([device, action, 401])
    }
  expect((await ask(tv, 'perfis')).status).toBe(200)
})

test('a marked request of another origin, or of none, is refused', async () => {
  const { browser, ask, pair } = await living(useFixture())
  const tv = browser()
  await pair(tv)
  for (const origin of [
    'https://other.example',
    // A neighbour under the same domain is same-site: SameSite lets it through.
    'http://other.localhost:3000',
    'http://localhost:3001',
    'null',
    '',
  ])
    for (const action of ['codigo', 'perfis', 'controles', 'sair']) {
      const reply = await ask(tv, action, { ...MARK, origin })
      expect([origin, action, reply.status]).toEqual([origin, action, 403])
    }
  expect((await ask(tv, 'perfis')).status).toBe(200)
})

test('the page asks only what it needs: the rest of the TV API is closed to its cookie', async () => {
  const { browser, ask, pair } = await living(useFixture())
  const tv = browser()
  await pair(tv)
  for (const action of ['administrar', 'nome', 'prateleiras', 'aprovar'])
    expect([action, (await ask(tv, action)).status]).toEqual([action, 403])
  expect((await ask(tv, 'perfis', MARK, {}, 'GET')).status).toBe(403)
})

test('a PIN opens the profile to the page, and its script never sees the proof', async () => {
  const { browser, ask, pair, page, pin } = await living(useFixture())
  const tv = browser()
  await pair(tv)
  await pin('vera', PIN)
  const film = {
    household: CASA,
    film: 'tt9000403',
    attendees: ['vera'],
    chooser: 'vera',
  }
  const place = async () => (await ask(tv, 'posicao', MARK, film)).status
  const unlock = (value: string) =>
    ask(tv, 'desbloquear', MARK, { person: 'vera', pin: value })
  expect(await place()).toBe(403)
  const wrong = await unlock('9999')
  expect(wrong.status).toBe(403)
  expect(wrong.headers.getSetCookie()).toEqual([])

  const opened = await unlock(PIN)
  expect(await opened.text()).toBe('{"confirmed":true}')
  expect(opened.headers.getSetCookie()).toEqual([
    expect.stringMatching(
      /^local-tv-pin=[\w-]{56}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=21600$/,
    ),
  ])
  expect(await place()).toBe(200)
  // It opens nothing to a request that is not the page's.
  const site = { 'x-finder-device': '' }
  expect((await ask(tv, 'posicao', site, film)).status).toBe(401)
  // And each title still asks for it.
  const { profiles } = (await (await ask(tv, 'perfis')).json()) as {
    profiles: { person: string; locked?: boolean }[]
  }
  expect(profiles.find(({ person }) => person === 'vera')?.locked).toBe(true)

  // The player closed.
  expect((await ask(tv, 'trancar')).status).toBe(200)
  expect(tv.jar.has('local-tv-pin')).toBe(false)
  expect(await place()).toBe(403)

  // The page opened again, by anyone.
  await unlock(PIN)
  expect(await place()).toBe(200)
  tv.keep(page(tv, '/tv')!)
  expect(await place()).toBe(403)
  expect((await ask(tv, 'perfis')).status).toBe(200)
})

/** What Real-Debrid says of a download it converts, with its key on. */
function converter(key: string) {
  const asked: string[] = []
  const media = {
    modelUrl:
      'https://1.stream.real-debrid.com/t/X/{audio}/{subtitles}/{audioCodec}/{quality}.{format}',
    duration: 60,
    details: { audio: { ger1: { lang_iso: 'ger', codec: 'aac' } } },
  }
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    asked.push(new URL(url).pathname)
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer ' + key)
    return Response.json(media)
  })
  return asked
}
const DOWNLOAD = {
  household: CASA,
  film: 'tt9000403',
  attendees: ['vera'],
  download: 'ABCDEFGH12345',
}
async function converting(fixture: ReturnType<typeof useFixture>) {
  const crypt = { FILMES_DEBRID_CHAVE: 'fake-encryption-key-for-tests' }
  for (const [name, value] of Object.entries(crypt)) vi.stubEnv(name, value)
  const it = await living(fixture)
  const key = 'converted-real-debrid-fixture'
  await it.fixture.ok(
    setHouseholdDebrid({ household: CASA, service: 'real-debrid', key }),
    crypt,
    AS_BRUNO,
  )
  const tv = it.browser()
  await it.pair(tv)
  const accept = () =>
    it.fixture.ok(
      acceptPlaybackTerms({
        household: CASA,
        person: 'vera',
        version: PLAYBACK_TERMS.version,
        token: null,
      }),
      {},
      { owner: 'vera', account: it.accounts['vera']! },
    )
  return { ...it, tv, asked: converter(key), key, accept }
}

test('the page gets the converted version of a file by its own grant, and no app does (#4026)', async () => {
  const { tv, browser, ask, approve, asked, key, accept } =
    await converting(useFixture())
  await accept()
  const found = await ask(tv, 'conversao', MARK, DOWNLOAD)
  expect(found.status).toBe(200)
  const said = await found.text()
  expect(JSON.parse(said)).toMatchObject({ duration: 60 })
  expect(said).not.toContain(key)
  expect(asked).toHaveLength(1)

  for (const device of ['android-tv', 'android-phone']) {
    const app = browser()
    const asks = { 'x-finder-device': device }
    const { code, pollToken } = (await (
      await ask(app, 'codigo', asks)
    ).json()) as { code: string; pollToken: string }
    await approve(code)
    const poll = { ...asks, authorization: `Bearer ${pollToken}` }
    const { deviceToken } = (await (await ask(app, 'token', poll)).json()) as {
      deviceToken: string
    }
    const bearer = { ...asks, authorization: `Bearer ${deviceToken}` }
    expect((await ask(app, 'perfis', bearer, {}, 'GET')).status).toBe(200)
    const refused = await ask(app, 'conversao', bearer, DOWNLOAD)
    expect([device, refused.status]).toEqual([device, 403])
    // Nor by saying that it is the page, with its token as the cookie.
    app.jar.set(COOKIE, deviceToken)
    const posing = await ask(app, 'conversao', MARK, DOWNLOAD)
    expect([device, posing.status]).toEqual([device, 403])
  }
  expect(asked).toHaveLength(1)
})

test('the converted version is refused to whoever `resolver` refuses the title (#4026)', async () => {
  const { tv, ask, asked, pin, leave, fixture, accept } =
    await converting(useFixture())
  const both = async (more: object = {}) => {
    const body = { ...DOWNLOAD, ...more }
    const said = []
    for (const action of ['conversao', 'resolver']) {
      const answer = await ask(tv, action, MARK, body)
      said.push([answer.status, await answer.json()])
    }
    expect(said[0]).toEqual(said[1])
    return said[0]
  }
  // Her Conta has the terms to accept.
  expect(await both()).toEqual([403, { error: 'playback_terms' }])
  await accept()
  await fixture.ok(
    childBirthYearSet({ person: 'teo', birthYear: 2013 }),
    {},
    AS_BRUNO,
  )
  expect(await both({ film: 'tt9000401', attendees: ['teo'] })).toEqual([
    403,
    { error: 'age_rating' },
  ])
  expect(await both({ attendees: ['caio'] })).toEqual([
    400,
    { error: 'invalid_request' },
  ])
  expect((await both({ household: 'casa-da-ana' }))![0]).toBe(401)
  await pin('vera', PIN)
  expect(await both()).toEqual([403, { error: 'locked' }])
  await pin('vera', null)
  expect((await ask(tv, 'conversao', MARK, DOWNLOAD)).status).toBe(200)
  await leave('vera')
  expect((await both())![0]).toBe(400)
  expect(asked).toHaveLength(1)
})

test('the site signed in on the same browser is as if the cookie were not there', async () => {
  const { vera, ask, pair, page, owners } = await living(useFixture())
  const film = { household: CASA, film: 'tt9000403', person: 'vera' }
  const answers = async () => {
    const said: unknown[] = []
    for (const [action, method] of [
      ['posicao', 'POST'],
      ['controle', 'POST'],
      ['perfis', 'GET'],
      ['controles', 'POST'],
      ['sair', 'POST'],
    ] as const) {
      const reply = await ask(
        vera,
        action,
        { 'x-finder-device': '' },
        film,
        method,
      )
      said.push([action, reply.status, await reply.text()])
    }
    return [
      ...said,
      await vera.inUse(),
      (await vera.asks(owners.currentOwner))?.person,
      // The approval page, and not the TV's.
      page(vera, '/tv'),
    ]
  }
  const without = await answers()
  expect(without.slice(0, 5)).toEqual([
    ['posicao', 200, expect.any(String)],
    ['controle', 200, expect.any(String)],
    ['perfis', 401, expect.any(String)],
    ['controles', 401, expect.any(String)],
    ['sair', 401, expect.any(String)],
  ])
  expect(without.slice(5)).toEqual(['vera', 'vera', null])
  // The same computer once opened the page, signed out, and paired it.
  expect((await pair(vera)).status).toBe(200)
  expect(vera.jar.has(COOKIE)).toBe(true)
  expect(await answers()).toEqual(without)
  // It is only the page that still finds it.
  expect((await ask(vera, 'perfis')).status).toBe(200)
})

test('the page never acts as who is signed in: without its cookie it is out', async () => {
  const { vera, ask } = await living(useFixture())
  for (const action of ['perfis', 'controles', 'sair'])
    expect([action, (await ask(vera, action)).status]).toEqual([action, 401])
  // Nor with a token its script holds.
  const bearer = { ...MARK, authorization: `Bearer ${CASA}.${'a'.repeat(43)}` }
  expect((await ask(vera, 'perfis', bearer)).status).toBe(401)
})

test('leaving, or being disconnected, ends what the cookie opens', async () => {
  const { browser, ask, pair, devices, fixture } = await living(useFixture())
  const tv = browser()
  await pair(tv)
  const left = await ask(tv, 'sair')
  expect(left.headers.get('set-cookie')).toContain('Max-Age=0')
  expect(tv.jar.has(COOKIE)).toBe(false)
  expect(await devices()).toEqual([])
  expect((await ask(tv, 'perfis')).status).toBe(401)

  await pair(tv)
  const [{ id }] = await devices()
  await fixture.ok(revokeTv(CASA, id), {}, AS_BRUNO)
  expect(tv.jar.has(COOKIE)).toBe(true)
  for (const action of ['perfis', 'controles', 'sair'])
    expect([action, (await ask(tv, action)).status]).toEqual([action, 401])
})

test('the browser that approves is remembered by the TV, and by no TV app', async () => {
  const { browser, vera, ask, pair, owners, approve } =
    await living(useFixture())
  const tv = browser()
  await pair(tv)
  const { remotes } = (await (await ask(tv, 'controles')).json()) as {
    remotes: object[]
  }
  const id = owners.authFromEnvironment().browserRemote(vera.request('/'))
  expect(remotes).toEqual([{ id, name: 'Navegador de Vera', person: 'vera' }])

  const app = browser()
  const device = { 'x-finder-device': 'android-tv' }
  const asked = (await (await ask(app, 'codigo', device)).json()) as {
    code: string
    pollToken: string
  }
  await approve(asked.code)
  const bearer = { ...device, authorization: `Bearer ${asked.pollToken}` }
  const { deviceToken } = (await (await ask(app, 'token', bearer)).json()) as {
    deviceToken: string
  }
  const known = await ask(app, 'controles', {
    ...device,
    authorization: `Bearer ${deviceToken}`,
  })
  expect(await known.json()).toMatchObject({ remotes: [] })
})

test('Aparelhos says it is the browser of a TV, by its maker when known', async () => {
  const { browser, pair, devices } = await living(useFixture())
  for (const [agent, name] of [
    [LG, 'Navegador da TV LG'],
    [
      'Mozilla/5.0 (SMART-TV; LINUX; Tizen 5.5) Version/5.5 Chrome/69',
      'Navegador da TV Samsung',
    ],
    ['Mozilla/5.0 (Linux; Android 11; AFTKA) Silk/120', 'Navegador da Fire TV'],
    ['Mozilla/5.0 (X11; Linux x86_64) Chrome/140', 'Navegador de TV'],
  ] as const) {
    await pair(browser(), agent)
    expect((await devices()).map((each) => each.name)).toContain(name)
  }
  expect((await devices()).every((each) => each.target)).toBe(true)
})

test('/tv is the page of the TV only for who is signed out and brings no code', async () => {
  const { browser, vera, page } = await living(useFixture())
  const nobody = browser()
  for (const path of [
    '/tv?codigo=ABCDEFGH',
    '/tv?codigo=torto',
    '/tv?codigo=ABCDEFGH&celular=sim',
    '/tv?erro=codigo',
    '/entrar',
    '/tv/outra',
  ])
    expect([path, page(nobody, path)]).toEqual([path, null])
  expect(page(vera, '/tv')).toBeNull()
  await vera.open('iara')
  expect(page(vera, '/tv')).toBeNull()

  const reply = page(nobody, '/tv')!
  expect(reply.status).toBe(200)
  expect(reply.headers.get('cache-control')).toBe('no-store')
  const policy = reply.headers.get('content-security-policy')!
  expect(policy).toContain("default-src 'none'")
  expect(policy).toContain("script-src 'self'")
  expect(policy).toContain(
    "connect-src 'self' ws://localhost:3000 https://*.real-debrid.com",
  )
  // The film comes from the Casa's debrid, whose addresses vary.
  expect(policy).toMatch(/media-src 'self' blob: [^;]*https:;/)
  expect(policy).toContain("frame-ancestors 'none'")
  expect(policy).not.toContain('unsafe')
  const html = await reply.text()
  expect(html.match(/<script/g)).toHaveLength(1)
  expect(html).not.toMatch(/<style| style=|<script[^>]*>[^<]/)
  expect(html).not.toContain('serviceWorker')
})

test("the Chromecast's page is there only with a receiver's id, and loads nothing but Google's framework besides its own", async () => {
  const { browser, page } = await living(useFixture())
  const chromecast = browser()
  expect(page(chromecast, '/receptor')).toBeNull()

  vi.stubEnv('FILMES_CAST_RECEIVER', '0A1B2C3D')
  const reply = page(chromecast, '/receptor')!
  expect(reply.status).toBe(200)
  expect(reply.headers.get('cache-control')).toBe('no-store')
  const policy = reply.headers.get('content-security-policy')!
  expect(policy).toContain("default-src 'none'")
  expect(policy).toContain("script-src 'self' https://www.gstatic.com;")
  expect(policy).toContain(
    "connect-src 'self' ws://localhost:8008 https://*.real-debrid.com",
  )
  expect(policy).not.toContain('unsafe')
  const html = await reply.text()
  // Google's before ours, which looks for it as it starts.
  expect(html.match(/<script[^>]*src="[^"]*/g)).toEqual([
    expect.stringContaining('https://www.gstatic.com/cast/'),
    expect.stringContaining('tv-page'),
  ])
  expect(html).toContain('data-cast')
  // Nobody signs in on it.
  expect(html).not.toContain('<a ')
  // The TV's page stays with its own.
  const tv = page(chromecast, '/tv')!
  expect(tv.headers.get('content-security-policy')).not.toContain('gstatic')
  expect(await tv.text()).not.toContain('data-cast')
})
