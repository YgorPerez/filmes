// The connected services on the server (#4196, #4197): the login of Simkl's OAuth V2, the first read as she comes back,
// "Sincronizar agora", her answer to a stopped deletion, the undo, the disconnect and
// who is refused, over the app's own engine and an API in memory (`simkl-site.ts`). No request reaches the network.
import { afterEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { DatabaseSync } from 'node:sqlite'

// The sqlite store, as in production: only it deletes a Conta.
vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { appOver, ORIGIN } from '../../test/service-app'
import { appEngine, syncServicesOf } from './engine'
import { appImportsPage } from './imports'
import { runAccountDeletion } from './push'
import { withRequestScope } from './server-env'
import { readServicesSoon, serviceLinks } from './service-pages'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test('she connects Simkl, her list comes in, and disconnecting takes it out', async () => {
  const fixture = useFixture()
  const {
    site,
    duringRevoke,
    posts,
    send,
    post,
    connect,
    page,
    view,
    signed,
    cookie,
  } = await appOver(fixture, { FILMES_TRAKT_CLIENT_ID: 'public' })
  site.put({
    kind: 'movies',
    simkl: 601,
    ids: { imdb: 'tt9000103' },
    title: 'Glass City',
    status: 'completed',
    rating: 9,
    watchedAt: '2026-09-01T21:30:00Z',
  })
  expect(await view('simkl')).toMatchObject({
    connected: false,
    remains: false,
    titles: 0,
  })
  expect(await post('/simkl/conectar')).toBe(
    '/servicos?servico=simkl&erro=consentimento',
  )

  // Another service's answer is not taken for Simkl's.
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  expect((await connect('https://other.test')).landed).toBe(
    '/servicos?servico=simkl&erro=servico',
  )
  expect(posts).toEqual([])

  const { consent, landed } = await connect()
  expect(landed).toBe('/servicos?servico=simkl')
  expect(consent.origin + consent.pathname).toBe(
    'https://simkl.com/oauth2/authorize',
  )
  expect(Object.fromEntries(consent.searchParams)).toMatchObject({
    client_id: 'app',
    redirect_uri: `${ORIGIN}/simkl/retorno`,
    response_type: 'code',
    scope: 'media:read media:write',
    code_challenge_method: 'S256',
  })
  expect(consent.href).not.toContain('app-secret')
  expect(posts).toEqual([
    {
      url: '/oauth2/token',
      body: {
        grant_type: 'authorization_code',
        code: 'simkl-code',
        code_verifier: expect.stringMatching(/^[\w-]{43}$/),
        client_id: 'app',
        client_secret: 'app-secret',
        redirect_uri: `${ORIGIN}/simkl/retorno`,
      },
    },
  ])
  expect(await view('simkl')).toMatchObject({
    connected: true,
    titles: 1,
    syncing: false,
    syncedAt: expect.any(Number),
    failed: false,
    waitUntil: null,
  })
  const owner = (await withRequestScope(signed))!
  expect(
    await withRequestScope(() => appImportsPage('vera', owner)),
  ).toMatchObject({
    services: [
      { service: 'simkl', connected: true },
      { service: 'kitsu', connected: false },
    ],
  })

  // A reading that never ends in time is not a limit of the service.
  for (const [failure, slow] of [
    ['timed out', true],
    ['HTTP 429', false],
  ] as const) {
    using auth = new DatabaseSync(process.env['AUTH_DATABASE_PATH']!)
    auth
      .prepare('UPDATE service_syncs SET failure = ?, wait_until = ?')
      .run(failure, Date.now() + 60_000)
    expect(await view('simkl')).toMatchObject({
      failed: true,
      slow,
      waitUntil: expect.any(Number),
    })
    auth.exec('UPDATE service_syncs SET failure = NULL, wait_until = NULL')
  }

  // She opens the Finder a while later, twice, and then asks.
  site.asked.length = 0
  {
    using auth = new DatabaseSync(process.env['AUTH_DATABASE_PATH']!)
    auth.exec('UPDATE service_syncs SET tried_at = 0')
  }
  const waits = vi
    .spyOn(globalThis, 'setTimeout')
    .mockReturnValue({ unref: () => {} } as unknown as NodeJS.Timeout)
  readServicesSoon('vera')
  readServicesSoon('vera')
  const scheduled = waits.mock.calls.slice()
  waits.mockRestore()
  // One sync for the two, after the page she opened (#5581).
  expect(scheduled).toEqual([[expect.any(Function), 10_000]])
  expect(site.asked).toEqual([])
  scheduled[0]![0]()
  await vi.waitFor(async () =>
    expect(await view('simkl')).toMatchObject({ syncing: false }),
  )
  await vi.waitFor(() => expect(site.asked).toEqual(['/sync/activities']))
  // It asked, and has the connection until its record is kept.
  await vi.waitFor(async () =>
    expect(await view('simkl')).toMatchObject({ syncing: false }),
  )
  site.asked.length = 0
  expect(await post('/servicos/sincronizar', { servico: 'simkl' })).toBe(
    '/servicos?servico=simkl',
  )
  expect(site.asked).toEqual(['/sync/activities'])
  // Nobody else's page asks for her.
  expect(
    await send('/servicos/sincronizar', {
      method: 'POST',
      origin: 'https://evil.test',
    }),
  ).toBe(403)
  expect(await send('/servicos/sincronizar')).toBe(405)

  expect(await post('/simkl/desconectar')).toBe('/servicos?servico=simkl')
  expect(posts.at(-1)).toEqual({
    url: '/oauth2/revoke',
    body: {
      token: 'simkl_at_1',
      client_id: 'app',
      client_secret: 'app-secret',
    },
  })
  expect(await view('simkl')).toMatchObject({
    connected: false,
    remains: false,
    titles: 0,
  })
  // Of her own in the Finder, what the services had agreed on.
  expect(fixture.docs.list('connected-services/vera')).toEqual([
    'connected-services/vera/agreement.json',
  ])

  // The old grant has gone locally. Its remote revocation must not clear
  // a second account that finishes its first read before Simkl answers.
  await connect()
  const started = Promise.withResolvers<void>()
  const resume = Promise.withResolvers<void>()
  duringRevoke(() => {
    started.resolve()
    return resume.promise
  })
  const leaving = post('/simkl/desconectar')
  await started.promise
  try {
    site.token = 'simkl_at_2'
    site.remove(601)
    site.put({
      kind: 'movies',
      simkl: 602,
      ids: { imdb: 'tt9000202' },
      title: 'The Last Tram',
      status: 'completed',
    })
    expect((await connect()).landed).toBe('/servicos?servico=simkl')
    expect(await view('simkl')).toMatchObject({
      connected: true,
      titles: 1,
      syncing: false,
    })
  } finally {
    resume.resolve()
    await leaving
  }
  expect(await view('simkl')).toMatchObject({
    connected: true,
    titles: 1,
    syncedAt: expect.any(Number),
  })

  // A child connects nothing, whatever page she posts from.
  await connect()
  const file = 'people/vera.md'
  const adult = fixture.docs.read(file)
  fixture.docs.write(file, adult.replace('---\n', '---\nbirth_year: 2016\n'))
  // Only what she had before is there, to take out.
  expect(await page()).toMatchObject({
    child: true,
    services: [{ service: 'simkl', connected: true }],
  })
  expect(await withRequestScope(() => serviceLinks('vera'))).toEqual([])
  site.asked.length = 0
  posts.length = 0
  expect(await post('/simkl/conectar', { consentir: 'sim' })).toBe(
    '/servicos?servico=simkl',
  )
  expect(await post('/trakt/conectar', { consentir: 'sim' })).toBe(
    '/servicos?servico=trakt',
  )
  for (const form of ['sincronizar', 'responder', 'desfazer'])
    expect(await post(`/servicos/${form}`, { servico: 'simkl' })).toBe(
      '/servicos',
    )
  expect([site.asked, posts]).toEqual([[], []])
  fixture.docs.write(file, adult)

  // Off, or without a key of its own, it is not on the page and has no
  // address. MyAnimeList's file is all there is.
  for (const [name, value] of [
    ['FILMES_CONNECTIONS_OFF', 'simkl, trakt'],
    ['FILMES_SIMKL_CLIENT_ID', ''],
    ['FILMES_SIMKL_CLIENT_SECRET', ''],
  ] as const) {
    const before = process.env[name]
    vi.stubEnv(name, value)
    expect(await view('simkl')).toBeUndefined()
    expect(await view('myanimelist')).toMatchObject({
      way: 'file',
      connected: false,
    })
    for (const path of ['conectar', 'retorno', 'desconectar'])
      expect(await post(`/simkl/${path}`)).toBeNull()
    expect(await post('/servicos/sincronizar', { servico: 'simkl' })).toBe(
      '/servicos',
    )
    vi.stubEnv(name, before)
  }

  // Deleting the Conta revokes it too, and leaves nothing, not even a sync of
  // somebody who is gone.
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout'], shouldAdvanceTime: true })
  onTestFinished(() => void vi.useRealTimers())
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const deleted = await withRequestScope(async () => {
    const request = new Request(ORIGIN, {
      method: 'POST',
      headers: { Cookie: cookie, Origin: ORIGIN },
    })
    await signed()
    return runAccountDeletion(request, owner, 'vera')
  })
  expect(JSON.stringify(deleted.answer)).toContain('/entrar')
  expect(posts.map(({ url }) => url)).toEqual(['/oauth2/revoke'])
  using auth = new DatabaseSync(process.env['AUTH_DATABASE_PATH']!)
  for (const table of ['service_grants', 'service_syncs', 'service_attempts'])
    expect(auth.prepare(`SELECT * FROM ${table}`).all()).toEqual([])
  expect(fixture.docs.list('connected-services')).toEqual([])
  await vi.advanceTimersByTimeAsync(5 * 60_000)
  // Nor does one that was already waiting run.
  await syncServicesOf({ person: 'vera', changed: true })
  expect(log.mock.calls).toEqual([])
  // One that fails says why, and not for whom.
  fixture.docs.write(file, 'nothing of hers')
  await syncServicesOf({ person: 'vera', changed: true })
  expect(log.mock.calls).toEqual([['engine: services sync: invalid_data']])
  await appEngine().dispose()
})
