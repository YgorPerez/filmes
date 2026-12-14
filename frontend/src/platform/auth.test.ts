import { withObserver } from '@filmes/engine/sqlite-observer'
import { createHash, randomBytes } from 'node:crypto'
import {
  mkdirSync,
  renameSync,
  cpSync,
  existsSync,
  mkdtempSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { makeEngine, revokeAccess } from '@filmes/engine'
import { describe, expect, it, onTestFinished } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { Auth, authFromEnvironment } from './auth'
import { openAuthDatabase, tokenHash } from './auth-database'
import { accountsFromEngine } from './owners'
import { requestAccount, withRequestScope } from './request-scope'
import { serverEnv } from './server-env'

const ORIGIN = 'http://localhost:3000'
const CLAUDE = 'https://claude.ai/api/mcp/auth_callback'
const FIXTURE = join(import.meta.dirname, '../../../tests/fixture/dados')

/** A copy of the fixture's filmes-dados: a login writes its account and,
 * at sign-up, her Pessoa. */
function dataCopy() {
  const data = join(mkdtempSync(join(tmpdir(), 'data-')), 'data')
  cpSync(FIXTURE, data, { recursive: true })
  return data
}

/** An engine with `data` as filmes-dados and its own users.sqlite. */
function engineOver(data: string) {
  const engine = makeEngine({
    FILMES_CONFIG: join(import.meta.dirname, '../../../config'),
    FILMES_DADOS: data,
    FILMES_USERS_DB: join(mkdtempSync(join(tmpdir(), 'users-')), 'u.sqlite'),
    FILMES_LOCAL: join(tmpdir(), 'filmes-no-local.toml'),
  })
  onTestFinished(() => engine.dispose())
  return engine
}

type Identity = {
  email: string
  email_verified: boolean
  /** Google's id; by default the e-mail, one account per address. */
  sub?: string
  name?: string
}

/** A Google that checks the PKCE verifier and answers with `identity`. */
function fakeGoogle(identity: () => Identity | 'down') {
  const challenges = new Map<string, string>()
  const calls: string[] = []
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : input.toString()
    calls.push(url)
    const current = identity()
    if (current === 'down') throw new Error('network')
    if (url.endsWith('/token')) {
      const form = new URLSearchParams(init?.body as URLSearchParams)
      const challenge = createHash('sha256')
        .update(form.get('code_verifier') ?? '')
        .digest('base64url')
      return challenges.get(form.get('code') ?? '') === challenge
        ? Response.json({ access_token: 'token' })
        : Response.json({ error: 'invalid_grant' }, { status: 400 })
    }
    return Response.json({ sub: current.email.toLowerCase(), ...current })
  }) as typeof globalThis.fetch
  return { fetch, challenges, calls }
}

function setup(
  options: {
    data?: string
    identity?: () => Identity | 'down'
    configured?: boolean
    now?: () => number
  } = {},
) {
  let identity: Identity | 'down' = {
    email: 'Bruno@Example.org',
    email_verified: true,
  }
  const google = fakeGoogle(options.identity ?? (() => identity))
  const data = options.data ?? dataCopy()
  const engine = engineOver(data)
  const databasePath = join(mkdtempSync(join(tmpdir(), 'auth-')), 'auth.sqlite')
  const auth = new Auth({
    origin: ORIGIN,
    clientId: options.configured === false ? undefined : 'client',
    clientSecret: 'secret',
    databasePath,
    accounts: accountsFromEngine(engine),
    endpoints: {
      authorize: 'https://google.test/authorize',
      token: 'https://google.test/token',
      userinfo: 'https://google.test/userinfo',
    },
    fetch: google.fetch,
    now: options.now,
  })
  const request = (path: string, init: RequestInit = {}) =>
    auth.handle(new Request(`${ORIGIN}${path}`, init))
  /** Starts the login, lets Google give a code, and comes back. */
  async function login(cookie = '') {
    return googleReturn((await request('/auth/google'))!, cookie)
  }
  /** Google gives a code to the login `start` began, and comes back. */
  function googleReturn(start: Response, cookie = '', ip?: string) {
    const target = new URL(start.headers.get('location')!)
    const browser = start.headers.get('set-cookie')!.split(';')[0]!
    google.challenges.set('code', target.searchParams.get('code_challenge')!)
    const state = target.searchParams.get('state')!
    return request(`/auth/callback?state=${state}&code=code`, {
      headers: {
        cookie: [browser, cookie].filter(Boolean).join('; '),
        ...(ip !== undefined && { 'x-forwarded-for': ip }),
      },
    })
  }
  /** The MCP connector's login (`oauth-server.ts`): a Claude client
   * registers, the Dono logs in with Google, and the code buys a token. */
  async function connector(ip?: string) {
    const code = await connectorCode(ip)
    if (!code.code) throw new Error(code.error ?? 'no code')
    return code.code
  }
  /** The connector's login from `ip` up to Google's answer: the code that
   * buys a token, or the error the client gets. */
  async function connectorCode(ip?: string) {
    const oauth = (path: string, init: RequestInit = {}) =>
      auth.oauth!.handle(new Request(`${ORIGIN}${path}`, init))
    const verifier = randomBytes(32).toString('base64url')
    const registered = await oauth('/oauth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ redirect_uris: [CLAUDE] }),
    })
    const { client_id } = (await registered!.json()) as { client_id: string }
    const query = new URLSearchParams({
      response_type: 'code',
      client_id,
      redirect_uri: CLAUDE,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      state: 's',
    })
    const start = (await oauth(`/oauth/authorize?${query}`))!
    const back = (await googleReturn(start, '', ip))!
    const answer = new URL(back.headers.get('location')!).searchParams
    const code = answer.get('code')
    if (!code) return { error: answer.get('error') }
    const tokens = await oauth('/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: code!,
        client_id,
        code_verifier: verifier,
      }),
    })
    return {
      code: ((await tokens!.json()) as { access_token: string }).access_token,
    }
  }
  const session = (response: Response) =>
    response.headers
      .getSetCookie()
      .find((c) => c.startsWith('local-session='))
      ?.split(';')[0]
  const owner = (cookie?: string) =>
    auth.current(
      new Request(`${ORIGIN}/`, { headers: cookie ? { cookie } : {} }),
    )
  return {
    data,
    databasePath,
    auth,
    google,
    request,
    login,
    googleReturn,
    connector,
    connectorCode,
    session,
    owner,
    setIdentity: (next: Identity | 'down') => (identity = next),
  }
}

describe('the Google login', () => {
  it('sends the browser to Google with PKCE, for the email and the name', async () => {
    const { request } = setup()
    const response = (await request('/auth/google'))!
    expect(response.status).toBe(303)
    const target = new URL(response.headers.get('location')!)
    expect(target.origin + target.pathname).toBe(
      'https://google.test/authorize',
    )
    expect(target.searchParams.get('scope')).toBe('openid email profile')
    expect(target.searchParams.get('code_challenge_method')).toBe('S256')
    expect(target.searchParams.get('redirect_uri')).toBe(
      `${ORIGIN}/auth/callback`,
    )
    expect(response.headers.get('set-cookie')).toMatch(
      /^local-google=.+; HttpOnly; SameSite=Lax/,
    )
  })

  it('lets a Dono in, whatever the case of the email', async () => {
    const { login, session, owner } = setup()
    const response = (await login())!
    expect(response.headers.get('location')).toBe('/')
    expect(await owner(session(response))).toEqual({
      person: 'bruno',
      name: 'Bruno',
      email: 'bruno@example.org',
      admin: false,
    })
  })

  it('signs up a new email: her account, her own Pessoa, the setup guide', async () => {
    const { data, login, session, owner, setIdentity } = setup()
    setIdentity({
      email: 'Nina@Example.org',
      email_verified: true,
      name: 'Nina Costa',
    })
    const response = (await login())!
    expect(response.headers.get('location')).toBe('/')
    expect(await owner(session(response))).toEqual({
      person: 'nina-costa',
      name: 'Nina Costa',
      email: 'nina@example.org',
      admin: false,
    })
    expect(existsSync(join(data, 'people/nina-costa.md'))).toBe(true)
  })
})

describe('Google account ownership', () => {
  it('leaves her account in the request, which runs the engine as her (#516)', async () => {
    const { login, session, owner, setIdentity } = setup()
    setIdentity({ email: 'nina@example.org', email_verified: true, sub: 'n' })
    const cookie = session((await login())!)

    const [nobody, nina] = await withRequestScope(async () => {
      await owner('local-session=anything')
      const before = requestAccount()
      await owner(cookie)
      return [before, requestAccount()]
    })

    expect(nobody).toBeUndefined()
    expect(nina).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('keeps the account when the email changes on Google', async () => {
    const { login, session, owner, setIdentity } = setup()
    setIdentity({ email: 'bruno@example.org', email_verified: true, sub: 'b' })
    await login()
    setIdentity({ email: 'bruno@novo.org', email_verified: true, sub: 'b' })
    expect(await owner(session((await login())!))).toMatchObject({
      person: 'bruno',
      email: 'bruno@novo.org',
    })
  })

  it('gives a Pessoa with the email who is not Dono to her, as her own (#518)', async () => {
    const { login, session, owner, setIdentity } = setup()
    setIdentity({ email: 'iara@example.org', email_verified: true })
    const response = (await login())!
    expect(response.headers.get('location')).toBe('/')
    expect(await owner(session(response))).toMatchObject({
      person: 'iara',
      email: 'iara@example.org',
    })
  })

  it('refuses a second Google account with the e-mail of a Pessoa already claimed', async () => {
    const { login, session, setIdentity } = setup()
    setIdentity({ email: 'vera@example.org', email_verified: true, sub: 'v' })
    await login()
    setIdentity({ email: 'vera@novo.org', email_verified: true, sub: 'v' })
    await login()
    setIdentity({ email: 'vera@example.org', email_verified: true, sub: 'w' })
    const response = (await login())!
    expect(response.headers.get('location')).toBe('/entrar?recusa=reivindicar')
    expect(session(response)).toBeUndefined()
  })
})

describe('the Google login, back to a title’s page (#1175)', () => {
  it('lands on the film she came from, and nowhere else a link names', async () => {
    const { request, googleReturn } = setup()
    const back = async (voltar: string) =>
      (await googleReturn(
        (await request(`/auth/google?voltar=${encodeURIComponent(voltar)}`))!,
      ))!.headers.get('location')

    expect(await back('/filme/tt9000101')).toBe('/filme/tt9000101')
    expect(await back('/serie/tt9050701')).toBe('/serie/tt9050701')
    for (const forged of [
      'https://evil.example/filme/tt1',
      '//evil.example',
      '/filme/tt1/acao',
      '/operacoes',
      '/filme/tt1?x=//evil.example',
    ])
      expect(await back(forged)).toBe('/')
  })
})

describe('the Google login, sign-ups by IP (#527)', () => {
  it('makes at most 20 new accounts an hour from one IP; logins and other IPs go on', async () => {
    let now = Date.UTC(2026, 10, 20, 12)
    const { request, googleReturn, setIdentity } = setup({ now: () => now })
    /** A login of `name` from `ip`, by Nginx's last X-Forwarded-For. */
    const from = async (ip: string, name: string) => {
      setIdentity({ email: `${name}@example.org`, email_verified: true })
      const back = await googleReturn((await request('/auth/google'))!, '', ip)
      return back!.headers.get('location')
    }
    for (let n = 1; n <= 20; n++)
      expect(await from('10.0.0.1, 203.0.113.7', `p${n}`)).toBe('/')
    // A client cannot dodge it by writing its own first address.
    expect(await from('10.0.0.2, 203.0.113.7', 'p21')).toBe(
      '/entrar?recusa=muitas-contas',
    )
    expect(await from('203.0.113.7', 'p1')).toBe('/')
    expect(await from('198.51.100.9', 'p21')).toBe('/')
    now += 60 * 60 * 1000
    expect(await from('203.0.113.7', 'p22')).toBe('/')
  })
})

describe('the MCP connector’s login, sign-ups by IP (#527)', () => {
  it('counts its new accounts with the web’s, and refuses one past the limit', async () => {
    const { request, googleReturn, connectorCode, setIdentity } = setup()
    const ip = '203.0.113.7'
    const web = async (name: string) => {
      setIdentity({ email: `${name}@example.org`, email_verified: true })
      const back = await googleReturn((await request('/auth/google'))!, '', ip)
      return back!.headers.get('location')
    }
    const mcp = (name: string) => {
      setIdentity({ email: `${name}@example.org`, email_verified: true })
      return connectorCode(ip)
    }
    for (let n = 1; n <= 10; n++) expect(await web(`w${n}`)).toBe('/')
    for (let n = 1; n <= 10; n++) expect((await mcp(`m${n}`)).code).toBeTruthy()

    expect(await web('w11')).toBe('/entrar?recusa=muitas-contas')
    expect(await mcp('m11')).toEqual({ error: 'access_denied' })
    // An account that exists still connects.
    expect((await mcp('w1')).code).toBeTruthy()
  })
})

describe('the Google login, refusing', () => {
  it('refuses an email Google has not verified', async () => {
    const { login, setIdentity } = setup()
    setIdentity({ email: 'bruno@example.org', email_verified: false })
    expect((await login())!.headers.get('location')).toBe(
      '/entrar?recusa=google',
    )
  })

  it("refuses an identity without Google's id", async () => {
    const { login, setIdentity } = setup()
    setIdentity({ email: 'bruno@example.org', email_verified: true, sub: '' })
    expect((await login())!.headers.get('location')).toBe(
      '/entrar?recusa=google',
    )
  })

  it('says Google failed when it does not answer', async () => {
    const { login, setIdentity } = setup()
    setIdentity('down')
    expect((await login())!.headers.get('location')).toBe(
      '/entrar?recusa=google',
    )
  })

  it('uses an attempt once, and only in the browser that started it', async () => {
    const { request, google } = setup()
    const start = (await request('/auth/google'))!
    const target = new URL(start.headers.get('location')!)
    const browser = start.headers.get('set-cookie')!.split(';')[0]!
    google.challenges.set('code', target.searchParams.get('code_challenge')!)
    const callback = `/auth/callback?state=${target.searchParams.get('state')}&code=code`

    const otherBrowser = await request(callback, {
      headers: { cookie: 'local-google=other' },
    })
    expect(otherBrowser!.headers.get('location')).toBe('/entrar?recusa=expirou')
    const first = await request(callback, { headers: { cookie: browser } })
    expect(first!.headers.get('location')).toBe('/')
    const replay = await request(callback, { headers: { cookie: browser } })
    expect(replay!.headers.get('location')).toBe('/entrar?recusa=expirou')
  })

  it('treats a callback without a code as Google refusing', async () => {
    const { request } = setup()
    const start = (await request('/auth/google'))!
    const state = new URL(start.headers.get('location')!).searchParams.get(
      'state',
    )
    const browser = start.headers.get('set-cookie')!.split(';')[0]!
    const response = await request(
      `/auth/callback?state=${state}&error=access_denied`,
      { headers: { cookie: browser } },
    )
    expect(response!.headers.get('location')).toBe('/entrar?recusa=google')
  })
})

describe('the Google login, off and scoped', () => {
  it('stays off without the Google client, and nobody is logged in', async () => {
    const { request, owner } = setup({ configured: false })
    expect((await request('/auth/google'))!.headers.get('location')).toBe(
      '/entrar?recusa=indisponivel',
    )
    expect(
      (await request('/auth/callback?state=s&code=c'))!.headers.get('location'),
    ).toBe('/entrar?recusa=indisponivel')
    expect(await owner('local-session=anything')).toBeNull()
  })

  it('answers only under /auth/', async () => {
    const { request } = setup()
    expect(await request('/')).toBeNull()
    expect((await request('/auth/nothing'))!.status).toBe(404)
    // The Trakt-only login is gone (#497): every login is an account.
    expect((await request('/auth/trakt-google'))!.status).toBe(404)
  })
})

describe('the session', () => {
  it('ends when the Pessoa stops being Dono', async () => {
    const { data, login, session, owner } = setup()
    const cookie = session((await login())!)
    expect((await owner(cookie))?.person).toBe('bruno')

    writeFileSync(
      join(data, 'people/bruno.md'),
      '---\nname: Bruno\nemail: bruno@example.org\n---\n',
    )
    expect(await owner(cookie)).toBeNull()
  })

  it('ends on the web and on the MCP when an admin takes her access away (#166)', async () => {
    const fixture = useFixture()
    const { login, connector, session, owner, auth, setIdentity } = setup({
      data: fixture.data,
    })
    setIdentity({ email: 'vera@example.org', email_verified: true })
    const cookie = session((await login())!)
    const token = await connector()
    expect((await owner(cookie))?.person).toBe('vera')
    expect((await auth.oauth!.verifyAccessToken(token)).extra).toMatchObject({
      owner: { person: 'vera' },
    })

    const engine = makeEngine(fixture.vars)
    try {
      const revoked = await engine.run(revokeAccess({ person: 'vera' }), {
        owner: 'bruno',
      })
      expect(revoked).toEqual({
        exitCode: 0,
        output: { person: 'vera', new: true },
      })
    } finally {
      await engine.dispose()
    }

    expect(await owner(cookie)).toBeNull()
    await expect(auth.oauth!.verifyAccessToken(token)).rejects.toThrow(
      /invalid or expired/,
    )
  })
})

describe('the session, logging in and out', () => {
  it('replaces the previous session on a new login', async () => {
    const { login, session, owner } = setup()
    const first = session((await login())!)!
    const second = session((await login(first))!)
    expect((await owner(second))?.person).toBe('bruno')
    expect(await owner(first)).toBeNull()
  })

  it('logs out only from this site', async () => {
    const { login, session, owner, request } = setup()
    const cookie = session((await login())!)!
    const elsewhere = await request('/auth/logout', {
      method: 'POST',
      headers: { cookie, origin: 'https://evil.test' },
    })
    expect(elsewhere!.status).toBe(403)
    expect(await owner(cookie)).not.toBeNull()

    const response = await request('/auth/logout', {
      method: 'POST',
      headers: { cookie, origin: ORIGIN },
    })
    expect(response!.headers.get('location')).toBe('/entrar')
    expect(response!.headers.get('set-cookie')).toMatch(
      /^local-session=; .*Max-Age=0/,
    )
    expect(await owner(cookie)).toBeNull()
  })

  it('finds the account of a session from before accounts by its email', async () => {
    const { databasePath, login, owner } = setup()
    await login()
    const db = openAuthDatabase(databasePath)
    try {
      db.prepare(
        'INSERT INTO web_sessions (token_hash, email, expires_at) VALUES (?, ?, ?)',
      ).run(tokenHash('old'), 'bruno@example.org', Date.now() + 60_000)
    } finally {
      db.close()
    }
    expect((await owner('local-session=old'))?.person).toBe('bruno')
  })

  it('is no one without a cookie or with an unknown one', async () => {
    const { owner } = setup()
    expect(await owner()).toBeNull()
    expect(await owner('local-session=unknown')).toBeNull()
  })
})

describe('on https', () => {
  it('uses __Host- cookies with Secure', async () => {
    const auth = new Auth({
      origin: 'https://cinema.example',
      clientId: 'client',
      clientSecret: 'secret',
      databasePath: join(mkdtempSync(join(tmpdir(), 'auth-')), 'auth.sqlite'),
      accounts: accountsFromEngine(engineOver(FIXTURE)),
    })
    const response = await auth.handle(
      new Request('https://cinema.example/auth/google'),
    )
    expect(response!.headers.get('location')).toMatch(
      /^https:\/\/accounts\.google\.com\//,
    )
    expect(response!.headers.get('set-cookie')).toMatch(
      /^__Host-google=.+; Secure$/,
    )
  })

  it('refuses a plain-http origin that is not local', async () => {
    const auth = new Auth({
      origin: 'http://cinema.example',
      clientId: 'client',
      clientSecret: 'secret',
      databasePath: join(mkdtempSync(join(tmpdir(), 'auth-')), 'auth.sqlite'),
      accounts: accountsFromEngine(engineOver(FIXTURE)),
    })
    const response = await auth.handle(
      new Request('http://cinema.example/auth/google'),
    )
    expect(response!.headers.get('location')).toBe(
      '/entrar?recusa=indisponivel',
    )
  })
})

describe('from the environment', () => {
  const env = (origin: string) => ({
    APP_ORIGIN: origin,
    GOOGLE_CLIENT_ID: 'client',
    GOOGLE_CLIENT_SECRET: 'secret',
    GOOGLE_STUB_ORIGIN: 'http://localhost:9999',
    AUTH_DATABASE_PATH: join(
      mkdtempSync(join(tmpdir(), 'auth-')),
      'auth.sqlite',
    ),
    DATA_REPO_PATH: FIXTURE,
  })
  const googleTarget = async (origin: string) => {
    const response = await authFromEnvironment(env(origin)).handle(
      new Request(`${origin}/auth/google`),
    )
    return new URL(response!.headers.get('location')!).origin
  }

  it('sends the e2e to the stand-in Google on a local origin', async () => {
    expect(await googleTarget('http://localhost:3000')).toBe(
      'http://localhost:9999',
    )
  })

  it('ignores the stand-in on a real origin', async () => {
    expect(await googleTarget('https://cinema.example')).toBe(
      'https://accounts.google.com',
    )
  })

  it('keeps login off and the volume paths by default', () => {
    expect(serverEnv({})).toMatchObject({
      APP_ORIGIN: undefined,
      AUTH_DATABASE_PATH: '/data/auth.sqlite',
      DATA_REPO_PATH: '/data/filmes-dados',
    })
  })
})

it('observes auth database opens only during a measurement', async () => {
  const opens: string[] = []
  await withObserver(
    {
      opened(name) {
        opens.push(name)
      },
      gitFork() {
        throw new Error('Unexpected git call')
      },
    },
    async () => {
      openAuthDatabase(':memory:').close()
    },
  )
  openAuthDatabase(':memory:').close()
  expect(opens).toEqual(['auth'])
})

it('serves repeated owner checks without reopening either database', async () => {
  const { login, session, owner } = setup()
  const cookie = session((await login())!)
  const first = await owner(cookie)
  expect(first?.person).toBe('bruno')
  const opens: string[] = []
  await withObserver(
    {
      opened(name) {
        opens.push(name)
      },
      gitFork() {
        throw new Error('Unexpected git call')
      },
    },
    async () => {
      expect(await owner(cookie)).toEqual(first)
    },
  )
  expect(opens).toEqual([])
})

it('drops cached sessions when a new database replaces the file', async () => {
  const { databasePath, login, session, owner } = setup()
  const cookie = session((await login())!)
  expect((await owner(cookie))?.person).toBe('bruno')
  const directory = dirname(databasePath)
  renameSync(directory, directory + '-old')
  mkdirSync(directory)
  expect(await owner(cookie)).toBeNull()
})
