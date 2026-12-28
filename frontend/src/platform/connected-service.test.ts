// The login of a connected service (#4193): what a service may lack, what a failure logs, a service turned off, and Trakt's
// grants while the image of before the seam and this one share auth.sqlite. Trakt's own login is in `sessions.test.ts`.
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ACCESS_REVOKED } from '@filmes/engine'
import {
  afterEach,
  describe,
  expect,
  onTestFinished,
  test,
  vi,
} from 'vite-plus/test'
import { tempFolder } from '../../../packages/engine/test/temp-folder.ts'
import {
  ConnectedService,
  type ServiceOptions,
  type ServiceProvider,
} from './connected-service'
import { callbackPath, connectPath } from '#/content/connected-services'
import { traktLink } from './imports'
import { handleServiceRequest } from './service-pages'
import { AUTH_MIGRATIONS, openAuthDatabase } from './server-env'
import { Auth } from './owners'
import { Trakt, traktConnection } from './trakt'

const ORIGIN = 'https://finder.example'
const KEY = Buffer.alloc(32, 42)
const VERA = { person: 'vera', email: 'vera@example.org', sessionHash: 'login' }
const START = Date.UTC(2026, 10, 20)
const HOUR = 3_600_000
const signal = () => new AbortController().signal

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** auth.sqlite with her login, by the image that knows `migrations`. */
function authDatabase(migrations?: readonly string[]) {
  const path = join(tempFolder('connected-service'), 'auth.sqlite')
  using db = openAuthDatabase(path, migrations)
  db.prepare(
    'INSERT INTO web_sessions (token_hash, email, expires_at) VALUES (?, ?, ?)',
  ).run(VERA.sessionHash, VERA.email, START + 90 * 24 * HOUR)
  return path
}

/** A service with a secret, no PKCE, no refresh and no revoke, as AniList. */
const BARE: ServiceProvider = {
  service: 'anilist',
  name: 'Fake AniList',
  app: () => null,
  authorize: { url: 'https://anilist.test/authorize', pkce: null },
  refreshes: false,
  token: (grant, { clientId, clientSecret = '', redirectUri }) => [
    'https://anilist.test/token',
    {
      method: 'POST',
      body: new URLSearchParams({
        ...grant,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
      }),
    },
  ],
}

/** `provider` over a token endpoint that gives the next of `answers`. */
function serviceOf(
  provider: ServiceProvider,
  databasePath: string,
  more: Partial<ServiceOptions> = {},
) {
  const clock = { now: START }
  const fetched = vi.fn<typeof fetch>()
  const service = new ConnectedService(provider, {
    origin: ORIGIN,
    clientId: 'app',
    clientSecret: 'app-secret',
    tokenKey: KEY,
    databasePath,
    fetch: fetched,
    now: () => clock.now,
    ...more,
  })
  /** She says yes here and there: the address she is sent to, and the page
   * she comes back to. */
  const connect = async (token: Response | Error) => {
    if (token instanceof Error) fetched.mockRejectedValueOnce(token)
    else fetched.mockResolvedValueOnce(token)
    const sent = await service.handle(
      new Request(`${ORIGIN}${connectPath(provider.service)}`, {
        method: 'POST',
        headers: { Origin: ORIGIN },
        body: new URLSearchParams({ consentir: 'sim' }),
      }),
      VERA,
    )
    const authorize = new URL(sent.headers.get('Location')!)
    const back = await service.handle(
      new Request(
        `${ORIGIN}${callbackPath(provider.service)}?code=the-code&state=${authorize.searchParams.get('state')}`,
      ),
      VERA,
    )
    return { authorize, back: back.headers.get('Location') }
  }
  const sent = (call = 0) =>
    fetched.mock.calls[call]?.[1]?.body as URLSearchParams
  return { service, fetched, clock, connect, sent }
}

const tokens = (name: string, more: object = {}) =>
  Response.json({ access_token: `access-${name}`, expires_in: 3600, ...more })

describe('what a service may lack', () => {
  test('without PKCE, a refresh or a revoke, she connects until the token ends', async () => {
    const path = authDatabase()
    const { service, fetched, clock, connect, sent } = serviceOf(BARE, path)
    // One it gives and nobody can use is not kept.
    const { authorize, back } = await connect(
      tokens('one', { refresh_token: 'useless' }),
    )
    expect(back).toBe('/servicos?servico=anilist')
    expect([...authorize.searchParams.keys()].sort()).toEqual([
      'client_id',
      'redirect_uri',
      'response_type',
      'state',
    ])
    expect(Object.fromEntries(sent())).toEqual({
      grant_type: 'authorization_code',
      code: 'the-code',
      client_id: 'app',
      client_secret: 'app-secret',
      redirect_uri: `${ORIGIN}/anilist/retorno`,
    })
    expect(service.endsAt(VERA)).toBe(START + HOUR)
    expect(await service.accessToken(VERA, signal())).toBe('access-one')

    clock.now += HOUR
    expect(await service.accessToken(VERA, signal())).toBe(ACCESS_REVOKED)
    expect(await service.accessToken(VERA, signal())).toBeNull()
    expect(service.connected(VERA)).toBe(false)

    await connect(tokens('two'))
    await service.disconnect(VERA)
    expect(service.connected(VERA)).toBe(false)
    // Two codes, and nothing else was asked of it.
    expect(fetched).toHaveBeenCalledTimes(2)
  })

  test.each(['S256', 'plain'] as const)(
    'with %s, the verifier it sends is the one of the challenge',
    async (pkce) => {
      const { connect, sent } = serviceOf(
        { ...BARE, authorize: { ...BARE.authorize, pkce } },
        authDatabase(),
      )
      const { authorize } = await connect(tokens('one'))
      const verifier = sent().get('code_verifier')!
      expect(verifier.length).toBeGreaterThanOrEqual(43)
      expect(authorize.searchParams.get('code_challenge_method')).toBe(pkce)
      expect(authorize.searchParams.get('code_challenge')).toBe(
        pkce === 'plain'
          ? verifier
          : createHash('sha256').update(verifier).digest('base64url'),
      )
    },
  )
})

test('two services of one Pessoa are apart, and a grant opens only as its own', async () => {
  const path = authDatabase()
  const anilist = serviceOf(BARE, path)
  const mal = serviceOf({ ...BARE, service: 'myanimelist' }, path)
  await anilist.connect(tokens('anilist'))
  await mal.connect(tokens('mal'))
  expect(await anilist.service.accessToken(VERA, signal())).toBe(
    'access-anilist',
  )
  await anilist.service.disconnect(VERA)
  expect(await mal.service.accessToken(VERA, signal())).toBe('access-mal')

  using db = new DatabaseSync(path)
  db.prepare("UPDATE service_grants SET service = 'anilist'").run()
  await expect(anilist.service.accessToken(VERA, signal())).rejects.toThrow(
    'unable to authenticate',
  )
})

test('the sync record lasts as long as the connection', async () => {
  const path = authDatabase()
  const { service, connect } = serviceOf(BARE, path)
  const record = { cursor: 'since-here', syncedAt: START, failure: null }
  service.keepSync(VERA, record)
  expect(service.lastSync(VERA)).toBeNull()
  await connect(tokens('one'))
  expect(service.lastSync(VERA)).toBeNull()
  service.keepSync(VERA, record)
  expect(service.lastSync(VERA)).toEqual(record)
  const failed = { ...record, failure: 'HTTP 503' }
  service.keepSync(VERA, failed)
  expect(service.lastSync(VERA)).toEqual(failed)
  // Another account there may have another list.
  await connect(tokens('two'))
  expect(service.lastSync(VERA)).toBeNull()
  service.keepSync(VERA, record)
  await service.disconnect(VERA)
  await connect(tokens('three'))
  expect(service.lastSync(VERA)).toBeNull()
})

test('a deleted Conta leaves no service behind', async () => {
  const path = authDatabase()
  const { service, connect } = serviceOf(BARE, path)
  await connect(tokens('one'))
  service.keepSync(VERA, { cursor: 'here', syncedAt: START, failure: null })
  new Auth({
    origin: ORIGIN,
    clientId: 'google',
    clientSecret: 'google-secret',
    databasePath: path,
    // Nobody signs in here.
    accounts: {} as never,
  }).eraseAccount({ account: 'hers', email: VERA.email, people: [VERA.person] })
  expect(service.connected(VERA)).toBe(false)
  using db = new DatabaseSync(path)
  expect(db.prepare('SELECT * FROM service_syncs').all()).toEqual([])
})

describe('a failure leaves its status or code in the log, and no token', () => {
  const RENEWING: ServiceProvider = {
    ...BARE,
    refreshes: true,
    revoke: (token) => [
      'https://anilist.test/revoke',
      { method: 'POST', body: token },
    ],
  }
  const renewable = (name: string) =>
    tokens(name, { refresh_token: `refresh-${name}` })
  const refusedFetch = () =>
    new TypeError('fetch failed', {
      cause: Object.assign(new Error('at refresh-one'), {
        code: 'ECONNREFUSED',
      }),
    })

  async function logged(
    run: (service: ReturnType<typeof serviceOf>) => Promise<unknown>,
  ) {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await run(serviceOf(RENEWING, authDatabase()))
    const said = warn.mock.calls.flat().join('\n')
    expect(said).not.toMatch(/access-|refresh-|the-code|app-secret|vera/)
    return said
  }
  const renewal = async (
    { service, connect, clock, fetched }: ReturnType<typeof serviceOf>,
    answer: Response | Error,
  ) => {
    await connect(renewable('one'))
    clock.now += HOUR
    if (answer instanceof Error) fetched.mockRejectedValueOnce(answer)
    else fetched.mockResolvedValueOnce(answer)
    await expect(service.accessToken(VERA, signal())).rejects.toBeInstanceOf(
      Error,
    )
    expect(service.connected(VERA)).toBe(true)
  }

  test.each<[string, () => Response | Error, string]>([
    [
      'a status and an OAuth code',
      () =>
        Response.json(
          { error: 'invalid_client', hint: 'refresh-one' },
          { status: 401 },
        ),
      'OAuth refresh_token failed: HTTP 401 invalid_client',
    ],
    ['a refused connection', refusedFetch, 'access failed: ECONNREFUSED'],
    [
      'an answer that is not JSON',
      () => new Response('access-two refresh-two'),
      'access failed: the answer is not JSON',
    ],
    [
      'an answer without the refresh token',
      () => tokens('two'),
      'answer is incomplete: access_token, expires_in',
    ],
  ])('the renewal: %s', async (_, answer, line) => {
    expect(await logged((service) => renewal(service, answer()))).toContain(
      line,
    )
  })

  test('the way back', async () => {
    const said = await logged(async ({ connect }) => {
      const { back } = await connect(refusedFetch())
      expect(back).toBe('/servicos?servico=anilist&erro=servico')
    })
    expect(said).toBe('Fake AniList connection failed: ECONNREFUSED')
  })

  test('the revoke, after which she is out all the same', async () => {
    const said = await logged(async ({ service, connect, fetched }) => {
      await connect(renewable('one'))
      fetched.mockResolvedValueOnce(new Response('access-one', { status: 500 }))
      await service.disconnect(VERA)
      expect(service.connected(VERA)).toBe(false)
    })
    expect(said).toBe('Fake AniList revoke failed: HTTP 500')
  })
})

/** What Trakt's store of before the seam does to auth.sqlite, copied from it:
 * its SQL, its seal and its lease. A deploy runs it beside this image, and a
 * rollback runs it alone. */
function oldImage(path: string) {
  const aad = Buffer.from(JSON.stringify([VERA.person, VERA.email]))
  const identity = createHash('sha256').update(VERA.email).digest('base64url')
  const seal = (sealed: object) => {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', KEY, iv)
    cipher.setAAD(aad)
    const body = Buffer.concat([
      cipher.update(JSON.stringify(sealed)),
      cipher.final(),
    ])
    return Buffer.concat([iv, cipher.getAuthTag(), body])
  }
  const unseal = (sealed: Uint8Array) => {
    const bytes = Buffer.from(sealed)
    const decipher = createDecipheriv('aes-256-gcm', KEY, bytes.subarray(0, 12))
    decipher.setAAD(aad)
    decipher.setAuthTag(bytes.subarray(12, 28))
    return JSON.parse(
      Buffer.concat([
        decipher.update(bytes.subarray(28)),
        decipher.final(),
      ]).toString('utf8'),
    ) as { access: string; refresh: string; expiresAt: number }
  }
  const db = new DatabaseSync(path)
  onTestFinished(() => db.close())
  const row = () =>
    db
      .prepare(
        'SELECT tokens, expires_at FROM trakt_grants WHERE person = ? AND identity_hash = ?',
      )
      .get(VERA.person, identity)
  const made = (name: string, now: number) => ({
    access: `access-${name}`,
    refresh: `refresh-${name}`,
    expiresAt: now + HOUR,
  })
  return {
    connect(name: string, now: number) {
      db.prepare(
        'INSERT OR REPLACE INTO trakt_attempts (person, state_hash, session_hash, verifier, expires_at) VALUES (?, ?, ?, ?, ?)',
      ).run(VERA.person, 'state', VERA.sessionHash, 'verifier', now + 600_000)
      db.prepare(
        `UPDATE trakt_attempts SET claimed = 1
       WHERE person = ? AND state_hash = ? AND session_hash = ? AND expires_at > ? AND claimed = 0
       RETURNING verifier`,
      ).get(VERA.person, 'state', VERA.sessionHash, now)
      const sealed = made(name, now)
      return db
        .prepare(
          `INSERT INTO trakt_grants (person, identity_hash, tokens, expires_at)
       SELECT a.person, ?, ?, ? FROM trakt_attempts a
       JOIN web_sessions ON web_sessions.token_hash = a.session_hash
       WHERE a.person = ? AND a.state_hash = ? AND a.claimed = 1 AND a.expires_at > ? AND coalesce(web_sessions.login_expires_at, web_sessions.expires_at) > ?
       ON CONFLICT(person) DO UPDATE SET identity_hash = excluded.identity_hash,
         tokens = excluded.tokens, expires_at = excluded.expires_at, refresh_until = 0`,
        )
        .run(
          identity,
          seal(sealed),
          sealed.expiresAt,
          VERA.person,
          'state',
          now,
          now,
        ).changes
    },
    tokens: () => {
      const found = row()?.['tokens']
      return found instanceof Uint8Array ? unseal(found) : null
    },
    /** Takes the lease: the refresh token it will spend, and what saves the
     * new ones; null when the other image has it. */
    renew(now: number) {
      const found = row()!['tokens'] as Uint8Array
      const claimed = db
        .prepare(
          'UPDATE trakt_grants SET refresh_until = ? WHERE person = ? AND tokens = ? AND refresh_until <= ?',
        )
        .run(now + 30_000, VERA.person, found, now)
      if (claimed.changes !== 1) return null
      return {
        spends: unseal(found).refresh,
        save: (name: string) =>
          db
            .prepare(
              'UPDATE trakt_grants SET tokens = ?, expires_at = ?, refresh_until = 0 WHERE person = ? AND tokens = ?',
            )
            .run(seal(made(name, now)), now + HOUR, VERA.person, found).changes,
      }
    },
    disconnect: () =>
      db
        .prepare(
          'DELETE FROM trakt_grants WHERE person = ? AND identity_hash = ? RETURNING tokens',
        )
        .get(VERA.person, identity) !== undefined,
  }
}

describe('Trakt with the image of before the seam', () => {
  const BEFORE = AUTH_MIGRATIONS.slice(
    0,
    AUTH_MIGRATIONS.findIndex((sql) => sql.includes('service_grants')),
  )
  const setup = () => {
    const path = authDatabase(BEFORE)
    const old = oldImage(path)
    expect(old.connect('one', START)).toBe(1)
    const clock = { now: START }
    const fetched = vi.fn<typeof fetch>()
    // The first call opens the file, which migrates it.
    const trakt = new Trakt({
      origin: ORIGIN,
      clientId: 'app',
      tokenKey: KEY,
      databasePath: path,
      fetch: fetched,
      now: () => clock.now,
    })
    return { path, old, trakt, clock, fetched }
  }
  const spent = (fetched: ReturnType<typeof vi.fn<typeof fetch>>) =>
    fetched.mock.calls.map(
      ([, init]) =>
        (JSON.parse(init?.body as string) as { refresh_token?: string })
          .refresh_token,
    )

  test('who was connected still is, and each image renews over the other', async () => {
    const { path, old, trakt, clock, fetched } = setup()
    const access = () => trakt.accessToken(VERA, signal())
    expect(trakt.connected(VERA)).toBe(true)
    expect(await access()).toBe('access-one')

    // The old one renews after the migration: this one follows it.
    clock.now += HOUR
    const first = old.renew(clock.now)!
    expect(first.spends).toBe('refresh-one')
    // While it asks Trakt, this one does not spend the same token.
    await expect(access()).rejects.toThrow('Trakt grant has changed')
    expect(fetched).not.toHaveBeenCalled()
    expect(first.save('two')).toBe(1)
    expect(await access()).toBe('access-two')

    // This one renews, and the old one does not spend it either.
    clock.now += HOUR
    const answer = Promise.withResolvers<Response>()
    fetched.mockReturnValueOnce(answer.promise)
    const renewing = access()
    expect(old.renew(clock.now)).toBeNull()
    answer.resolve(tokens('three', { refresh_token: 'refresh-three' }))
    expect(await renewing).toBe('access-three')
    expect(spent(fetched)).toEqual(['refresh-two'])

    // A rollback: the old image opens the file and goes on from there.
    openAuthDatabase(path, BEFORE).close()
    expect(old.tokens()).toMatchObject({ access: 'access-three' })
    clock.now += HOUR
    const last = old.renew(clock.now)!
    expect(last.spends).toBe('refresh-three')
    expect(last.save('four')).toBe(1)
    expect(await access()).toBe('access-four')
  })

  test('what the old one connects or disconnects holds here, sync record too', async () => {
    const { old, trakt } = setup()
    const record = { cursor: null, syncedAt: START, failure: null }
    trakt.keepSync(VERA, record)
    expect(trakt.lastSync(VERA)).toEqual(record)
    // Connected again, over the one there was.
    expect(old.connect('again', START)).toBe(1)
    expect(await trakt.accessToken(VERA, signal())).toBe('access-again')
    expect(trakt.lastSync(VERA)).toBeNull()

    trakt.keepSync(VERA, record)
    expect(old.disconnect()).toBe(true)
    expect(trakt.connected(VERA)).toBe(false)
    expect(old.connect('new', START)).toBe(1)
    expect(trakt.lastSync(VERA)).toBeNull()
  })

  test('a renewal keeps the sync record', async () => {
    const { old, trakt, clock } = setup()
    const record = { cursor: 'here', syncedAt: START, failure: null }
    trakt.keepSync(VERA, record)
    clock.now += HOUR
    old.renew(clock.now)!.save('two')
    expect(trakt.lastSync(VERA)).toEqual(record)
  })
})

test('turned off, Trakt has no page, no address, no offer and no access, and she stays connected', async () => {
  const path = authDatabase()
  const asked = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', asked)
  const env = {
    APP_ORIGIN: ORIGIN,
    GOOGLE_CLIENT_ID: 'google',
    GOOGLE_CLIENT_SECRET: 'google-secret',
    AUTH_DATABASE_PATH: path,
    FILMES_TRAKT_CLIENT_ID: 'app',
    FILMES_TRAKT_TOKEN_KEY: KEY.toString('base64'),
    FILMES_CONNECTIONS_OFF: 'simkl, trakt',
  }
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value)
  oldImage(path).connect('one', Date.now())
  const directory = () => {
    throw new Error('nobody is looked up')
  }

  for (const [method, address] of [
    ['POST', 'conectar'],
    ['GET', 'retorno?code=c&state=s'],
    ['POST', 'desconectar'],
  ])
    expect(
      await handleServiceRequest(
        new Request(`${ORIGIN}/trakt/${address}`, { method }),
      ),
    ).toBeNull()
  expect(await traktLink('vera')).toEqual({
    available: false,
    connected: false,
    off: true,
  })
  // The client id alone would read a public profile: not even that.
  expect(traktConnection(env, directory)).toBeUndefined()
  expect(
    traktConnection({ ...env, FILMES_TRAKT_TOKEN_KEY: '' }, directory),
  ).toBeUndefined()
  expect(asked).not.toHaveBeenCalled()

  const on = traktConnection(
    { ...env, FILMES_CONNECTIONS_OFF: 'simkl' },
    () => ({ bySlug: async () => VERA }) as never,
  )
  expect(await on?.connected?.('vera')).toBe(true)
})

test('a replacement grant owns both its record and its running sync', async () => {
  const path = authDatabase()
  const { service, connect } = serviceOf(BARE, path)
  await connect(tokens('old'))
  const old = service.startSync(VERA, 1000)
  await service.disconnect(VERA)
  await connect(tokens('new'))
  const current = service.startSync(VERA, 1000)
  service.keepSync(VERA, {
    cursor: 'replacement',
    syncedAt: START,
    failure: null,
  })
  expect(service.lastSync(VERA, old!)).toBeNull()
  expect(await service.accessToken(VERA, signal(), undefined, old!)).toBeNull()
  expect(old).not.toEqual(current)
  if (!old || !current) throw new Error('missing lease')
  const record = { cursor: 'old', syncedAt: START, failure: null }
  expect(service.stageSync(VERA, old, record)).toBeNull()
  service.endSync(VERA, old)
  expect(service.syncing(VERA)).toBe(true)
  expect(service.lastSync(VERA)?.cursor).toBe('replacement')
  const finish = service.stageSync(VERA, current, { ...record, cursor: 'new' })
  // While that commit goes on, a page that needs one more handle does not wait.
  const others = [openAuthDatabase(path), openAuthDatabase(path)]
  for (const other of others) other.close()
  finish!(true)
  expect(service.lastSync(VERA)?.cursor).toBe('new')
})

test('an expired reader cannot save a failure or refresh the replacement token', async () => {
  const { service, connect, clock } = serviceOf(BARE, authDatabase())
  await connect(tokens('one'))
  const old = service.startSync(VERA, 1000)!
  expect(service.lastSync(VERA)?.triedAt).toBe(START)
  clock.now += 1001
  expect(
    service.stageSync(VERA, old, {
      cursor: null,
      syncedAt: null,
      failure: 'HTTP 503',
    }),
  ).toBeNull()
  const current = service.startSync(VERA, 1000)!
  expect(
    await service.accessToken(VERA, signal(), 'access-one', old),
  ).toBeNull()
  expect(await service.accessToken(VERA, signal(), undefined, current)).toBe(
    'access-one',
  )
  const finish = service.stageSync(VERA, current, {
    cursor: 'rollback',
    syncedAt: START,
    failure: null,
  })
  finish!(false)
  expect(service.lastSync(VERA)?.cursor).toBeNull()
})

test('a write token requires the media:write scope in the grant answer', async () => {
  const { connect, service } = serviceOf(BARE, authDatabase())
  const write = () =>
    service.accessToken(VERA, signal(), undefined, undefined, true)
  await connect(tokens('one', { scope: 'media:read' }))
  expect(await write()).toBeNull()
  expect(await service.accessToken(VERA, signal())).toBe('access-one')
  await connect(tokens('two', { scope: 'media:read media:write' }))
  expect(await write()).toBe('access-two')
})

test('an automatic lease checks the previous attempt before stamping its own', async () => {
  const { service, connect, clock } = serviceOf(BARE, authDatabase())
  await connect(tokens('one'))
  const first = service.startSync(VERA, 1000, START - HOUR)!
  expect(service.lastSync(VERA, first)?.triedAt).toBeUndefined()
  expect(service.lastSync(VERA)?.triedAt).toBe(START)
  service.endSync(VERA, first)
  clock.now += 1000
  expect(service.startSync(VERA, 1000, START - 1)).toBeNull()
  expect(service.lastSync(VERA)?.triedAt).toBe(START)
  const next = service.startSync(VERA, 1000, START)!
  expect(service.lastSync(VERA, next)).not.toBeNull()
  service.endSync(VERA, next)
})

test("an account's number leaves the login only signed", () => {
  const { service } = serviceOf(BARE, authDatabase())
  const other = serviceOf(BARE, authDatabase(), {
    tokenKey: Buffer.alloc(32, 43),
  })
  const signed = service.signed('8021')
  expect(signed).toBe(service.signed('8021'))
  expect(signed).not.toBe(service.signed('8022'))
  // Without the key, trying every number tells nothing.
  expect(signed).not.toBe(other.service.signed('8021'))
  const plain = createHash('sha256').update('8021').digest('base64url')
  expect(plain).not.toContain(signed)
})
