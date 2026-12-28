// AniList's login on the server (#4198): the way there and back, when its access ends, the warning before that and the
// connection made again over it. No request reaches the network.
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, expect, test, vi } from 'vite-plus/test'

// The sqlite store, as in production: only it deletes a Conta.
vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { tempFolder } from '../../../packages/engine/test/temp-folder.ts'
import { appOver, ORIGIN } from '../../test/service-app'
import { AniListLogin } from './anilist'
import { appEngine, syncServicesOf } from './engine'
import { runAccountDeletion } from './push'
import { openAuthDatabase, withRequestScope } from './server-env'
import { serviceLinks } from './service-pages'

// The limit has its own test (`anilist-gate.test.ts`); here nobody waits for it.
vi.mock(
  import('../../../packages/engine/src/sources/anilist-gate.ts'),
  async (original) => {
    const { AniListGate } = await original()
    return { AniListGate, aniListGate: new AniListGate(0) }
  },
)

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const DAY_MS = 86_400_000
const YEAR_MS = 365 * DAY_MS
const ANILIST = {
  FILMES_ANILIST_CLIENT_ID: 'ani-app',
  FILMES_ANILIST_CLIENT_SECRET: 'ani-secret',
}
/** A token as AniList's are, that ends at `exp`. */
const jwt = (body: object) =>
  ['{"typ":"JWT"}', JSON.stringify(body), 'signature']
    .map((part) => Buffer.from(part).toString('base64url'))
    .join('.')

test('she connects, is asked again before the end, and leaves', async () => {
  const fixture = useFixture()
  const { aniList, post, send, view, connectAniList, signed, cookie } =
    await appOver(fixture, ANILIST)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  expect(await view('anilist')).toMatchObject({ connected: false, way: 'both' })
  expect(await post('/anilist/conectar')).toBe(
    '/servicos?servico=anilist&erro=consentimento',
  )
  // A way back that nobody asked for.
  expect(await send('/anilist/retorno?code=stolen&state=made-up')).toBe(
    '/servicos?servico=anilist&erro=servico',
  )
  expect(aniList.asks).toEqual([])

  const { consent, back, landed } = await connectAniList()
  expect(landed).toBe('/servicos?servico=anilist')
  expect(consent.origin + consent.pathname).toBe(
    'https://anilist.co/api/v2/oauth/authorize',
  )
  expect(Object.fromEntries(consent.searchParams)).toEqual({
    client_id: 'ani-app',
    redirect_uri: `${ORIGIN}/anilist/retorno`,
    response_type: 'code',
    state: expect.stringMatching(/^[\w-]{43}$/),
  })
  expect(aniList.asks.map(({ body }) => body)).toEqual([
    {
      grant_type: 'authorization_code',
      code: 'anilist-code',
      client_id: 'ani-app',
      client_secret: 'ani-secret',
      redirect_uri: `${ORIGIN}/anilist/retorno`,
    },
  ])
  expect(aniList.asks[0]!.headers.get('accept')).toBe('application/json')
  // The same way back again.
  expect(await send(back)).toBe('/servicos?servico=anilist&erro=servico')
  expect(aniList.asks).toHaveLength(1)

  expect(await view('anilist')).toMatchObject({ connected: true })
  using auth = new DatabaseSync(process.env['AUTH_DATABASE_PATH']!)
  const rows = JSON.stringify(
    auth.prepare('SELECT * FROM service_grants').all(),
  )
  const sealed = auth.prepare('SELECT tokens FROM service_grants').get()
  expect(Buffer.from(sealed!['tokens'] as Uint8Array).toString()).not.toContain(
    aniList.token,
  )
  expect(rows).not.toContain(aniList.token)
  for (const path of fixture.docs.list(''))
    expect(fixture.docs.read(path)).not.toContain(aniList.token)

  // 30 days before the end she is asked, and connects again with nothing lost.
  aniList.put(199, { status: 'COMPLETED', progress: 1 })
  await connectAniList()
  expect(await view('anilist')).toMatchObject({ endsSoon: false })
  const links = () => withRequestScope(() => serviceLinks('vera'))
  expect(await links()).toMatchObject([
    { service: 'simkl' },
    { service: 'anilist', connected: true, endsAt: null },
    { service: 'kitsu', connected: false },
  ])

  const endsAt = Date.now() + 29 * DAY_MS
  auth.prepare('UPDATE service_grants SET expires_at = ?').run(endsAt)
  expect(await view('anilist')).toMatchObject({
    connected: true,
    endsSoon: true,
    endsAt,
    waiting: [{ number: '199' }],
  })
  expect(await links()).toMatchObject([
    { service: 'simkl' },
    { service: 'anilist', connected: true, endsAt },
    { service: 'kitsu', connected: false },
  ])
  // Over the one that still works.
  aniList.token = 'anilist_at_2'
  expect((await connectAniList()).landed).toBe('/servicos?servico=anilist')
  expect(await view('anilist')).toMatchObject({
    connected: true,
    endsSoon: false,
    waiting: [{ number: '199' }],
    failed: false,
  })

  // One that has ended: what came stays, and she connects again.
  auth.exec('UPDATE service_grants SET expires_at = 1')
  auth.exec('UPDATE service_syncs SET tried_at = 0')
  await syncServicesOf({ person: 'vera', asked: true })
  expect(await view('anilist')).toMatchObject({
    connected: false,
    remains: true,
    waiting: [{ number: '199' }],
    endsAt: null,
  })
  await connectAniList()
  expect(await view('anilist')).toMatchObject({
    connected: true,
    waiting: [{ number: '199' }],
  })

  // Disconnecting asks nothing of AniList, which has no such question.
  const requests = aniList.asked.length
  expect(await post('/anilist/desconectar')).toBe('/servicos?servico=anilist')
  expect(aniList.asked).toHaveLength(requests)
  expect(await view('anilist')).toMatchObject({
    connected: false,
    remains: false,
    waiting: [],
  })

  // Off, or without a key of its own, it has no address.
  for (const [name, value] of [
    ['FILMES_CONNECTIONS_OFF', 'anilist'],
    ['FILMES_ANILIST_CLIENT_ID', ''],
    ['FILMES_ANILIST_CLIENT_SECRET', ''],
  ] as const) {
    const before = process.env[name]
    vi.stubEnv(name, value)
    expect(await view('anilist')).toBeUndefined()
    expect(await post('/anilist/conectar', { consentir: 'sim' })).toBeNull()
    vi.stubEnv(name, before)
  }

  // Deleting the Conta leaves nothing.
  await connectAniList()
  const mine = () =>
    fixture.docs
      .list('connected-services')
      .filter((path) => path.includes('anilist'))
  expect(mine()).not.toEqual([])
  const owner = (await withRequestScope(signed))!
  await withRequestScope(async () => {
    const request = new Request(ORIGIN, {
      method: 'POST',
      headers: { Cookie: cookie, Origin: ORIGIN },
    })
    await signed()
    return runAccountDeletion(request, owner, 'vera')
  })
  for (const table of ['service_grants', 'service_syncs', 'service_attempts'])
    expect(auth.prepare(`SELECT * FROM ${table}`).all()).toEqual([])
  expect(mine()).toEqual([])
  await appEngine().dispose()
})

const VERA = { person: 'vera', email: 'vera@example.org', sessionHash: 'login' }
const START = Date.UTC(2026, 10, 20)

test.each([
  ['what the answer says', { expires_in: 86_400 }, 'opaque', DAY_MS],
  [
    'what the token says',
    {},
    jwt({ exp: START / 1000 + 200 * 86_400 }),
    200 * DAY_MS,
  ],
  ['a year, when neither does', {}, 'opaque', YEAR_MS],
  ['a year, when the token says nothing', {}, jwt({ sub: 1 }), YEAR_MS],
])('the access ends by %s', async (_, more, access_token, left) => {
  const databasePath = join(tempFolder('anilist'), 'auth.sqlite')
  {
    using db = openAuthDatabase(databasePath)
    db.prepare(
      'INSERT INTO web_sessions (token_hash, email, expires_at) VALUES (?, ?, ?)',
    ).run(VERA.sessionHash, VERA.email, START + 90 * DAY_MS)
  }
  const login = new AniListLogin({
    origin: ORIGIN,
    clientId: 'ani-app',
    clientSecret: 'ani-secret',
    tokenKey: Buffer.alloc(32, 42),
    databasePath,
    fetch: async () => Response.json({ access_token, ...more }),
    now: () => START,
  })
  const sent = await login.handle(
    new Request(`${ORIGIN}/anilist/conectar`, {
      method: 'POST',
      headers: { Origin: ORIGIN },
      body: new URLSearchParams({ consentir: 'sim' }),
    }),
    VERA,
  )
  const { searchParams } = new URL(sent.headers.get('Location')!)
  await login.handle(
    new Request(
      `${ORIGIN}/anilist/retorno?code=one&state=${searchParams.get('state')}`,
    ),
    VERA,
  )
  expect(login.endsAt(VERA)).toBe(START + left)
})
