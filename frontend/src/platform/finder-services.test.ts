// The connected services in the app (#4231): what the phone reads and does as her own Conta, and the code the TV shows after she
// approved it on hers, over the app's own engine and the services in memory. No request reaches the network.
import { afterEach, expect, test, vi } from 'vite-plus/test'

// The sqlite store, as in production.
vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import type {
  AppServices,
  ServiceActDone,
  TvServiceCode,
  TvServices,
} from '@filmes/finder/service-connections'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  type Fixture,
  useFixture,
} from '../../../packages/engine/test/fixture.ts'
import { NARUTO, useAnime } from '../../../packages/engine/test/anime-shows.ts'
import { KitsuSite } from '../../../packages/engine/test/sources/kitsu-site.ts'

/** The app has one engine a process: each test starts the app again, on its own
 * fixture. */
async function freshApp() {
  vi.resetModules()
  const [services, finder, consent, engine, own, personal, env] =
    await Promise.all([
      import('../../test/service-app'),
      import('../../test/finder'),
      import('../../../packages/engine/test/consent.ts'),
      import('@filmes/engine'),
      import('./engine'),
      import('./finder-personal'),
      import('./server-env'),
    ])
  return {
    ...services,
    ...finder,
    ...consent,
    ...engine,
    appEngine: own.appEngine,
    personalRequest: personal.personalRequest,
    withRequestScope: env.withRequestScope,
    serverEnv: env.serverEnv,
  }
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const vera = {
  person: 'vera',
  name: 'Vera',
  email: 'vera@example.org',
  admin: false,
}

const ANILIST = {
  FILMES_ANILIST_CLIENT_ID: 'ani-app',
  FILMES_ANILIST_CLIENT_SECRET: 'ani-secret',
}

const MAL = {
  FILMES_MAL_CLIENT_ID: 'mal-app',
  FILMES_MAL_CLIENT_SECRET: 'mal-app-word',
  FILMES_MAL_ON: 'on',
}

async function phone(fixture: Fixture, env?: Record<string, string>) {
  const { appOver, withRequestScope, personalRequest, appEngine, tvOrigin } =
    await freshApp()
  const app = await appOver(fixture, env)
  await withRequestScope(app.signed)
  const tokens = new Map([['vera', vera]])
  const ask = (action: string, body?: object, token = 'vera') =>
    withRequestScope(() =>
      personalRequest(
        new Request(`${tvOrigin}/api/pessoal/${action}`, {
          headers: { authorization: `Bearer ${token}` },
          ...(body && { method: 'POST', body: JSON.stringify(body) }),
        }),
        action,
        {
          verify: async (given) => {
            const owner = tokens.get(given)
            if (!owner) throw new Error('invalid token')
            return {
              token: given,
              clientId: 'phone',
              scopes: ['finder'],
              extra: { account: 'vera', owner },
            }
          },
          engine: appEngine(),
          reads: { waiting: () => false, count: () => {} },
          writes: { waiting: () => false, count: () => {} },
          cursorKey: randomBytes(32),
        },
      ),
    )
  const read = async () => (await (await ask('servicos')).json()) as AppServices
  const act = async (service: string, body: object) => {
    const answer = await ask('servico', { service, ...body })
    return [answer.status, await answer.json()] as [
      number,
      ServiceActDone & { error?: string },
    ]
  }
  const one = async (service: string) =>
    (await read()).services.find((view) => view.service === service)
  const run = async (
    effect: Parameters<ReturnType<typeof appEngine>['run']>[0],
  ) => expect((await appEngine().run(effect)).exitCode).toBe(0)
  return { ...app, tokens, ask, read, act, one, run }
}

const entrar = {
  action: 'entrar',
  consent: true,
  username: KitsuSite.login,
  password: 'uma senha de lá',
}

test('the phone has the services the server offers, and how each one connects', async () => {
  const { ask, read, connect, one } = await phone(useFixture())
  expect((await ask('servicos')).headers.get('cache-control')).toBe(
    'private, no-store',
  )
  const { child, services } = await read()
  expect(child).toBe(false)
  expect(
    services.map(({ service, login, way }) => [service, login, way]),
  ).toEqual([
    ['simkl', 'page', 'both'],
    ['myanimelist', 'page', 'file'],
    ['kitsu', 'password', 'both'],
  ])
  // What she connects on the site is there when she comes back.
  await connect()
  expect(await one('simkl')).toMatchObject({ connected: true, login: 'page' })
  expect((await ask('servicos', undefined, 'other')).status).toBe(401)
})

test('an access that ends soon is said on the phone and on the TV, which name nothing else of it (#4198)', async () => {
  const { one, aniList, connectAniList, signed } = await phone(
    useFixture(),
    ANILIST,
  )
  const { tvServices } = await import('./finder-services')
  const onTv = async () =>
    (await tvServices(vera)).services.find(
      ({ service }) => service === 'anilist',
    )
  expect(await one('anilist')).toMatchObject({
    connected: false,
    login: 'page',
    endsSoon: false,
  })
  await signed()
  await connectAniList()
  expect(await one('anilist')).toMatchObject({
    connected: true,
    endsAt: expect.any(Number),
    endsSoon: false,
  })
  expect(await onTv()).toEqual({
    service: 'anilist',
    way: 'both',
    connected: true,
    syncing: expect.any(Boolean),
    code: false,
    endsAt: null,
  })
  // She connects over the one she has.
  aniList.answer = { access_token: aniList.token, expires_in: 20 * 86_400 }
  await connectAniList()
  const soon = await one('anilist')
  expect(soon).toMatchObject({ connected: true, endsSoon: true })
  expect(await onTv()).toMatchObject({ connected: true, endsAt: soon!.endsAt })
})

test('she connects Kitsu on the phone, and nothing answers with what she typed', async () => {
  const { act, kitsu, one } = await phone(useFixture())
  const said = vi.spyOn(console, 'warn').mockImplementation(() => {})
  expect(await act('kitsu', { ...entrar, consent: false })).toEqual([
    400,
    { error: 'consentimento' },
  ])
  expect(await act('kitsu', { ...entrar, password: '' })).toEqual([
    400,
    { error: 'dados' },
  ])
  expect(kitsu.logins).toEqual([])
  expect(await act('kitsu', entrar)).toEqual([400, { error: 'senha' }])
  kitsu.password = entrar.password
  const [status, done] = await act('kitsu', entrar)
  expect(status).toBe(200)
  expect(done.notice).toBeNull()
  expect(done.page.services).toContainEqual(
    expect.objectContaining({ service: 'kitsu', connected: true }),
  )
  expect(JSON.stringify([done, said.mock.calls])).not.toMatch(
    /uma senha|@|token/i,
  )
  expect(await act('kitsu', { action: 'desconectar' })).toMatchObject([
    200,
    { notice: null },
  ])
  expect(await one('kitsu')).toMatchObject({ connected: false, remains: false })
  // A service with a page of its own takes no password here.
  expect(await act('simkl', entrar)).toEqual([400, { error: 'falha' }])
})

test('a phone signed out while Kitsu answers keeps no connection there', async () => {
  const { act, kitsu, one, tokens } = await phone(useFixture())
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  kitsu.password = entrar.password
  const network = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    tokens.delete('vera')
    return network(url, init)
  })
  expect(await act('kitsu', entrar)).toEqual([400, { error: 'servico' }])
  tokens.set('vera', vera)
  expect(await one('kitsu')).toMatchObject({ connected: false })
  // And it is not good there either.
  expect(kitsu.logins.at(-1)?.path).toBe('revoke')
})

test('she syncs, dismisses, answers, undoes and leaves by the site’s own steps', async () => {
  const { act, connect, site, posts } = await phone(useFixture())
  site.put({
    kind: 'movies',
    simkl: 77,
    ids: {},
    title: 'Sem lugar',
    status: 'completed',
    watchedAt: '2026-09-01T21:30:00Z',
  })
  await connect()
  const [, synced] = await act('simkl', { action: 'sincronizar' })
  const simkl = synced.page.services.find((one) => one.service === 'simkl')!
  expect(simkl).toMatchObject({ connected: true, syncing: false })
  const [waiting] = simkl.waiting
  expect(waiting).toMatchObject({ key: 'simkl:77' })
  const [, gone] = await act('simkl', {
    action: 'dispensar',
    key: waiting!.key,
  })
  expect(gone.notice).toBe('dispensado')
  expect(
    gone.page.services.find((one) => one.service === 'simkl')!.waiting,
  ).toEqual([])
  // Nothing stopped: she answers a question that is not there any more.
  expect(
    await act('simkl', { action: 'responder', stop: 'x', answer: 'tirar' }),
  ).toEqual([400, { error: 'mudou' }])
  expect(
    await act('simkl', { action: 'responder', stop: 'x', answer: 'talvez' }),
  ).toEqual([400, { error: 'falha' }])
  expect((await act('simkl', { action: 'desfazer' }))[0]).toBe(200)
  for (const [service, action] of [
    ['simkl', 'outra'],
    ['outro', 'sincronizar'],
  ] as const)
    expect(await act(service, { action })).toEqual([400, { error: 'falha' }])
  await act('simkl', { action: 'desconectar' })
  expect(posts.at(-1)?.url).toBe('/oauth2/revoke')
})

test('she says on the phone which titles go to MyAnimeList, as on the site', async () => {
  const SPIRITED = 'tt0245429'
  const FILM = 199
  const anime = useAnime()
  anime.add(NARUTO, [220])
  anime.add(SPIRITED)
  await anime.update()
  const app = await phone(anime.fixture, { ...anime.vars, ...MAL })
  const { act, one, mal, connectMal, run, posts } = app
  const { importAnimeFile, personSeen } = await import('@filmes/engine')
  const say = (answer: unknown, ids: unknown) =>
    act('myanimelist', { action: 'criar', answer, ids })
  // Not connected, there is no question.
  expect((await say('criar', [FILM]))[1].notice).toBeNull()
  expect(await one('myanimelist')).toMatchObject({
    login: 'page',
    way: 'write',
    sends: null,
  })
  await connectMal()
  expect((await one('myanimelist'))?.sends?.needsFile).toBe(true)
  await run(
    importAnimeFile({
      person: 'vera',
      content: Buffer.from(
        '<myanimelist><anime><series_animedb_id>20</series_animedb_id><my_status>Watching</my_status><my_watched_episodes>3</my_watched_episodes><my_score>0</my_score></anime></myanimelist>',
      ),
    }),
  )
  const see = (film: string) =>
    run(personSeen({ person: 'vera', film, watched: '2026-11-19' }))
  const waits = async () => {
    await act('myanimelist', { action: 'sincronizar' })
    return (await one('myanimelist'))?.sends?.asks.map(({ id }) => id)
  }
  await see(SPIRITED)
  expect(await waits()).toEqual([FILM])
  for (const [answer, ids] of [
    ['talvez', [FILM]],
    ['criar', []],
    ['criar', undefined],
    ['criar', String(FILM)],
    ['criar', [String(FILM)]],
    ['criar', [FILM, -1]],
    ['criar', [1.5]],
  ])
    expect(await say(answer, ids)).toEqual([400, { error: 'falha' }])
  expect(
    await act('simkl', { action: 'criar', answer: 'criar', ids: [FILM] }),
  ).toMatchObject([200, { notice: null }])
  // A child's profile answers nothing.
  const file = 'people/vera.md'
  const adult = anime.fixture.docs.read(file)
  anime.fixture.docs.write(
    file,
    adult.replace('---\n', '---\nbirth_year: 2016\n'),
  )
  expect(await say('criar', [FILM])).toMatchObject([
    200,
    { notice: null, page: { child: true } },
  ])
  anime.fixture.docs.write(file, adult)
  expect(await waits()).toEqual([FILM])
  expect(mal.sent).toEqual([])
  // One she did not see is no part of her answer.
  expect(await say('criar', [FILM, FILM + 1])).toEqual([
    400,
    { error: 'mudou' },
  ])
  expect(mal.sent).toEqual([`${FILM} status=completed&num_watched_episodes=1`])
  expect((await one('myanimelist'))?.sends?.asks).toEqual([])
  expect(await say('deixar', [FILM])).toEqual([400, { error: 'mudou' }])
  expect(posts).toEqual([])
  expect(mal.forbidden).toEqual([])
})

test('a child connects nothing from the phone, and may only leave', async () => {
  const fixture = useFixture()
  const { act, read, connect, kitsu } = await phone(fixture)
  await connect()
  const file = 'people/vera.md'
  fixture.docs.write(
    file,
    fixture.docs.read(file).replace('---\n', '---\nbirth_year: 2016\n'),
  )
  expect(await read()).toMatchObject({
    child: true,
    services: [{ service: 'simkl', connected: true }],
  })
  const [status, answer] = await act('kitsu', entrar)
  expect([status, answer.page.child]).toEqual([200, true])
  expect(kitsu.logins).toEqual([])
  const [, left] = await act('simkl', { action: 'desconectar' })
  expect(left.page.services).toEqual([])
})

/** What the app sends with the proof of the PIN, as its source says. */
const PROVEN = [
  .../val transfer = action in setOf\(([^)]+)\)/
    .exec(
      readFileSync(
        join(
          import.meta.dirname,
          '../../../packages/finder/modules/finder-device/android/src/main/java/cloud/temestudo/finder/FinderRequests.kt',
        ),
        'utf8',
      ),
    )![1]!
    .matchAll(/"([^"]+)"/g),
].map(([, action]) => action!)

/** The Casa's TV with Bruno's profile open and unlocked. */
async function television(fixture: Fixture, child = false) {
  const {
    appOver,
    tvPairingSetup,
    signedUp,
    tvOwner,
    tvCasa,
    setHouseholdLogin,
    setProfilePin,
    signInHousehold,
    pairSignedIn,
    withRequestScope,
    serverEnv,
    revokeTv,
  } = await freshApp()
  const app = await appOver(fixture)
  const setup = tvPairingSetup(fixture)
  const { engine, api, approve } = setup
  const as = { owner: 'bruno' }
  await engine.run(signedUp({ ...tvOwner, sub: 'bruno' }))
  await engine.run(setHouseholdLogin(tvCasa, 'sala-bruno', 'uma senha'), as)
  await engine.run(setProfilePin('bruno', '0123'), as)
  const access = await engine.run(signInHousehold('sala-bruno', 'uma senha'))
  if (access.exitCode !== 0) throw new Error('no access')
  const paired = await engine.run(pairSignedIn(access.output, true))
  if (paired.exitCode !== 0) throw new Error('no TV')
  const { deviceToken, id } = paired.output
  const { unlock } = (await (
    await api('desbloquear', deviceToken, { person: 'bruno', pin: '0123' })
  ).json()) as { unlock: string }
  if (child) {
    const file = 'people/bruno.md'
    fixture.docs.write(
      file,
      fixture.docs.read(file).replace('---\n', '---\nbirth_year: 2016\n'),
    )
  }
  // The app sends the proof of her PIN with the actions its own list has.
  const post = (
    body: Readonly<Record<string, unknown>> & { action: string },
    token = PROVEN.includes(body.action)
      ? `${deviceToken}.${unlock}`
      : deviceToken,
  ) => withRequestScope(() => api('administrar', token, body))
  const start = async () =>
    (await (await post({ action: 'start', personal: 'bruno' })).json()) as {
      code: string
      proof: string
    }
  const confirmed = async () => {
    const { code, proof } = await start()
    const done = await approve(code, id, tvOwner, undefined, 'bruno')
    expect(done.status).toBe(303)
    return proof
  }
  const step = (proof: string, action: string, more: object = {}) =>
    post({ action, proof, person: 'bruno', ...more })
  const code = async (proof: string) =>
    (await (
      await step(proof, 'servico-codigo', { service: 'simkl' })
    ).json()) as { code: TvServiceCode | null; proof: string }
  const wait = async (proof: string) => {
    const answer = await step(proof, 'servico-espera')
    return answer.status === 200
      ? ((await answer.json()) as { state: string; every: number })
      : answer.status
  }
  const list = async (proof: string) =>
    (await (await step(proof, 'servico-lista')).json()) as TvServices
  /** She disconnects Simkl on the site. */
  const leaveSimkl = async () => {
    const { simklOptions, Simkl } = await import('./simkl')
    await new Simkl(simklOptions(serverEnv())!).disconnect(tvOwner)
  }
  return {
    ...app,
    ...setup,
    id,
    leaveSimkl,
    revoke: () => engine.run(revokeTv(tvCasa, id), as),
    deviceToken,
    start,
    confirmed,
    step,
    code,
    wait,
    list,
    post,
  }
}

test('the TV shows Simkl’s code after her approval, waits and connects her Conta', async () => {
  const tv = await television(useFixture())
  const { advance, codeAnswers, posts, confirmed, code, wait, list } = tv
  const proof = await confirmed()
  expect(await list(proof)).toMatchObject({
    child: false,
    services: [
      { service: 'simkl', way: 'both', connected: false, code: true },
      { service: 'myanimelist', way: 'file', code: false },
      { service: 'kitsu', connected: false, code: false },
    ],
  })
  const shown = await code(proof)
  expect(shown).toEqual({
    code: {
      code: 'BDWP-HQPK',
      page: 'https://simkl.com/pin',
      link: 'https://simkl.com/pin?user_code=BDWP-HQPK',
      every: 5000,
      left: expect.any(Number),
    },
    proof,
  })
  expect(JSON.stringify(shown)).not.toContain('device-code-of-simkl')
  expect(posts).toEqual([
    {
      url: '/oauth2/device',
      body: { client_id: 'app', scope: 'media:read media:write' },
    },
  ])

  const said = vi.spyOn(console, 'warn').mockImplementation(() => {})
  codeAnswers.push(
    'authorization_pending',
    'slow_down',
    new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } }),
  )
  // Too soon: Simkl is not asked.
  expect(await wait(proof)).toMatchObject({ state: 'waiting', every: 5000 })
  expect(posts).toHaveLength(1)
  advance(5000)
  expect(await wait(proof)).toMatchObject({ state: 'waiting', every: 5000 })
  expect(said).not.toHaveBeenCalled()
  advance(5000)
  expect(await wait(proof)).toMatchObject({ state: 'waiting', every: 10_000 })
  advance(5000)
  await wait(proof)
  expect(posts).toHaveLength(3)
  // One answer lost, and long after the approval's 5 minutes.
  advance(400_000)
  expect(await wait(proof)).toMatchObject({ state: 'waiting' })
  expect(said.mock.calls).toEqual([['Simkl connection failed: ECONNRESET']])
  advance(10_000)
  // The yes brings the list, which this approval no longer opens.
  expect(await wait(proof)).toMatchObject({
    state: 'connected',
    page: {
      child: false,
      services: expect.arrayContaining([
        expect.objectContaining({ service: 'simkl', connected: true }),
      ]),
    },
  })
  expect(posts.at(-1)).toEqual({
    url: '/oauth2/token',
    body: {
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      device_code: 'device-code-of-simkl',
      client_id: 'app',
      client_secret: 'app-secret',
    },
  })
  // The TV may have lost that answer: it gets the same one, and Simkl is not
  // asked again, until the code's own end.
  const asked = posts.length
  expect(await wait(proof)).toMatchObject({
    state: 'connected',
    page: { services: expect.arrayContaining([expect.anything()]) },
  })
  expect((await tv.step(proof, 'servico-lista')).status).toBe(403)
  expect(posts).toHaveLength(asked)
  advance(shown.code!.left)
  expect(await wait(proof)).toBe(403)
  const again = await confirmed()
  expect((await list(again)).services[0]).toMatchObject({ connected: true })
})

test('without her own fresh approval the TV learns and connects nothing', async () => {
  const tv = await television(useFixture())
  const { start, step, confirmed, advance, deviceToken, post, approve } = tv
  const steps = ['servico-lista', 'servico-codigo', 'servico-espera']
  const refused = async (proof: string, more: object = {}) => {
    for (const action of steps)
      expect([
        action,
        (await step(proof, action, { service: 'simkl', ...more })).status,
      ]).toEqual([action, 403])
  }
  await refused((await start()).proof)
  await refused(await confirmed(), { person: 'iara' })
  // The Casa's own approval is of no profile.
  const casa = (await (await post({ action: 'start' })).json()) as {
    code: string
    proof: string
  }
  await approve(casa.code, tv.id)
  await refused(casa.proof)
  // Her profile closed again, as when the proof of its PIN ran out: she types
  // it once more, and the approval goes on.
  const proof = await confirmed()
  const locked = async (person: string, sent = proof) =>
    Promise.all(
      steps.map(
        async (action) =>
          (
            await post(
              { action, proof: sent, person, service: 'simkl' },
              deviceToken,
            )
          ).status,
      ),
    )
  expect(await locked('bruno')).toEqual([423, 423, 423])
  expect(await locked('iara')).toEqual([403, 403, 403])
  expect(await locked('bruno', 'outra')).toEqual([403, 403, 403])
  expect((await step(proof, 'servico-lista')).status).toBe(200)
  advance(300_001)
  expect(await locked('bruno')).toEqual([403, 403, 403])
  await refused(proof)
  expect(tv.posts).toEqual([])
})

test('a code that waits lasts longer than the approval, and opens nothing but its own question', async () => {
  const tv = await television(useFixture())
  const { advance, codeAnswers, confirmed, code, wait, step, start, posts } = tv
  codeAnswers.push('authorization_pending', 'authorization_pending')
  const proof = await confirmed()
  await code(proof)
  advance(300_001)
  const other = await tv.pair()
  // Another device's request sweeps what is over, and not this one.
  await tv.api('administrar', other.deviceToken, { action: 'start' })
  expect(await wait(proof)).toMatchObject({ state: 'waiting' })
  for (const [action, more] of [
    ['servico-lista', {}],
    ['servico-codigo', { service: 'simkl' }],
    ['compartilhar', {}],
    ['public', { value: true }],
    ['pin', { pin: '4321' }],
    ['exportar', {}],
    ['open', {}],
  ] as const)
    expect([action, (await step(proof, action, more)).status]).toEqual([
      action,
      403,
    ])
  // None of them moved its end or took its place.
  advance(5000)
  expect(await wait(proof)).toMatchObject({ state: 'waiting' })
  // She leaves after the 5 minutes: a yes that comes later connects nothing.
  const asked = posts.length
  expect((await step(proof, 'exit')).status).toBe(200)
  advance(5000)
  expect(await wait(proof)).toBe(403)
  // And the code's own end is the end.
  const second = await confirmed()
  const shown = await code(second)
  advance(shown.code!.left)
  expect(await wait(second)).toBe(403)
  expect(posts).toHaveLength(asked + 1)
  expect((await start()).code).toMatch(/^EU-/)
})

test('she leaves after the yes, and a question sent before it is answered shares its answer', async () => {
  const tv = await television(useFixture())
  const { advance, confirmed, code, wait, step, posts } = tv
  const proof = await confirmed()
  await code(proof)
  advance(5000)
  // The TV gave up on the first question and asked again.
  const both = await Promise.all([wait(proof), wait(proof)])
  for (const answer of both)
    expect(answer).toMatchObject({ state: 'connected' })
  expect(posts.filter(({ url }) => url === '/oauth2/token')).toHaveLength(1)
  expect((await step(proof, 'exit')).status).toBe(200)
  expect(await wait(proof)).toBe(403)
})

test('after a yes the TV lost, she disconnects on the site: the TV does not say it is connected', async () => {
  const tv = await television(useFixture())
  const { advance, confirmed, code, wait, leaveSimkl } = tv
  const proof = await confirmed()
  await code(proof)
  advance(5000)
  expect(await wait(proof)).toMatchObject({ state: 'connected' })
  await leaveSimkl()
  expect(await wait(proof)).toEqual({ state: 'over', every: 5000, proof })
  expect(await wait(proof)).toBe(403)
})

test('a code that waits ends when the TV leaves the Casa', async () => {
  const tv = await television(useFixture())
  const { advance, confirmed, code, wait, revoke, posts } = tv
  const proof = await confirmed()
  await code(proof)
  advance(300_001)
  expect((await revoke()).exitCode).toBe(0)
  expect(await wait(proof)).toBeTypeOf('number')
  expect(posts).toHaveLength(1)
})

test('a code is over when Simkl ends it, when she leaves and when she connects elsewhere', async () => {
  const tv = await television(useFixture())
  const { codeAnswers, confirmed, code, wait, step, advance, posts } = tv
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const proof = await confirmed()
  await code(proof)
  codeAnswers.push('expired_token')
  advance(5000)
  expect(await wait(proof)).toMatchObject({ state: 'over' })
  // Another one on the same approval, and she leaves.
  await code(proof)
  expect((await step(proof, 'exit')).status).toBe(200)
  advance(5000)
  expect(await wait(proof)).toBe(403)
  expect(posts.filter(({ url }) => url === '/oauth2/token')).toHaveLength(1)
  // She disconnects, or begins again, on the site while this one waits.
  const second = await confirmed()
  await code(second)
  await tv.leaveSimkl()
  advance(5000)
  expect(await wait(second)).toMatchObject({ state: 'over' })
  expect(posts.filter(({ url }) => url === '/oauth2/token')).toHaveLength(1)
})

test('a child gets no code, and a service without one gives none', async () => {
  const kid = await television(useFixture(), true)
  const proof = await kid.confirmed()
  expect(await kid.list(proof)).toMatchObject({ child: true, services: [] })
  expect((await kid.code(proof)).code).toBeNull()
  expect(kid.posts).toEqual([])

  const tv = await television(useFixture())
  const hers = await tv.confirmed()
  for (const service of ['kitsu', 'trakt', 'outro', undefined]) {
    const answer = await tv.step(hers, 'servico-codigo', { service })
    expect([service, await answer.json()]).toEqual([
      service,
      { code: null, proof: hers },
    ])
  }
})
