// `/simkl` on the server (#4197): the login of Simkl's OAuth V2, the first read as she comes back, "Ler agora", the disconnect and
// who is refused, over the app's own engine and an API in memory (`simkl-site.ts`). No request reaches the network.
import { join } from 'node:path'
import { afterEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { DatabaseSync } from 'node:sqlite'

// The sqlite store, as in production: only it deletes a Conta.
vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import { makeEngine } from '@filmes/engine'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { SimklSite } from '../../../packages/engine/test/sources/simkl-site.ts'
import { consentingAccounts } from '../../test/consent'
import { appEngine } from './engine'
import { appImportsPage } from './imports'
import { Auth } from './owners'
import { runAccountDeletion } from './push'
import { withRequestScope } from './server-env'
import {
  handleSimklRequest,
  readServicesSoon,
  simklLink,
  simklPage,
} from './service-pages'

const ORIGIN = 'https://finder.example'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** Vera signed in, on an app with Simkl's keys. */
async function appOver(fixture: Fixture) {
  const databasePath = join(fixture.root, 'auth.sqlite')
  const env = {
    APP_ORIGIN: ORIGIN,
    GOOGLE_CLIENT_ID: 'google-test',
    GOOGLE_CLIENT_SECRET: 'google-secret-test',
    AUTH_DATABASE_PATH: databasePath,
    DATA_REPO_PATH: fixture.data,
    FILMES_CONFIG: fixture.config,
    FILMES_DATABASE: fixture.database,
    FILMES_DATA_STORE: 'sqlite',
    FILMES_USERS_DB: fixture.usersDb,
    FILMES_HOJE: '2026-11-20',
    FILMES_TRAKT_TOKEN_KEY: Buffer.alloc(32, 42).toString('base64'),
    FILMES_SIMKL_CLIENT_ID: 'app',
    FILMES_SIMKL_CLIENT_SECRET: 'app-secret',
  }
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value)
  const engine = makeEngine(fixture.vars)
  onTestFinished(() => engine.dispose())
  const auth = new Auth({
    origin: ORIGIN,
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    databasePath,
    accounts: consentingAccounts(engine),
    fetch: async (input) =>
      (input instanceof Request ? input.url : input.toString()).endsWith(
        '/token',
      )
        ? Response.json({ access_token: 'google-access-test' })
        : Response.json({
            sub: 'google-vera',
            email: 'vera@example.org',
            email_verified: true,
          }),
  })
  const login = await auth.handle(new Request(`${ORIGIN}/auth/google`))
  const state = new URL(login!.headers.get('Location')!).searchParams.get(
    'state',
  )
  const back = await auth.handle(
    new Request(`${ORIGIN}/auth/callback?state=${state}&code=google-code`, {
      headers: { Cookie: login!.headers.getSetCookie()[0]!.split(';')[0]! },
    }),
  )
  const cookie = back!.headers.getSetCookie()[0]!.split(';')[0]!

  // Simkl: its login beside its lists.
  const site = new SimklSite()
  let revoking: (() => Promise<void>) | undefined
  const posts: { url: string; body: Record<string, string> }[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!url.startsWith('https://api.simkl.com/oauth2/'))
      return site.fetch(url, init)
    posts.push({
      url: url.slice('https://api.simkl.com'.length),
      body: Object.fromEntries(new URLSearchParams(init?.body as string)),
    })
    if (url.endsWith('/revoke')) await revoking?.()
    return Response.json({
      access_token: site.token,
      token_type: 'Bearer',
      expires_in: 604_800,
      refresh_token: 'simkl_rt_1',
      scope: 'media:read media:write',
    })
  })

  const scoped = <A>(run: (request: Request) => Promise<A>, request: Request) =>
    withRequestScope(() => run(request))
  const send = async (
    path: string,
    { origin = ORIGIN, ...init }: RequestInit & { origin?: string } = {},
  ) => {
    const answer = await scoped(
      handleSimklRequest,
      new Request(`${ORIGIN}${path}`, {
        ...init,
        headers: { Cookie: cookie, Origin: origin },
      }),
    )
    return answer?.headers.get('Location') ?? answer?.status ?? null
  }
  const post = (path: string, body: Record<string, string> = {}) =>
    send(path, { method: 'POST', body: new URLSearchParams(body) })
  return {
    site,
    duringRevoke: (run: () => Promise<void>) => {
      revoking = run
    },
    posts,
    send,
    post,
    cookie,
    connect: async (iss = 'https://simkl.com') => {
      const consent = new URL(
        String(await post('/simkl/conectar', { consentir: 'sim' })),
      )
      const query = new URLSearchParams({
        code: 'simkl-code',
        state: consent.searchParams.get('state')!,
        iss,
      })
      return { consent, landed: await send(`/simkl/retorno?${query}`) }
    },
    page: () =>
      scoped(
        simklPage,
        new Request(`${ORIGIN}/simkl`, { headers: { Cookie: cookie } }),
      ),
    signed: () =>
      auth.current(new Request(`${ORIGIN}/`, { headers: { Cookie: cookie } })),
  }
}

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
  expect(fixture.docs.exists('connected-services/vera')).toBe(false)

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

  // Deleting the Conta revokes it too, and leaves nothing.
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
