// `/simkl` on the server (#4197): the login of Simkl's OAuth V2, the first read as she comes back, "Ler agora", the disconnect and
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
import {
  handleSimklRequest,
  readServicesSoon,
  simklLink,
  simklPage,
} from './service-pages'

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
    signed,
    cookie,
  } = await appOver(fixture)
  site.put({
    kind: 'movies',
    simkl: 601,
    ids: { imdb: 'tt9000103' },
    title: 'Glass City',
    status: 'completed',
    rating: 9,
    watchedAt: '2026-09-01T21:30:00Z',
  })
  expect(await page()).toMatchObject({ status: 'disconnected', titles: 0 })
  expect(await post('/simkl/conectar')).toBe('/simkl?erro=consentimento')

  // Another service's answer is not taken for Simkl's.
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  expect((await connect('https://other.test')).landed).toBe('/simkl?erro=simkl')
  expect(posts).toEqual([])

  const { consent, landed } = await connect()
  expect(landed).toBe('/simkl')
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
  expect(await page()).toMatchObject({
    status: 'connected',
    titles: 1,
    reading: false,
    readAt: expect.any(Number),
    failed: false,
    waitUntil: null,
  })
  const owner = (await withRequestScope(signed))!
  expect(
    await withRequestScope(() => appImportsPage('vera', owner)),
  ).toMatchObject({ simklLink: { connected: true } })

  // She opens the Finder a while later, twice, and then asks.
  site.asked.length = 0
  {
    using auth = new DatabaseSync(process.env['AUTH_DATABASE_PATH']!)
    auth.exec('UPDATE service_syncs SET tried_at = 0')
  }
  readServicesSoon('vera')
  readServicesSoon('vera')
  await vi.waitFor(async () =>
    expect(await page()).toMatchObject({ reading: false }),
  )
  await vi.waitFor(() => expect(site.asked).toEqual(['/sync/activities']))
  site.asked.length = 0
  expect(await post('/simkl/ler')).toBe('/simkl')
  expect(site.asked).toEqual(['/sync/activities'])
  // Nobody else's page asks for her.
  expect(
    await send('/simkl/ler', {
      method: 'POST',
      origin: 'https://evil.test',
    }),
  ).toBe(403)
  expect(await send('/simkl/ler')).toBe(405)

  expect(await post('/simkl/desconectar')).toBe('/simkl')
  expect(posts.at(-1)).toEqual({
    url: '/oauth2/revoke',
    body: {
      token: 'simkl_at_1',
      client_id: 'app',
      client_secret: 'app-secret',
    },
  })
  expect(await page()).toMatchObject({ status: 'disconnected', titles: 0 })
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
    expect((await connect()).landed).toBe('/simkl')
    expect(await page()).toMatchObject({
      status: 'connected',
      titles: 1,
      reading: false,
    })
  } finally {
    resume.resolve()
    await leaving
  }
  expect(await page()).toMatchObject({
    status: 'connected',
    titles: 1,
    readAt: expect.any(Number),
  })

  // A child connects nothing, whatever page she posts from.
  await connect()
  const file = 'people/vera.md'
  const adult = fixture.docs.read(file)
  fixture.docs.write(file, adult.replace('---\n', '---\nbirth_year: 2016\n'))
  expect(await page()).toEqual({ status: 'child' })
  expect(await withRequestScope(() => simklLink('vera'))).toBeUndefined()
  site.asked.length = 0
  posts.length = 0
  expect(await post('/simkl/conectar', { consentir: 'sim' })).toBe('/simkl')
  expect(await post('/simkl/ler')).toBe('/simkl')
  expect([site.asked, posts]).toEqual([[], []])
  fixture.docs.write(file, adult)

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

test.each([
  ['turned off', { FILMES_CONNECTIONS_OFF: 'simkl' }],
  ['without its id', { FILMES_SIMKL_CLIENT_ID: '' }],
  ['without its secret', { FILMES_SIMKL_CLIENT_SECRET: '' }],
])('%s, Simkl has no page and no address', async (_, env) => {
  const on = {
    APP_ORIGIN: ORIGIN,
    GOOGLE_CLIENT_ID: 'google',
    GOOGLE_CLIENT_SECRET: 'google-secret',
    FILMES_TRAKT_TOKEN_KEY: Buffer.alloc(32, 42).toString('base64'),
    FILMES_SIMKL_CLIENT_ID: 'app',
    FILMES_SIMKL_CLIENT_SECRET: 'app-secret',
  }
  for (const [name, value] of Object.entries({ ...on, ...env }))
    vi.stubEnv(name, value)
  expect(await simklPage(new Request(`${ORIGIN}/simkl`))).toEqual({
    status: 'off',
  })
  for (const path of ['conectar', 'retorno', 'desconectar', 'ler'])
    expect(
      await handleSimklRequest(
        new Request(`${ORIGIN}/simkl/${path}`, { method: 'POST' }),
      ),
    ).toBeNull()
})
