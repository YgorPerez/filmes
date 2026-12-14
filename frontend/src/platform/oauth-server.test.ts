// The authorization server's refusals, request by request: what a client
// gets wrong (registration, authorize, token, revoke) and what an attacker
// could try (another redirect, a code twice, a code without its verifier).
// The happy path, with the SDK's client, is `mcp-endpoint.test.ts`.

import { createHash, randomBytes } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { openAuthDatabase } from './auth-database'
import { GoogleLogin } from './google-login'
import { accountOf, allowedRedirect, OAuthServer } from './oauth-server'

const ORIGIN = 'https://cinema.example'
const CLAUDE = 'https://claude.ai/api/mcp/auth_callback'
const CHATGPT = 'https://chatgpt.com/connector_platform_oauth_redirect'

/** A JSON answer's fields. */
const json = async (response: Response | null) =>
  (await response!.json()) as Record<string, string>

/** The OAuth `error` of a 400. */
const error = async (response: Response | null) => {
  expect(response!.status).toBe(400)
  return (await json(response)).error
}

const location = (response: Response | null) =>
  new URL(response!.headers.get('location')!)

/** The authorization server on a fresh `auth.sqlite`, with a clock, the
 * accounts as the engine keeps them and a Google that signs `email` in. A
 * sign-in makes the account of any e-mail but one a Pessoa has without an
 * account (`claims`) and one past the sign-ups of its IP (`limited`, #527);
 * `down` is an engine that cannot answer. */
class Server {
  clock = Date.now()
  email = 'bruno@example.org'
  /** Each account's id by its e-mail. */
  readonly accounts = new Map<string, string>()
  /** Accounts that are no longer there. */
  readonly gone = new Set<string>()
  readonly claims = new Set<string>()
  readonly limited = new Set<string>()
  down = false
  /** Runs inside the gate's account read: what changes meanwhile. */
  meanwhile = () => {}
  readonly path: string
  readonly verifier = randomBytes(32).toString('base64url')
  readonly google: GoogleLogin
  readonly oauth: OAuthServer

  constructor() {
    const path = join(mkdtempSync(join(tmpdir(), 'oauth-')), 'auth.sqlite')
    this.path = path
    const database = () => openAuthDatabase(path)
    const now = () => this.clock
    this.google = new GoogleLogin({
      database,
      clientId: 'client',
      clientSecret: 'secret',
      redirectUri: `${ORIGIN}/auth/callback`,
      secure: true,
      endpoints: {
        authorize: 'https://google.test/authorize',
        token: 'https://google.test/token',
        userinfo: 'https://google.test/userinfo',
      },
      fetch: (async (input: RequestInfo | URL) =>
        (input instanceof Request ? input.url : input.toString()).endsWith(
          '/token',
        )
          ? Response.json({ access_token: 'g' })
          : Response.json({
              sub: this.email,
              email: this.email,
              email_verified: true,
            })) as typeof fetch,
      now,
    })
    this.oauth = new OAuthServer({
      origin: ORIGIN,
      google: this.google,
      database,
      accounts: {
        signIn: async ({ email }) => {
          if (this.down) return null
          if (this.claims.has(email)) return { kind: 'claim' }
          if (this.limited.has(email)) return { kind: 'limited' }
          const account = this.accounts.get(email) ?? `account-${email}`
          this.accounts.set(email, account)
          return {
            kind: 'account',
            account,
            login: this.login(email),
            created: true,
          }
        },
        login: async (id) => {
          this.meanwhile()
          const email = [...this.accounts].find(([, a]) => a === id)?.[0]
          return email && !this.gone.has(id) ? this.login(email) : null
        },
        idByEmail: async (email) => this.accounts.get(email) ?? null,
        signUpsPerHour: async () => null,
      },
      now,
    })
  }

  /** Her own Pessoa: the e-mail's local part. */
  login(email: string) {
    return { person: email.split('@')[0]!, name: '', email, admin: false }
  }

  /** `auth.sqlite`, for what no route shows. */
  sql<A>(read: (db: ReturnType<typeof openAuthDatabase>) => A): A {
    const db = openAuthDatabase(this.path)
    try {
      return read(db)
    } finally {
      db.close()
    }
  }

  send(path: string, init: RequestInit = {}) {
    return this.oauth.handle(new Request(`${ORIGIN}${path}`, init))
  }

  post(path: string, body: Record<string, string>) {
    return this.send(path, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body),
    })
  }

  async register(body: unknown) {
    return (await this.send('/oauth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }))!
  }

  async clientId(redirect = CLAUDE) {
    return (await json(await this.register({ redirect_uris: [redirect] })))
      .client_id!
  }

  authorize(clientId: string, extra: Record<string, string> = {}) {
    const query = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: CLAUDE,
      code_challenge: createHash('sha256')
        .update(this.verifier)
        .digest('base64url'),
      code_challenge_method: 'S256',
      state: 's',
      ...extra,
    })
    for (const [name, value] of Object.entries(extra))
      if (value === '') query.delete(name)
    return this.send(`/oauth/authorize?${query}`)
  }

  /** Google's callback, as `auth.ts` hands it to `resume`. */
  async callback(start: Response | null) {
    const state = location(start).searchParams.get('state')
    const cookie = start!.headers.get('set-cookie')!.split(';')[0]!
    const result = await this.google.finish(
      new Request(`${ORIGIN}/auth/callback?state=${state}&code=g`, {
        headers: { cookie },
      }),
    )
    if (!result.ok) throw new Error(result.reason)
    return location(await this.oauth.resume(result, result.payload, 'clear'))
  }

  /** A registered client with a code from Bruno's login. */
  async code() {
    const clientId = await this.clientId()
    const back = await this.callback(await this.authorize(clientId))
    return { clientId, code: back.searchParams.get('code')!, back }
  }

  exchange(values: Record<string, string>) {
    return this.post('/oauth/token', {
      grant_type: 'authorization_code',
      code_verifier: this.verifier,
      ...values,
    })
  }

  /** Tokens for a new grant. */
  async tokens() {
    const { clientId, code } = await this.code()
    const tokens = await json(
      await this.exchange({ code, client_id: clientId }),
    )
    return { ...tokens, clientId } as Record<string, string>
  }
}

describe('the allowed redirects', () => {
  it('takes the Claude callback and loopback ones, nothing else', () => {
    for (const uri of [
      CLAUDE,
      'http://localhost:5555/callback',
      'http://127.0.0.1:1/callback',
    ])
      expect(allowedRedirect(uri)).toBe(true)
    for (const uri of [
      'https://claude.ai/other',
      'https://evil.example/api/mcp/auth_callback',
      'http://localhost.evil.example/callback',
      'http://user@localhost:1/callback',
      'not a url',
    ])
      expect(allowedRedirect(uri)).toBe(false)
  })
})

describe('registration', () => {
  it('registers a public client whatever it asked for', async () => {
    const response = await new Server().register({
      client_name: 'Claude',
      redirect_uris: [CLAUDE],
      token_endpoint_auth_method: 'client_secret_post',
    })
    expect(response.status).toBe(201)
    const client = await json(response)
    expect(client).toMatchObject({
      client_name: 'Claude',
      redirect_uris: [CLAUDE],
      token_endpoint_auth_method: 'none',
    })
    expect(client).not.toHaveProperty('client_secret')
  })

  it('accepts only the exact HTTPS callback for ChatGPT', async () => {
    const server = new Server()
    const registered = await server.register({ redirect_uris: [CHATGPT] })
    expect(registered.status).toBe(201)
    const client = await json(registered)
    const metadata = await json(
      await server.send('/.well-known/oauth-authorization-server'),
    )
    const authorize = (redirect: string, extra: Record<string, string> = {}) =>
      server.authorize(client.client_id!, { redirect_uri: redirect, ...extra })
    const back = await server.callback(await authorize(CHATGPT))
    expect(back.origin + back.pathname).toBe(CHATGPT)
    expect(back.searchParams.get('iss')).toBe(metadata.issuer)
    const refused = location(await authorize(CHATGPT, { scope: 'admin' }))
    expect(refused.searchParams.get('error')).toBe('invalid_scope')
    expect(refused.searchParams.get('iss')).toBe(metadata.issuer)

    for (const redirect of [
      CHATGPT + '/',
      CHATGPT + '?other=1',
      CHATGPT + '#fragment',
      CHATGPT.replace('https:', 'http:'),
      CHATGPT.replace('chatgpt.com', 'chatgpt.com.example'),
    ]) {
      expect(
        await error(await server.register({ redirect_uris: [redirect] })),
      ).toBe('invalid_redirect_uri')
      const response = (await authorize(redirect))!
      expect(response.status).toBe(400)
      expect(response.headers.has('location')).toBe(false)
    }
  })
})

describe('registration, refusing', () => {
  it('refuses another redirect, or none', async () => {
    const server = new Server()
    for (const body of [
      { redirect_uris: ['https://evil.example/cb'] },
      { redirect_uris: [] },
      {},
    ])
      expect(await error(await server.register(body))).toBe(
        'invalid_redirect_uri',
      )
  })

  it('refuses a bad grant or a body that is not a JSON object', async () => {
    const server = new Server()
    const grant = { redirect_uris: [CLAUDE], grant_types: ['implicit'] }
    expect(await error(await server.register(grant))).toBe(
      'invalid_client_metadata',
    )
    expect(await error(await server.register([CLAUDE]))).toBe(
      'invalid_client_metadata',
    )
    for (const body of ['{', 'x'.repeat(20_000)])
      expect(
        await error(
          await server.send('/oauth/register', { method: 'POST', body }),
        ),
      ).toBe('invalid_client_metadata')
  })

  it.each([CLAUDE, CHATGPT])(
    'prunes an unused client after a day (%s)',
    async (redirect) => {
      const server = new Server()
      const old = await server.clientId(redirect)
      server.clock += 23 * 60 * 60_000
      await server.clientId()
      expect(
        location(await server.authorize(old, { redirect_uri: redirect }))
          .origin,
      ).toBe('https://google.test')
      server.clock += 2 * 60 * 60_000
      await server.clientId()
      const response = (await server.authorize(old, {
        redirect_uri: redirect,
      }))!
      expect(response.status).toBe(400)
      expect(await response.text()).toContain('não está registrado')
    },
  )
})

describe('authorize, before the redirect is known', () => {
  it('never redirects for an unknown client or a redirect it did not register', async () => {
    const server = new Server()
    expect((await server.authorize('nobody'))!.status).toBe(400)
    const id = await server.clientId()
    const elsewhere = (await server.authorize(id, {
      redirect_uri: 'http://localhost:1/cb',
    }))!
    expect(elsewhere.status).toBe(400)
    expect(elsewhere.headers.get('location')).toBeNull()
    const repeated = (await server.send(
      `/oauth/authorize?client_id=${id}&client_id=${id}`,
    ))!
    expect(repeated.status).toBe(400)
  })

  it('takes the one registered redirect when the client names none', async () => {
    const server = new Server()
    const id = await server.clientId()
    const toGoogle = await server.authorize(id, { redirect_uri: '' })
    expect(location(toGoogle).origin).toBe('https://google.test')
  })

  it('takes a loopback redirect on another port', async () => {
    const server = new Server()
    const id = await server.clientId('http://127.0.0.1:1000/callback')
    const other = await server.authorize(id, {
      redirect_uri: 'http://127.0.0.1:2000/callback',
    })
    expect(location(other).origin).toBe('https://google.test')
  })
})

describe('authorize, once the redirect is known', () => {
  it('answers the client for a bad request', async () => {
    const server = new Server()
    const id = await server.clientId()
    const refusal = async (extra: Record<string, string>) => {
      const response = await server.authorize(id, extra)
      expect(response!.status).toBe(303)
      const back = location(response)
      expect(back.origin + back.pathname).toBe(CLAUDE)
      expect(back.searchParams.get('state')).toBe('s')
      return back.searchParams.get('error')
    }
    expect(await refusal({ code_challenge_method: 'plain' })).toBe(
      'invalid_request',
    )
    expect(await refusal({ code_challenge: 'short' })).toBe('invalid_request')
    expect(await refusal({ response_type: 'token' })).toBe(
      'unsupported_response_type',
    )
    expect(await refusal({ scope: 'admin' })).toBe('invalid_scope')
    expect(await refusal({ resource: 'https://elsewhere.example/mcp' })).toBe(
      'invalid_target',
    )
  })
})

describe('the code', () => {
  it('goes back with the issuer and trades once', async () => {
    const server = new Server()
    const { clientId, code, back } = await server.code()
    expect(back.searchParams.get('iss')).toBe(ORIGIN)
    const ok = (await server.exchange({ code, client_id: clientId }))!
    expect(ok.status).toBe(200)
    expect(ok.headers.get('cache-control')).toBe('no-store')
    expect(
      await error(await server.exchange({ code, client_id: clientId })),
    ).toBe('invalid_grant')
  })

  it('is spent by a try with the wrong verifier', async () => {
    const server = new Server()
    const { clientId, code } = await server.code()
    const wrong = { code, client_id: clientId, code_verifier: 'x'.repeat(43) }
    expect(await error(await server.exchange(wrong))).toBe('invalid_grant')
    expect(
      await error(await server.exchange({ code, client_id: clientId })),
    ).toBe('invalid_grant')
  })

  it('needs its own client and redirect', async () => {
    const server = new Server()
    const first = await server.code()
    expect(
      await error(
        await server.exchange({ code: first.code, client_id: 'other' }),
      ),
    ).toBe('invalid_grant')
    const second = await server.code()
    const redirect = 'http://localhost:1/x'
    expect(
      await error(
        await server.exchange({
          code: second.code,
          client_id: second.clientId,
          redirect_uri: redirect,
        }),
      ),
    ).toBe('invalid_grant')
  })

  it('expires after five minutes', async () => {
    const server = new Server()
    const { code, clientId } = await server.code()
    server.clock += 5 * 60_000 + 1
    expect(
      await error(await server.exchange({ code, client_id: clientId })),
    ).toBe('invalid_grant')
  })
})

describe('the token endpoint', () => {
  it('refuses JSON, an unknown grant and missing fields', async () => {
    const server = new Server()
    const asJson = await server.send('/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    })
    expect(await error(asJson)).toBe('invalid_request')
    const grant = { grant_type: 'client_credentials' }
    expect(await error(await server.post('/oauth/token', grant))).toBe(
      'unsupported_grant_type',
    )
    expect(await error(await server.exchange({}))).toBe('invalid_request')
    const refresh = { grant_type: 'refresh_token' }
    expect(await error(await server.post('/oauth/token', refresh))).toBe(
      'invalid_request',
    )
  })

  it('refuses an unknown refresh token and a foreign resource', async () => {
    const server = new Server()
    const unknown = {
      grant_type: 'refresh_token',
      refresh_token: 'x',
      client_id: 'y',
    }
    expect(await error(await server.post('/oauth/token', unknown))).toBe(
      'invalid_grant',
    )
    const { code, clientId } = await server.code()
    const resource = 'https://elsewhere.example/mcp'
    expect(
      await error(
        await server.exchange({ code, client_id: clientId, resource }),
      ),
    ).toBe('invalid_target')
  })

  it('refreshes for no wider scope, and a refusal spends the token', async () => {
    const server = new Server()
    const tokens = await server.tokens()
    const refresh = (extra: Record<string, string>) =>
      server.post('/oauth/token', {
        grant_type: 'refresh_token',
        refresh_token: tokens.refresh_token!,
        client_id: tokens.clientId,
        ...extra,
      })
    expect(await error(await refresh({ scope: 'mcp offline_access' }))).toBe(
      'invalid_scope',
    )
    expect(await error(await refresh({}))).toBe('invalid_grant')
  })
})

describe('revoke', () => {
  it('ends the grant of a token', async () => {
    const server = new Server()
    const tokens = await server.tokens()
    const revoked = await server.post('/oauth/revoke', {
      token: tokens.refresh_token!,
      client_id: tokens.clientId,
    })
    expect(revoked!.status).toBe(200)
    await expect(
      server.oauth.verifyAccessToken(tokens.access_token!),
    ).rejects.toThrow(/invalid or expired/)
  })

  it('says 200 for an unknown token and 400 for none', async () => {
    const server = new Server()
    const unknown = await server.post('/oauth/revoke', { token: 'unknown' })
    expect(unknown!.status).toBe(200)
    expect(await error(await server.post('/oauth/revoke', {}))).toBe(
      'invalid_request',
    )
  })
})

describe('the routes', () => {
  it('answers a preflight and a wrong method, and leaves other paths to the app', async () => {
    const server = new Server()
    const preflight = await server.send('/oauth/token', { method: 'OPTIONS' })
    expect(preflight!.status).toBe(204)
    expect(preflight!.headers.get('access-control-allow-origin')).toBe('*')
    expect((await server.send('/oauth/token'))!.status).toBe(404)
    expect(await server.send('/sessoes')).toBeNull()
  })
})

describe('the account gate', () => {
  it('makes the account of a new e-mail at the login, as the web does', async () => {
    const server = new Server()
    server.email = 'nina@example.org'
    const tokens = await server.tokens()
    const auth = await server.oauth.verifyAccessToken(tokens.access_token!)
    expect(auth.extra).toMatchObject({
      account: 'account-nina@example.org',
      owner: { person: 'nina' },
    })
    expect(accountOf(auth)).toBe('account-nina@example.org')
  })

  it('sends an e-mail a Pessoa has without an account back refused', async () => {
    const server = new Server()
    server.email = 'iara@example.org'
    server.claims.add('iara@example.org')
    const back = await server.callback(
      await server.authorize(await server.clientId()),
    )
    expect(back.origin + back.pathname).toBe(CLAUDE)
    expect(back.searchParams.get('error')).toBe('access_denied')
    expect(back.searchParams.get('error_description')).toMatch(/claim/)
    expect(back.searchParams.get('state')).toBe('s')
    expect(back.searchParams.has('code')).toBe(false)
  })

  it('tells the client to come back when the accounts cannot be read', async () => {
    const server = new Server()
    server.down = true
    const back = await server.callback(
      await server.authorize(await server.clientId()),
    )
    expect(back.searchParams.get('error')).toBe('temporarily_unavailable')
    expect(back.searchParams.has('code')).toBe(false)
  })

  it('refuses the code, the token and the refresh once the account is gone', async () => {
    const server = new Server()
    const { clientId, code } = await server.code()
    const tokens = await server.tokens()
    server.gone.add('account-bruno@example.org')
    expect(
      await error(await server.exchange({ code, client_id: clientId })),
    ).toBe('invalid_grant')
    await expect(
      server.oauth.verifyAccessToken(tokens.access_token!),
    ).rejects.toThrow(/invalid or expired/)
    const refresh = {
      grant_type: 'refresh_token',
      refresh_token: tokens.refresh_token!,
      client_id: tokens.clientId!,
    }
    expect(await error(await server.post('/oauth/token', refresh))).toBe(
      'invalid_grant',
    )
  })
})

describe('OAuth account grants', () => {
  it('maps a grant from before accounts by its e-mail once, then keeps the id', async () => {
    const server = new Server()
    const tokens = await server.tokens()
    const grantAccount = () =>
      server.sql((db) => db.prepare('SELECT account FROM oauth_grants').get())
        ?.account
    server.sql((db) => db.exec('UPDATE oauth_grants SET account = NULL'))

    const auth = await server.oauth.verifyAccessToken(tokens.access_token!)

    expect(accountOf(auth)).toBe('account-bruno@example.org')
    expect(grantAccount()).toBe('account-bruno@example.org')
    // Another account takes the e-mail: the grant stays with its own.
    server.accounts.set('bruno@example.org', 'account-other')
    server.accounts.set('old@example.org', 'account-bruno@example.org')
    const kept = await server.oauth.verifyAccessToken(tokens.access_token!)
    expect(accountOf(kept)).toBe('account-bruno@example.org')
  })

  it('maps an old grant on its refresh too, and refuses one no account has', async () => {
    const server = new Server()
    const first = await server.tokens()
    server.sql((db) => db.exec('UPDATE oauth_grants SET account = NULL'))
    const refreshed = await json(
      await server.post('/oauth/token', {
        grant_type: 'refresh_token',
        refresh_token: first.refresh_token!,
        client_id: first.clientId!,
      }),
    )
    expect(refreshed.token_type).toBe('Bearer')
    expect(
      server.sql((db) => db.prepare('SELECT account FROM oauth_grants').get())
        ?.account,
    ).toBe('account-bruno@example.org')

    server.sql((db) => db.exec('UPDATE oauth_grants SET account = NULL'))
    server.accounts.delete('bruno@example.org')
    await expect(
      server.oauth.verifyAccessToken(refreshed.access_token!),
    ).rejects.toThrow(/invalid or expired/)
    expect(
      await error(
        await server.post('/oauth/token', {
          grant_type: 'refresh_token',
          refresh_token: refreshed.refresh_token!,
          client_id: first.clientId!,
        }),
      ),
    ).toBe('invalid_grant')
  })

  it('refuses a refresh whose grant changed account since the gate', async () => {
    const server = new Server()
    const tokens = await server.tokens()
    server.meanwhile = () =>
      server.sql((db) =>
        db.exec(`UPDATE oauth_grants SET account = 'account-other'`),
      )
    expect(
      await error(
        await server.post('/oauth/token', {
          grant_type: 'refresh_token',
          refresh_token: tokens.refresh_token!,
          client_id: tokens.clientId!,
        }),
      ),
    ).toBe('invalid_grant')
  })
})

const DEVICE = 'urn:ietf:params:oauth:grant-type:device_code'

/** A device-only client, and a device code it asked for. */
async function deviceStart(server: Server) {
  const registered = await server.register({
    client_name: 'Claude Code',
    grant_types: [DEVICE, 'refresh_token'],
  })
  expect(registered.status).toBe(201)
  const clientId = (await json(registered)).client_id!
  const started = await json(
    await server.post('/oauth/device_authorization', {
      client_id: clientId,
      scope: 'mcp',
    }),
  )
  return { clientId, ...started } as Record<string, string>
}

/** The poll of the client. */
const poll = (server: Server, clientId: string, deviceCode: string) =>
  server.post('/oauth/token', {
    grant_type: DEVICE,
    device_code: deviceCode,
    client_id: clientId,
  })

/** The Dono's button on the page, then Google, then the page `resume`
 * answers. */
async function deviceLogin(server: Server, userCode: string) {
  const start = await server.send('/oauth/device', {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      origin: ORIGIN,
    },
    body: new URLSearchParams({ user_code: userCode }),
  })
  expect(start!.status).toBe(303)
  const state = location(start).searchParams.get('state')
  const cookie = start!.headers.get('set-cookie')!.split(';')[0]!
  const result = await server.google.finish(
    new Request(`${ORIGIN}/auth/callback?state=${state}&code=g`, {
      headers: { cookie },
    }),
  )
  if (!result.ok) throw new Error(result.reason)
  return server.oauth.resume(result, result.payload, 'clear')
}

describe('the device flow', () => {
  it('lets a Dono on another device connect a client that takes no redirect', async () => {
    const server = new Server()
    expect(server.oauth.metadata()).toMatchObject({
      device_authorization_endpoint: `${ORIGIN}/oauth/device_authorization`,
      grant_types_supported: expect.arrayContaining([DEVICE]),
    })
    const device = await deviceStart(server)
    expect(device.user_code).toMatch(/^[B-Z]{4}-[B-Z]{4}$/)
    expect(device.verification_uri).toBe(`${ORIGIN}/oauth/device`)
    expect(device).toMatchObject({ expires_in: 600, interval: 5 })

    expect(
      await error(await poll(server, device.clientId!, device.device_code!)),
    ).toBe('authorization_pending')

    // The link opens the page with the code to confirm, typed any way.
    const typed = device.user_code!.toLowerCase().replace('-', ' ')
    const page = await server.send(
      `/oauth/device?${new URLSearchParams({ user_code: typed })}`,
    )
    expect(page!.status).toBe(200)
    const html = await page!.text()
    expect(html).toContain('Claude Code')
    expect(html).toContain(device.user_code)

    const done = await deviceLogin(server, device.user_code!)
    expect(done.status).toBe(200)
    expect(await done.text()).toContain('como bruno')
    expect(done.headers.get('set-cookie')).toBe('clear')

    server.clock += 5_000
    const tokens = await json(
      await poll(server, device.clientId!, device.device_code!),
    )
    expect(tokens.token_type).toBe('Bearer')
    const auth = await server.oauth.verifyAccessToken(tokens.access_token!)
    expect(auth.extra?.owner).toMatchObject({ person: 'bruno' })
    // Spent: the code gives one grant, and the page no longer knows it.
    expect(
      await error(await poll(server, device.clientId!, device.device_code!)),
    ).toBe('invalid_grant')
    expect(
      (await server.send(`/oauth/device?user_code=${device.user_code}`))!
        .status,
    ).toBe(400)
  })
})

describe('device authorization refusals', () => {
  it('asks a client that polls too often to slow down', async () => {
    const server = new Server()
    const device = await deviceStart(server)
    await poll(server, device.clientId!, device.device_code!)
    server.clock += 1_000
    expect(
      await error(await poll(server, device.clientId!, device.device_code!)),
    ).toBe('slow_down')
  })

  it('refuses an e-mail a Pessoa has without an account, and the client learns it', async () => {
    const server = new Server()
    server.email = 'iara@example.org'
    server.claims.add('iara@example.org')
    const device = await deviceStart(server)
    const page = await deviceLogin(server, device.user_code!)
    expect(page.status).toBe(403)
    expect(await page.text()).toContain('reivindicá-la')
    expect(
      await error(await poll(server, device.clientId!, device.device_code!)),
    ).toBe('access_denied')
  })

  it('refuses a new account past the sign-ups of the IP, and the client learns it', async () => {
    const server = new Server()
    server.email = 'novo@example.org'
    server.limited.add('novo@example.org')
    const device = await deviceStart(server)
    const page = await deviceLogin(server, device.user_code!)
    expect(page.status).toBe(429)
    expect(await page.text()).toContain('Muitas contas novas')
    expect(
      await error(await poll(server, device.clientId!, device.device_code!)),
    ).toBe('access_denied')
  })

  it('leaves the code waiting when the accounts cannot be read', async () => {
    const server = new Server()
    server.down = true
    const device = await deviceStart(server)
    const page = await deviceLogin(server, device.user_code!)
    expect(page.status).toBe(503)
    server.down = false
    expect((await deviceLogin(server, device.user_code!)).status).toBe(200)
  })
})

describe('device code polling', () => {
  it('refuses the poll once the account that approved is gone', async () => {
    const server = new Server()
    const device = await deviceStart(server)
    await deviceLogin(server, device.user_code!)
    server.gone.add('account-bruno@example.org')
    expect(
      await error(await poll(server, device.clientId!, device.device_code!)),
    ).toBe('access_denied')
  })

  it('expires after ten minutes', async () => {
    const server = new Server()
    const device = await deviceStart(server)
    server.clock += 10 * 60_000
    expect(
      (await server.send(`/oauth/device?user_code=${device.user_code}`))!
        .status,
    ).toBe(400)
    expect(
      await error(await poll(server, device.clientId!, device.device_code!)),
    ).toBe('expired_token')
  })
})

describe('device client validation', () => {
  it('refuses an unknown client, another client polling, and a form from another site', async () => {
    const server = new Server()
    const unknown = await server.post('/oauth/device_authorization', {
      client_id: 'nobody',
    })
    expect(unknown!.status).toBe(401)
    const device = await deviceStart(server)
    const other = await server.clientId()
    expect(await error(await poll(server, other, device.device_code!))).toBe(
      'invalid_grant',
    )
    const foreign = await server.send('/oauth/device', {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        origin: 'https://evil.example',
      },
      body: new URLSearchParams({ user_code: device.user_code! }),
    })
    expect(foreign!.status).toBe(403)
    // A browser that says where the form came from is believed over an
    // `Origin` it sent as null.
    const post = (headers: Record<string, string>) =>
      server.send('/oauth/device', {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          ...headers,
        },
        body: new URLSearchParams({ user_code: device.user_code! }),
      })
    expect(
      (await post({ origin: 'null', 'sec-fetch-site': 'same-origin' }))!.status,
    ).toBe(303)
    expect(
      (await post({ origin: ORIGIN, 'sec-fetch-site': 'cross-site' }))!.status,
    ).toBe(403)
    const blank = await server.send('/oauth/device')
    expect(blank!.status).toBe(200)
    expect(await blank!.text()).toContain('Digite o código')
  })

  it('still needs a redirect from a client that is not device-only', async () => {
    const server = new Server()
    const refused = await server.register({
      grant_types: ['authorization_code', DEVICE],
    })
    expect(await error(refused)).toBe('invalid_redirect_uri')
  })
})
