// The code and the grant of a Chromecast (#4029, ADR 0014), through the app: its environment, its engine and its real
// login. What is proved here is mostly what the grant does not do.
import { expect, onTestFinished, test, vi } from 'vite-plus/test'

// The sqlite store: the git store refuses to delete a Conta (research #590).
vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import {
  acceptPlaybackTerms,
  castProfile,
  householdTvs,
  PLAYBACK_TERMS,
  provenTvKinds,
  setHouseholdPlayback,
} from '@filmes/engine'
import { PAGE_PROFILE } from '@filmes/finder/web-profile'
import {
  type Fixture,
  useFixture,
} from '../../../packages/engine/test/fixture.ts'
import {
  AS_BRUNO,
  CASA,
  HOUR,
  ORIGIN,
  PIN,
  site,
} from '../../test/profile-site'

const RECEIVER = { 'x-finder-device': 'chromecast' }
const COOKIE = 'local-cast'
const FILM = 'tt9000403'
const TITLE = { household: CASA, film: FILM }
type Site = Awaited<ReturnType<typeof site>>
type Browser = ReturnType<Site['browser']>

async function casting(fixture: Fixture, id = 'ABCD1234') {
  const it = await site(fixture)
  vi.stubEnv('FILMES_CAST_RECEIVER', id)
  const { serveTv } = await import('./households')
  /** `browser` asks `/api/tv/<action>` with these headers, its cookies among them. */
  const ask = async (
    browser: Browser,
    action: string,
    body: object = {},
    headers: Record<string, string> = {},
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
  /** What the site gets for the title it is playing. */
  const code = async (from: Browser = it.vera, more: object = {}) => {
    const drawnFor = { [PAGE_PROFILE]: await from.inUse() }
    const asked = { ...TITLE, ...more }
    const answer = await ask(from, 'transmissao', asked, drawnFor)
    expect(answer.status).toBe(200)
    return ((await answer.json()) as { code: string }).code
  }
  const receives = (tv: Browser, action: string, body: object = {}) =>
    ask(tv, action, body, RECEIVER)
  /** A Chromecast with the grant of a code. */
  const connected = async (from?: Browser) => {
    const tv = it.browser()
    const given = await code(from)
    expect((await receives(tv, 'receber', { code: given })).status).toBe(200)
    return { tv, code: given }
  }
  const place = (person: string, more: object = {}) => ({
    ...TITLE,
    attendees: [person],
    chooser: person,
    ...more,
  })
  const reads = async (tv: Browser, person = 'vera') =>
    (await receives(tv, 'posicao', place(person))).status
  return { ...it, ask, code, receives, connected, place, reads }
}

test('a code becomes, once, a grant in a cookie that no script sees', async () => {
  const { browser, code, receives, reads } = await casting(useFixture())
  const tv = browser()
  const given = await code()
  const traded = await receives(tv, 'receber', { code: given })
  expect(traded.status).toBe(200)
  const [cookie, ...others] = traded.headers.getSetCookie()
  expect(others).toEqual([])
  expect(cookie).toMatch(
    /^local-cast=[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=21600$/,
  )
  const said = await traded.text()
  const casa = JSON.parse(said) as { profiles: object[] }
  expect(said).not.toContain(tv.jar.get(COOKIE)!)
  // A receiver of before asks with no film, and reads the place by itself.
  expect(casa).not.toHaveProperty('place')
  expect(casa).toMatchObject({
    household: CASA,
    name: 'Casa do Bruno',
    profiles: [{ person: 'vera', name: 'Vera' }],
  })
  // Whoever is watching, and nobody else of the Casa.
  expect(casa.profiles).toHaveLength(1)
  expect(Object.keys(casa.profiles[0]!).toSorted()).toEqual([
    'name',
    'person',
    'playbackProfile',
  ])
  expect(await reads(tv)).toBe(200)

  const other = browser()
  expect((await receives(other, 'receber', { code: given })).status).toBe(401)
  expect(other.jar.size).toBe(0)
})

test('a film grant can include the same read-only place as the receiver', async () => {
  const it = await casting(useFixture())
  const { browser, code, receives, place } = it
  const tv = browser()
  const pending = await receives(tv, 'receber', {
    code: await code(),
    film: FILM,
  })
  expect(await pending.json()).not.toHaveProperty('place')
  await it.fixture.ok(
    acceptPlaybackTerms({
      household: CASA,
      person: 'vera',
      version: PLAYBACK_TERMS.version,
      token: null,
    }),
    {},
    { owner: 'vera', account: it.accounts['vera']! },
  )
  const traded = await receives(tv, 'receber', {
    code: await code(),
    film: FILM,
    position: 120_000,
    revisions: [0],
    person: 'bruno',
  })
  const read: unknown = await (
    await receives(tv, 'posicao', place('vera'))
  ).json()
  expect(read).toMatchObject({
    position: 0,
    revisions: [0],
  })
  expect(await traded.json()).toMatchObject({
    place: { status: 200, body: read },
  })
  const wrong = await receives(browser(), 'receber', {
    code: await code(),
    film: 'tt9000101',
  })
  expect(await wrong.json()).not.toHaveProperty('place')
})

test('it keeps the place of whoever sent it', async () => {
  const { connected, receives, place, vera, ask } = await casting(useFixture())
  const { tv } = await connected()
  const read = (await (
    await receives(tv, 'posicao', place('vera'))
  ).json()) as {
    revisions: number[]
  }
  const saved = await receives(
    tv,
    'posicao',
    place('vera', { position: 120_000, revisions: read.revisions }),
  )
  expect(saved.status).toBe(200)
  const own = await ask(vera, 'posicao', { ...TITLE, person: 'vera' })
  expect(await own.json()).toMatchObject({ position: 120_000 })
})

test('a code not traded in two minutes is worth nothing', async () => {
  const { browser, code, receives, pass } = await casting(useFixture())
  const given = await code()
  pass(2 * 60_000 + 1)
  expect((await receives(browser(), 'receber', { code: given })).status).toBe(
    401,
  )
})

test('the grant only plays: nothing else of the site takes it', async () => {
  const it = await casting(useFixture())
  const { tv } = await it.connected()
  for (const action of [
    'perfis',
    'controles',
    'controle',
    'desbloquear',
    'administrar',
    'aprovar',
    'codigo',
    'token',
    'transmitir',
    'transmissao',
    'baixar',
    'remover',
    'aparencia',
    'termos-reproducao',
    'continuar',
    'debrid',
    'nome',
  ])
    expect([action, (await it.receives(tv, action, TITLE)).status]).toEqual([
      action,
      403,
    ])
  // Nor what plays, when it is not the receiver that asks.
  const senders: Record<string, string>[] = [
    { 'x-finder-device': '' },
    { 'x-finder-device': 'web-tv' },
    { ...RECEIVER, origin: 'https://other.example' },
    { ...RECEIVER, origin: '' },
  ]
  for (const headers of senders) {
    const answer = await it.ask(tv, 'posicao', it.place('vera'), headers)
    expect([401, 403]).toContain(answer.status)
  }
  expect((await it.ask(tv, 'posicao', {}, RECEIVER, 'GET')).status).toBe(403)
  // It is no login, and no device of the Casa.
  expect(await tv.inUse()).toBe('none')
  expect((await it.fixture.ok(householdTvs(CASA), {}, AS_BRUNO)).length).toBe(0)
})

test('only the receiver grant given a private video can read its bytes', async () => {
  const it = await casting(useFixture())
  await it.fixture.ok(
    acceptPlaybackTerms({
      household: CASA,
      person: 'vera',
      version: PLAYBACK_TERMS.version,
      token: null,
    }),
    {},
    { owner: 'vera', account: it.accounts['vera']! },
  )
  const { tv } = await it.connected()
  const { serveCastReceiver } = await import('./cast')
  const { issueVideo, personViewer } = await import('../../server/video-proxy')
  const { serveVideo } = await import('./video-proxy')
  const path = issueVideo({
    viewer: personViewer('vera'),
    serverOnly: true,
    url: 'https://93.184.215.14/film',
    source: 'direct',
  })
  const headers = tv.request('/').headers
  const req = new Request(ORIGIN + '/api/tv/resolver', {
    method: 'POST',
    headers,
    body: JSON.stringify(it.place('vera')),
  })
  const answer = await it.scope.withRequestScope(() =>
    serveCastReceiver(req, 'resolver', {
      casas: (household, person) =>
        it.fixture.ok(castProfile(household), {}, { owner: person }),
      play: async () => Response.json({ url: ORIGIN + path }),
    }),
  )
  expect(answer.status).toBe(200)
  vi.stubGlobal(
    'fetch',
    async () =>
      new Response('\0\0\0\x10ftypisomfilm', {
        headers: { 'content-type': 'video/mp4' },
      }),
  )
  const read = (device: Browser) =>
    it.scope.withRequestScope(() =>
      serveVideo(device.request(path), path.split('/').at(-1)!),
    )
  expect(await (await read(tv)).text()).toBe('\0\0\0\x10ftypisomfilm')
  expect((await read(it.browser())).status).toBe(401)
  await it.receives(tv, 'sair')
  expect((await read(tv)).status).toBe(401)
})

test('it plays that title, for whoever sent it, in that Casa', async () => {
  const it = await casting(useFixture())
  const { tv } = await it.connected()
  for (const body of [
    it.place('bruno'),
    { ...it.place('vera'), attendees: ['vera', 'bruno'] },
    { ...it.place('vera'), chooser: 'bruno' },
    { ...it.place('vera'), person: 'bruno' },
    { ...it.place('vera'), film: 'tt9000401' },
    { ...it.place('vera'), household: 'casa-da-vera' },
    TITLE,
    {},
  ])
    for (const action of ['posicao', 'resolver', 'legendas', 'conversao'])
      expect((await it.receives(tv, action, body)).status).toBe(403)
  const watched = { ...it.place('vera'), viewers: [{ person: 'bruno' }] }
  expect((await it.receives(tv, 'assistida', watched)).status).toBe(403)
})

test('who may ask for a code: someone signed in, on this site, for a Casa of theirs', async () => {
  const it = await casting(useFixture())
  const status = async (...asked: Parameters<typeof it.ask>) =>
    (await it.ask(...asked)).status
  expect(await status(it.browser(), 'transmissao', TITLE)).toBe(403)
  expect(
    await status(it.vera, 'transmissao', TITLE, {
      origin: 'https://other.example',
    }),
  ).toBe(403)
  expect(
    await status(it.vera, 'transmissao', TITLE, {
      authorization: 'Bearer casa.segredo',
    }),
  ).toBe(403)
  for (const body of [{}, { household: CASA }, { ...TITLE, film: 'x' }])
    expect(await status(it.vera, 'transmissao', body)).toBe(400)
  await it.leave('vera')
  expect(await status(it.vera, 'transmissao', TITLE)).not.toBe(200)
})

test('with no receiver configured there is no code', async () => {
  const { ask, vera } = await casting(useFixture(), '')
  expect((await ask(vera, 'transmissao', TITLE)).status).toBe(404)
})

test('it ends with the login that made it', async () => {
  const it = await casting(useFixture())
  const { tv } = await it.connected()
  const waiting = await it.code()
  expect(await it.reads(tv)).toBe(200)
  await it.vera.send(it.vera.request('/auth/logout', {}))
  expect(await it.reads(tv)).toBe(401)
  expect(
    (await it.receives(it.browser(), 'receber', { code: waiting })).status,
  ).toBe(401)
})

test('it ends when its person leaves the Casa, and does not come back with them', async () => {
  const it = await casting(useFixture())
  const { tv } = await it.connected()
  await it.leave('vera')
  await it.join('vera')
  expect(await it.reads(tv)).toBe(401)
})

test('it ends after six hours', async () => {
  const it = await casting(useFixture())
  const { tv } = await it.connected()
  it.pass(6 * HOUR - 1000)
  expect(await it.reads(tv)).toBe(200)
  it.pass(1001)
  expect(await it.reads(tv)).toBe(401)
})

test('a profile opened with its PIN plays with no word of the PIN, and only while that proof lasts', async () => {
  const it = await casting(useFixture())
  await it.pin('bruno', PIN)
  expect((await it.vera.open('bruno', { pin: PIN })).status).toBe(200)
  it.pass(4 * HOUR)
  const { tv } = await it.connected()
  expect(await it.reads(tv, 'bruno')).toBe(200)
  // Vera goes on in another profile, and what plays stays.
  await it.vera.open('vera')
  expect(await it.reads(tv, 'bruno')).toBe(200)
  it.pass(2 * HOUR + 1)
  expect(await it.reads(tv, 'bruno')).toBe(401)
})

test('another PIN ends what the one before opened', async () => {
  const it = await casting(useFixture())
  await it.pin('bruno', PIN)
  await it.vera.open('bruno', { pin: PIN })
  const { tv } = await it.connected()
  await it.pin('bruno', '1357')
  expect(await it.reads(tv, 'bruno')).toBe(401)
})

test('a private subtitle follows one live Cast grant without a login cookie', async () => {
  const it = await casting(useFixture())
  await it.fixture.ok(
    acceptPlaybackTerms({
      household: CASA,
      person: 'vera',
      version: PLAYBACK_TERMS.version,
      token: null,
    }),
    {},
    { owner: 'vera', account: it.accounts['vera']! },
  )
  const { tv } = await it.connected()
  const other = await it.connected()
  const { inlineToken, streamOffers } =
    await import('../../server/subtitles/inline')
  const { Route } = await import('../routes/api/legendas/i-{$id}[.]vtt')
  const host = 'https://8.8.8.8/'
  const { inline } = streamOffers(
    [{ lang: 'pob', url: host + 'cue' }],
    'Torrentio',
    host + 'secret',
  )
  vi.stubGlobal('fetch', (url: string) =>
    url === host + 'cue'
      ? new Response('00:00:02,000 --> 00:00:04,000\nAté amanhã!')
      : Response.json({ subtitles: [] }),
  )
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const answer = await it.receives(
    tv,
    'legendas',
    it.place('vera', {
      inline: inlineToken(CASA, inline),
      language: 'pt-BR',
      subtitleFallbacks: [],
      autosync: false,
    }),
  )
  expect(answer.status).toBe(200)
  const { subtitles } = (await answer.json()) as {
    subtitles: { url: string }[]
  }
  const url = subtitles.find((track) =>
    track.url.startsWith('/api/legendas/i-'),
  )?.url
  expect(url).toBeTruthy()
  const handlers = Route.options.server?.handlers as {
    GET: (ctx: {
      request: Request
      params: { id: string }
    }) => Promise<Response>
  }
  const get = (cookie: string) =>
    it.scope.withRequestScope(() =>
      handlers.GET({
        request: new Request(ORIGIN + url, { headers: { cookie } }),
        params: { id: /i-(.+)\.vtt$/.exec(url!)![1]! },
      }),
    )
  const cookie = COOKIE + '=' + tv.jar.get(COOKIE)!
  expect((await get(COOKIE + '=' + other.tv.jar.get(COOKIE)!)).status).toBe(404)
  expect(await (await get(cookie)).text()).toContain(
    '00:00:02.000 --> 00:00:04.000\nAté amanhã!',
  )
  await it.receives(tv, 'sair')
  expect((await get(cookie)).status).toBe(404)
})

test('it ends with the Cast session, by the word of either side', async () => {
  const it = await casting(useFixture())
  const left = await it.connected()
  const gone = await it.receives(left.tv, 'sair')
  expect(gone.headers.getSetCookie()[0]).toMatch(/^local-cast=; .*Max-Age=0/)
  expect(await it.reads(left.tv)).toBe(401)

  const { tv, code } = await it.connected()
  // A code is not enough for someone else to end it.
  await it.ask(it.browser(), 'transmissao', { end: code })
  it.pass(31_000)
  expect(await it.reads(tv)).toBe(200)
  await it.ask(it.vera, 'transmissao', { end: code })
  // The last place is still on its way.
  expect(await it.reads(tv)).toBe(200)
  it.pass(31_000)
  expect(await it.reads(tv)).toBe(401)
})

test('a title watched whole proves the Chromecast, and no other kind of TV', async () => {
  const it = await casting(useFixture())
  const { tv } = await it.connected()
  const proves = async (finished: string) =>
    (await it.receives(tv, 'desfecho', { finished })).status
  expect(await proves('samsung-lg')).toBe(403)
  expect(await it.fixture.ok(provenTvKinds)).toEqual([])
  expect(await proves('chromecast')).toBe(204)
  expect(await it.fixture.ok(provenTvKinds)).toEqual(['chromecast'])
  // It is only for who has the grant.
  const none = await it.receives(it.browser(), 'desfecho', {
    finished: 'chromecast',
  })
  expect(none.status).toBe(401)
})

test('a Chromecast has its conversions counted, and only by the fixed words (#4758)', async () => {
  const it = await casting(useFixture())
  // The same counts the route has just loaded.
  const { closeServerStages, serverStages } =
    await import('../../server/playback-stages')
  onTestFinished(closeServerStages)
  const { tv } = await it.connected()
  const conversion = {
    mode: 'cast',
    ended: 'answered',
    ms: 9000,
    wait: 20,
    waiting: true,
  }
  const says = async (more: object) =>
    (
      await it.receives(tv, 'desfecho', {
        conversion: { ...conversion, ...more },
      })
    ).status
  expect(await says({})).toBe(204)
  expect(await says({ ended: 'Film.mkv' })).toBe(400)
  expect(serverStages().report().conversions).toEqual([
    {
      mode: 'cast',
      copy: 'waiting',
      wait: 20,
      ended: 'answered',
      upTo: 12,
      count: 1,
    },
  ])
})

test('a Chromecast tells its half of a start with the grant, and the browser that sent it the other (#4329)', async () => {
  const it = await casting(useFixture())
  const { tv } = await it.connected()
  const start = (from: string) => ({
    start: {
      id: 'c'.repeat(32),
      mode: 'cast',
      sample: 'real',
      from,
      half: { events: [{ type: 'seen', at: 1 }] },
    },
  })
  const receiver = start('receiver')
  expect((await it.receives(tv, 'desfecho', receiver)).status).toBe(204)
  const none = await it.receives(it.browser(), 'desfecho', receiver)
  expect(none.status).toBe(401)
  const sender = start('sender')
  expect((await it.ask(it.vera, 'desfecho', sender)).status).toBe(204)
})

test('the terms and the switch of the Casa count as on the site', async () => {
  const it = await casting(useFixture())
  await it.fixture.ok(
    setHouseholdPlayback({ household: CASA, enabled: false }),
    {},
    AS_BRUNO,
  )
  const tv = it.browser()
  const traded = await it.receives(tv, 'receber', { code: await it.code() })
  expect(await traded.json()).toMatchObject({ playback: false })
  expect((await it.receives(tv, 'resolver', it.place('vera'))).status).toBe(403)
})
