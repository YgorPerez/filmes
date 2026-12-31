import { outsideLog } from '../../test/outside-log'
import {
  describe,
  expect,
  it,
  onTestFinished,
  test,
  afterAll,
  vi,
} from 'vite-plus/test'
import { googleLoginPath, loginBack } from '#/content/paths'
import { consentingAccounts } from '../../test/consent'
import { withObserver } from '@filmes/engine/sqlite-observer'
import { createHash, randomBytes } from 'node:crypto'
import {
  mkdirSync,
  renameSync,
  symlinkSync,
  cpSync,
  existsSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  addHouseholdMember,
  createHousehold,
  deleteHousehold,
  householdTvs,
  makeEngine,
  removeHouseholdMember,
  revokeAccess,
  revokeTv,
  tvProfiles,
  type ClaimByLink,
  type Engine,
  type RunOptions,
  personStats,
  prepareSession,
  readPeople,
  recommendSession,
  TERMS,
} from '@filmes/engine'
import {
  useFixture,
  type Fixture as McpEndpointFixture,
} from '../../../packages/engine/test/fixture.ts'
import { signedUp } from '../../../packages/engine/test/consent.ts'
import {
  Auth,
  accountsFromEngine,
  ownHouseholds,
  authFromEnvironment,
  claimPage,
  claimsFromEngine,
  GoogleLogin,
  accountOf,
  allowedRedirect,
  OAuthServer,
  type AccountDirectory,
} from './owners'
import { attemptLimit } from './attempt-limit'
import { connections, disconnect } from './connections'
import {
  closeAuthDatabases,
  openAuthDatabase,
  tokenHash,
  requestAccount,
  withRequestScope,
  serverEnv,
  requestMemo,
  withRequestLog,
  fromThisSite,
  serverWaitMs,
  requestServerWaitMs,
  requestTimings,
  watchThread,
  callerOf,
  serverTimingHeader,
  timedEngine,
  withServerMs,
  withServerTiming,
} from './server-env'
import { claimKeeperActionInput } from '#/content/people-mutations'
import { command } from '../../test/domain-command'
import {
  useFixture as OwnersuseFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture'
import { claimKeeperAction, claimKeeperPage } from './push'
import { hasConnector } from './sessions'
import { peopleDirectory } from './people-directory'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import {
  Client,
  discoverOAuthServerInfo,
  exchangeAuthorization,
  refreshAuthorization,
  registerClient,
  startAuthorization,
  StreamableHTTPClientTransport,
  type OAuthClientInformationFull,
  type OAuthServerInfo,
} from '@modelcontextprotocol/client'
import type { McpHttpHandler } from '@modelcontextprotocol/server'
import { mcpHandler, mcpRequest } from './mcp-endpoint'
import { tempFolder } from '../../../packages/engine/test/temp-folder.ts'

describe('auth', () => {
  const ORIGIN = 'http://localhost:3000'
  const CLAUDE = 'https://claude.ai/api/mcp/auth_callback'
  const FIXTURE = join(import.meta.dirname, '../../../tests/fixture/dados')

  /** A copy of the fixture's filmes-dados: a login writes its account and,
   * at sign-up, her Pessoa. */
  function dataCopy() {
    const data = join(tempFolder('data'), 'data')
    cpSync(FIXTURE, data, { recursive: true })
    return data
  }

  /** An engine with `data` as filmes-dados and its own users.sqlite. */
  function engineOver(
    data: string,
    usersDb = join(tempFolder('users'), 'u.sqlite'),
  ) {
    const engine = makeEngine({
      FILMES_CONFIG: join(import.meta.dirname, '../../../config'),
      FILMES_DADOS: data,
      FILMES_USERS_DB: usersDb,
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
      /** The sign-up step left to her, as the app does (#2534). */
      step?: boolean
      /** Where the engine keeps users.sqlite. */
      usersDb?: string
    } = {},
  ) {
    let identity: Identity | 'down' = {
      email: 'Bruno@Example.org',
      email_verified: true,
    }
    const google = fakeGoogle(options.identity ?? (() => identity))
    const data = options.data ?? dataCopy()
    const engine = engineOver(data, options.usersDb)
    const databasePath = join(tempFolder('auth'), 'auth.sqlite')
    const auth = new Auth({
      origin: ORIGIN,
      clientId: options.configured === false ? undefined : 'client',
      clientSecret: 'secret',
      databasePath,
      accounts: options.step
        ? accountsFromEngine(engine)
        : consentingAccounts(engine),
      households: ownHouseholds(engine),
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
    /** The MCP connector's login (`auth.ts`): a Claude client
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
        code_challenge: createHash('sha256')
          .update(verifier)
          .digest('base64url'),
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
      engine,
    }
  }

  describe('sensitive actions', () => {
    it('expires sensitive access without closing the ordinary session', async () => {
      let now = 1000
      const { auth, login, session, owner } = setup({ now: () => now })
      const cookie = session((await login())!)!
      const request = new Request(ORIGIN, { headers: { cookie } })
      expect(auth.confirmed(request, 'conta:bruno')).toBe(true)
      now += 300_000
      expect(auth.confirmed(request, 'conta:bruno')).toBe(false)
      expect(await owner(cookie)).toMatchObject({ person: 'bruno' })
    })
  })

  /** Her Perfil's switches, as her file keeps them. */
  const profileOf = async (engine: Engine, person: string) => {
    const people = await engine.run(readPeople)
    if (people.exitCode !== 0) throw new Error('no people')
    return people.output.find((each) => each.slug === person)?.profile
  }

  /** `/aceite`'s form, posted with `body` from `origin` (#2534). */
  const accept = (
    request: ReturnType<typeof setup>['request'],
    cookie: string,
    body: string,
    origin = ORIGIN,
  ) =>
    request('/auth/aceite', {
      method: 'POST',
      headers: {
        cookie,
        origin,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body,
    })

  const RETURN = `${ORIGIN}/oauth/app`

  const formPost = (
    fields: Record<string, string>,
    headers: Record<string, string> = {},
  ) => ({
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      ...headers,
    },
    body: new URLSearchParams(fields),
  })

  const authorizeQuery = (clientId: string, verifier: string) => ({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: RETURN,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    scope: 'finder',
    state: 'phone-state',
  })

  /** The phone app asking for a sign-in: its registration, its proof key
   * and what it opens in her browser. */
  async function phoneApp(auth: Auth, asked: Record<string, string> = {}) {
    const oauth = (path: string, init: RequestInit = {}) =>
      auth.oauth!.handle(new Request(`${ORIGIN}${path}`, init))
    const verifier = randomBytes(32).toString('base64url')
    const registered = await oauth('/oauth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ redirect_uris: [RETURN] }),
    })
    const { client_id } = (await registered!.json()) as { client_id: string }
    const query = (changed: Record<string, string> = {}) =>
      new URLSearchParams({
        ...authorizeQuery(client_id, verifier),
        ...asked,
        ...changed,
      })
    const address = `/oauth/authorize?${query()}`
    return {
      clientId: client_id,
      verifier,
      address,
      oauth,
      ask: (changed: Record<string, string>, cookie: string) =>
        oauth(`/oauth/authorize?${query(changed)}`, { headers: { cookie } }),
      open: (cookie = '') => oauth(address, { headers: { cookie } }),
      /** Her tap on the page's button. */
      confirm: (
        cookie: string,
        person = 'bruno',
        origin = ORIGIN,
        casa?: string,
      ) =>
        oauth(
          address,
          formPost(
            { pessoa: person, ...(casa !== undefined && { casa }) },
            { cookie, origin },
          ),
        ),
      trade: (
        code: string,
        changed: Record<string, string> = {},
        installation?: string,
      ) =>
        oauth(
          '/oauth/token',
          formPost(
            {
              grant_type: 'authorization_code',
              code,
              client_id,
              redirect_uri: RETURN,
              code_verifier: verifier,
              ...changed,
            },
            installation ? { 'x-finder-installation': installation } : {},
          ),
        ),
    }
  }

  const codeOf = (back: Response | null) => {
    const target = new URL(back!.headers.get('location')!)
    expect(target.origin + target.pathname).toBe(RETURN)
    expect(target.searchParams.get('state')).toBe('phone-state')
    return target.searchParams.get('code')!
  }

  describe('the app, signed in with her Conta in one tap (#3198)', () => {
    it('signed in on the site: one confirmation that says who she is, and the app is in', async () => {
      const { auth, login, session } = setup()
      const cookie = session((await login())!)!
      const app = await phoneApp(auth)
      const page = (await app.open(cookie))!
      expect(page.status).toBe(200)
      expect(page.headers.get('cache-control')).toBe('no-store')
      // A stricter policy sends her form without its origin.
      expect(page.headers.get('referrer-policy')).toBe('same-origin')
      const html = await page.text()
      expect(html).toContain('Bruno')
      expect(html).toContain('@bruno')

      const back = await app.confirm(cookie)
      expect(back!.status).toBe(303)
      const tokens = (await (await app.trade(codeOf(back)))!.json()) as Record<
        string,
        string
      >
      expect(tokens.scope).toBe('finder')
      expect(back!.headers.get('location')).not.toContain(tokens.access_token)
      expect(
        (await auth.oauth!.verifyAccessToken(tokens.access_token!)).extra
          ?.owner,
      ).toMatchObject({ person: 'bruno' })
    })

    it('not signed in: Google first, then the same confirmation', async () => {
      const { auth, googleReturn, session } = setup()
      const app = await phoneApp(auth)
      const back = (await googleReturn((await app.open())!))!
      expect(back.headers.get('location')).toBe(app.address)
      const cookie = session(back)!
      expect(await (await app.open(cookie))!.text()).toContain('@bruno')
      const code = codeOf(await app.confirm(cookie))
      expect((await app.trade(code))!.status).toBe(200)
    })

    it('Google refuses once: the next try still comes back to the confirmation', async () => {
      const { auth, request, googleReturn, session, setIdentity } = setup()
      const app = await phoneApp(auth)
      setIdentity('down')
      const refused = (await googleReturn((await app.open())!))!
      const page = new URL(refused.headers.get('location')!, ORIGIN)
      expect(page.pathname).toBe('/entrar')
      expect(page.searchParams.get('recusa')).toBe('google')
      expect(page.searchParams.get('voltar')).toBe(app.address)

      setIdentity({ email: 'bruno@example.org', email_verified: true })
      const again = await request(
        googleLoginPath(loginBack(page.searchParams.get('voltar'))),
      )
      const back = (await googleReturn(again!))!
      expect(back.headers.get('location')).toBe(app.address)
      expect(
        (await app.trade(codeOf(await app.confirm(session(back)!))))!.status,
      ).toBe(200)
    })

    it('a refusal goes back only to a page a login may come back to', async () => {
      const { request, googleReturn, setIdentity } = setup()
      setIdentity('down')
      const refused = async (back: string) =>
        (await googleReturn(
          (await request(googleLoginPath(back)))!,
        ))!.headers.get('location')
      expect(await refused('/filme/tt0000001')).toBe(
        '/entrar?recusa=google&voltar=%2Ffilme%2Ftt0000001',
      )
      expect(await refused('https://evil.test/')).toBe('/entrar?recusa=google')
      expect(await refused('//evil.test/filme/tt0000001')).toBe(
        '/entrar?recusa=google',
      )
    })

    it('a new Conta gives the sign-up step, then comes back to the confirmation', async () => {
      const { auth, request, googleReturn, session } = setup({ step: true })
      const app = await phoneApp(auth)
      const back = (await googleReturn((await app.open())!))!
      const step = new URL(back.headers.get('location')!, ORIGIN)
      expect(step.pathname).toBe('/aceite')
      const cookie = session(back)!
      // Before the step nothing of the app is hers.
      expect((await app.confirm(cookie))!.headers.get('location')).toBe(
        app.address,
      )
      const given = await accept(
        request,
        cookie,
        new URLSearchParams({
          adulto: 'sim',
          aceito: 'sim',
          termos: String(TERMS.version),
          perfil: 'privado',
          voltar: step.searchParams.get('voltar')!,
        }).toString(),
      )
      expect(given!.headers.get('location')).toBe(app.address)
      expect((await app.open(cookie))!.status).toBe(200)
    })

    it('refuses a used code, an expired one, a wrong proof key and one another app asked for', async () => {
      let clock = Date.now()
      const { auth, login, session } = setup({ now: () => clock })
      const cookie = session((await login())!)!
      const app = await phoneApp(auth)
      const other = await phoneApp(auth)
      const fresh = async () => codeOf(await app.confirm(cookie))
      const refused = async (answer: Promise<Response | null>) => {
        const response = (await answer)!
        expect(response.status).toBe(400)
        expect(await response.json()).toMatchObject({ error: 'invalid_grant' })
      }

      const used = await fresh()
      expect((await app.trade(used))!.status).toBe(200)
      await refused(app.trade(used))

      const late = await fresh()
      clock += 5 * 60_000
      await refused(app.trade(late))

      const wrong = await fresh()
      await refused(app.trade(wrong, { code_verifier: other.verifier }))
      // A wrong try spends it.
      await refused(app.trade(wrong))

      await refused(other.trade(await fresh()))
      await refused(app.trade(await fresh(), { client_id: other.clientId }))
    })

    it('gives a code only to a tap on this page, by the Conta it named', async () => {
      const { auth, login, session, setIdentity } = setup()
      const bruno = session((await login())!)!
      const app = await phoneApp(auth)
      expect(
        (await app.confirm(bruno, 'bruno', 'https://evil.test'))!.status,
      ).toBe(403)
      expect((await app.confirm(''))!.headers.get('location')).toBe(app.address)

      setIdentity({ email: 'ana@example.org', email_verified: true })
      const other = session((await login())!)!
      expect((await app.confirm(other, 'bruno'))!.headers.get('location')).toBe(
        app.address,
      )
    })

    it('goes back to the app only for its own screens, and to no one else with them', async () => {
      const { auth, login, session } = setup()
      const cookie = session((await login())!)!
      const app = await phoneApp(auth)
      const error = async (changed: Record<string, string>) =>
        new URL(
          (await app.ask(changed, cookie))!.headers.get('location')!,
        ).searchParams.get('error')
      expect(await error({ scope: 'mcp' })).toBe('invalid_scope')
      expect(await error({ code_challenge_method: 'plain' })).toBe(
        'invalid_request',
      )
      const elsewhere = await app.ask(
        { redirect_uri: 'https://evil.test/oauth/app' },
        cookie,
      )
      expect(elsewhere!.status).toBe(400)
      expect(elsewhere!.headers.get('location')).toBeNull()

      const registered = await app.oauth('/oauth/register', {
        method: 'POST',
        body: JSON.stringify({ redirect_uris: [CLAUDE] }),
      })
      const { client_id } = (await registered!.json()) as { client_id: string }
      const claude = await app.ask({ client_id, redirect_uri: CLAUDE }, cookie)
      expect(claude!.headers.get('location')).toContain('error=invalid_scope')
      // A connector's sign-in has no such button.
      const post = await app.oauth(
        `/oauth/authorize?${new URLSearchParams({
          response_type: 'code',
          client_id,
          redirect_uri: CLAUDE,
          code_challenge: 'c'.repeat(43),
          code_challenge_method: 'S256',
        })}`,
        { method: 'POST', headers: { cookie, origin: ORIGIN } },
      )
      expect(post!.status).toBe(404)
    })

    it('says what to do where the phone did not open the app, on an address without the code', async () => {
      const { auth, login, session } = setup()
      const cookie = session((await login())!)!
      const app = await phoneApp(auth)
      const code = codeOf(await app.confirm(cookie))
      const returned = (await app.oauth(`/oauth/app?code=${code}&state=x`))!
      expect(returned.status).toBe(303)
      expect(returned.headers.get('referrer-policy')).toBe('no-referrer')
      expect(returned.headers.get('cache-control')).toBe('no-store')
      // Whole, so nothing of the query goes along; the app claims only the
      // first address (`app.config.ts`), so this one stays in the browser.
      expect(returned.headers.get('location')).toBe(`${ORIGIN}/oauth/voltar`)
      const page = (await app.oauth('/oauth/voltar'))!
      expect(page.status).toBe(200)
      expect(page.headers.get('referrer-policy')).toBe('no-referrer')
      const html = await page.text()
      expect(html).toContain('Usar um código')
      expect(html).not.toContain(code)
      // The browser opens the page behind the app too: the code stays good.
      expect((await app.trade(code))!.status).toBe(200)
    })
  })

  // The same tap connects the phone to her Casa (#3199).
  const HOME = 'casa-do-bruno'
  const PHONE = 'a'.repeat(64)

  async function inHerCasa(options: Parameters<typeof setup>[0] = {}) {
    const site = setup(options)
    const cookie = site.session((await site.login())!)!
    const devices = async (household = HOME) => {
      const read = await site.engine.run(householdTvs(household), {
        owner: 'bruno',
      })
      if (read.exitCode !== 0) throw new Error('no devices')
      return read.output
    }
    return { ...site, cookie, devices }
  }
  type Traded = {
    access_token: string
    person?: string
    household?: { deviceToken: string; id: string } | null
  }
  const traded = async (answer: Promise<Response | null>) => {
    const response = (await answer)!
    expect(response.status).toBe(200)
    return (await response.json()) as Traded
  }

  it('one tap, one Casa: names her only Casa, and the trade brings the access of this phone, which the Casa lists and removes', async () => {
    const { auth, engine, cookie, devices } = await inHerCasa()
    const before = (await devices()).length
    const app = await phoneApp(auth, { casa: 'sim' })
    const html = await (await app.open(cookie))!.text()
    expect(html).toContain('Casa do Bruno')
    expect(html).toContain(`value="${HOME}"`)

    const back = await app.confirm(cookie, 'bruno', ORIGIN, HOME)
    const code = codeOf(back)
    // Confirming alone connects nothing: only the app that asked does.
    expect(await devices()).toHaveLength(before)
    const { household, person } = await traded(app.trade(code, {}, PHONE))
    expect(person).toBe('bruno')
    expect(household!.deviceToken).toMatch(/^casa-do-bruno\./)
    expect(back!.headers.get('location')).not.toContain(HOME)
    const roster = await engine.run(tvProfiles(household!.deviceToken))
    expect(roster.exitCode).toBe(0)
    expect((await devices()).map((d) => d.id)).toContain(household!.id)

    // The same phone again takes the place of its own entry.
    const again = await traded(
      app.trade(
        codeOf(await app.confirm(cookie, 'bruno', ORIGIN, HOME)),
        {},
        PHONE,
      ),
    )
    const ids = (await devices()).map((d) => d.id)
    expect(ids).toHaveLength(before + 1)
    expect(ids).toContain(again.household!.id)

    await engine.run(revokeTv(HOME, again.household!.id), { owner: 'bruno' })
    const gone = await engine.run(tvProfiles(again.household!.deviceToken))
    expect(gone.exitCode).not.toBe(0)
  })

  it('one tap, one Casa: with more than one she picks, and only one of hers counts', async () => {
    const { auth, engine, cookie, devices } = await inHerCasa()
    const made = await engine.run(createHousehold({ name: 'Casa da Praia' }), {
      owner: 'bruno',
    })
    expect(made.exitCode).toBe(0)
    const app = await phoneApp(auth, { casa: 'sim' })
    const html = await (await app.open(cookie))!.text()
    expect(html).toContain('Casa do Bruno')
    expect(html).toContain('Casa da Praia')
    // None of them comes chosen.
    expect(html.match(/<option[^>]*selected[^>]*>[^<]*/gu)).toEqual([
      expect.stringMatching(/Escolha uma Casa$/u),
    ])
    for (const casa of [undefined, '', 'casa-de-outra'])
      expect(
        (await app.confirm(cookie, 'bruno', ORIGIN, casa))!.headers.get(
          'location',
        ),
      ).toBe(app.address)
    const { household } = await traded(
      app.trade(
        codeOf(await app.confirm(cookie, 'bruno', ORIGIN, 'casa-da-praia')),
      ),
    )
    expect(household!.deviceToken).toMatch(/^casa-da-praia\./)
    expect(await devices('casa-da-praia')).toHaveLength(1)
  })

  it('one tap, one Casa: with none she enters with her Conta alone', async () => {
    const { auth, engine, cookie } = await inHerCasa()
    const left = await engine.run(deleteHousehold({ household: HOME }), {
      owner: 'bruno',
    })
    expect(left.exitCode).toBe(0)
    const app = await phoneApp(auth, { casa: 'sim' })
    expect(await (await app.open(cookie))!.text()).not.toContain('name="casa"')
    const tokens = await traded(app.trade(codeOf(await app.confirm(cookie))))
    expect(tokens).not.toHaveProperty('household')
  })

  it('one tap, one Casa: a phone already in one asks for none, and is given none', async () => {
    const { auth, cookie, devices } = await inHerCasa()
    const before = (await devices()).length
    const app = await phoneApp(auth)
    expect(await (await app.open(cookie))!.text()).not.toContain(
      'Casa do Bruno',
    )
    const tokens = await traded(
      app.trade(codeOf(await app.confirm(cookie, 'bruno', ORIGIN, HOME))),
    )
    expect(tokens).not.toHaveProperty('household')
    expect(await devices()).toHaveLength(before)
  })

  it('one tap, one Casa: out of it before the return, she is in with her Conta and the phone in no Casa', async () => {
    const { auth, engine, cookie } = await inHerCasa()
    const app = await phoneApp(auth, { casa: 'sim' })
    const code = codeOf(await app.confirm(cookie, 'bruno', ORIGIN, HOME))
    const added = await engine.run(
      addHouseholdMember({ household: HOME, person: 'vera' }),
      { owner: 'bruno' },
    )
    expect(added.exitCode).toBe(0)
    const out = await engine.run(
      removeHouseholdMember({ household: HOME, person: 'bruno' }),
      { owner: 'bruno' },
    )
    expect(out.exitCode).toBe(0)
    const tokens = await traded(app.trade(code))
    expect(tokens.household).toBeNull()
    expect(tokens.access_token).toBeTruthy()

    // And before her tap: the page comes again, without that Casa.
    expect(
      (await app.confirm(cookie, 'bruno', ORIGIN, HOME))!.headers.get(
        'location',
      ),
    ).toBe(app.address)
  })

  it('one tap, one Casa: a refused trade connects no phone', async () => {
    const { auth, cookie, devices } = await inHerCasa()
    const before = (await devices()).length
    const app = await phoneApp(auth, { casa: 'sim' })
    const other = await phoneApp(auth, { casa: 'sim' })
    const fresh = async () =>
      codeOf(await app.confirm(cookie, 'bruno', ORIGIN, HOME))
    const wrong = await app.trade(await fresh(), {
      code_verifier: other.verifier,
    })
    expect(wrong!.status).toBe(400)
    expect((await other.trade(await fresh()))!.status).toBe(400)
    expect(await devices()).toHaveLength(before)
    const code = await fresh()
    await traded(app.trade(code))
    expect((await app.trade(code))!.status).toBe(400)
    expect(await devices()).toHaveLength(before + 1)
  })

  /** The phone's "Usar um código" (#3985): the code it shows, and what it asks with it. */
  async function phoneCode(auth: Auth, asked: Record<string, string> = {}) {
    const send = (path: string, init: RequestInit = {}) =>
      auth.oauth!.handle(new Request(`${ORIGIN}${path}`, init))
    const DEVICE = 'urn:ietf:params:oauth:grant-type:device_code'
    const registered = await send('/oauth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Finder no celular',
        grant_types: [DEVICE, 'refresh_token'],
      }),
    })
    const { client_id } = (await registered!.json()) as { client_id: string }
    const started = await send(
      '/oauth/device_authorization',
      formPost({ client_id, scope: 'finder', ...asked }),
    )
    const code = (await started!.json()) as Record<string, string>
    const address = `/oauth/device?user_code=${code.user_code}`
    return {
      address,
      open: (cookie = '') => send(address, { headers: { cookie } }),
      confirm: (
        cookie: string,
        fields: Record<string, string> = {},
        origin = ORIGIN,
      ) =>
        send(
          '/oauth/device',
          formPost(
            { user_code: code.user_code!, pessoa: 'bruno', ...fields },
            { cookie, origin },
          ),
        ),
      trade: () =>
        send(
          '/oauth/token',
          formPost(
            { grant_type: DEVICE, device_code: code.device_code!, client_id },
            { 'x-finder-installation': PHONE },
          ),
        ),
    }
  }

  it('the code connects the Casa too (#3985): one confirmation, and the trade brings the access of this phone', async () => {
    const { auth, cookie, devices, googleReturn } = await inHerCasa()
    const before = (await devices()).length
    const phone = await phoneCode(auth, { casa: 'sim' })
    // Nobody signed in: the login, with no Casa said to anyone.
    const out = (await phone.open())!
    expect(out.status).toBe(303)
    expect(out.headers.get('location')).toContain('google.test')
    const back = await googleReturn(out)
    expect(back!.headers.get('location')).toBe(phone.address)

    const html = await (await phone.open(cookie))!.text()
    expect(html).toContain('Casa do Bruno')
    expect(html).toContain(phone.address.slice(-9))
    const connected = await phone.confirm(cookie, { casa: HOME })
    expect(await connected!.text()).toContain('como bruno')
    expect(await devices()).toHaveLength(before)

    const { household, person } = await traded(phone.trade())
    expect(person).toBe('bruno')
    expect(household!.deviceToken).toMatch(/^casa-do-bruno\./)
    expect((await devices()).map((d) => d.id)).toContain(household!.id)
    expect((await phone.trade())!.status).toBe(400)
    expect(await devices()).toHaveLength(before + 1)
  })

  it('the code connects the Casa too: only she lets it in, from this site, with a Casa of hers', async () => {
    const { auth, cookie } = await inHerCasa()
    const phone = await phoneCode(auth, { casa: 'sim' })
    const casa = HOME
    expect(
      (await phone.confirm(cookie, { casa }, 'https://evil.example'))!.status,
    ).toBe(403)
    for (const [signed, fields] of [
      ['', { casa }],
      [cookie, { casa, pessoa: 'ana' }],
      [cookie, {}],
      [cookie, { casa: 'casa-de-outra' }],
    ] as const)
      expect(
        (await phone.confirm(signed, fields))!.headers.get('location'),
      ).toBe(phone.address)
    // It still waits, for her.
    expect((await phone.trade())!.status).toBe(400)
    expect((await phone.confirm(cookie, { casa }))!.status).toBe(200)
  })

  it('the code connects the Casa too: out of it before the trade, she is in with her Conta alone', async () => {
    const { auth, engine, cookie } = await inHerCasa()
    const phone = await phoneCode(auth, { casa: 'sim' })
    await phone.confirm(cookie, { casa: HOME })
    const left = await engine.run(deleteHousehold({ household: HOME }), {
      owner: 'bruno',
    })
    expect(left.exitCode).toBe(0)
    expect((await traded(phone.trade())).household).toBeNull()

    // And with no Casa at all, the page speaks of none.
    const alone = await phoneCode(auth, { casa: 'sim' })
    expect(await (await alone.open(cookie))!.text()).not.toContain(
      'name="casa"',
    )
    await alone.confirm(cookie)
    expect(await traded(alone.trade())).not.toHaveProperty('household')
  })

  it('the code of a phone in a Casa, or of any other app, asks no other login, and speaks of no Casa (#4069)', async () => {
    const { auth, cookie } = await inHerCasa()
    const phone = await phoneCode(auth)
    const html = await (await phone.open(cookie))!.text()
    expect(html).toContain('@bruno')
    expect(html).not.toContain('Casa do Bruno')
    // A Casa sent anyway is not taken.
    expect((await phone.confirm(cookie, { casa: HOME }))!.status).toBe(200)
    expect(await traded(phone.trade())).not.toHaveProperty('household')
  })

  describe('the sign-up step (#2534)', () => {
    it('sends a new login to the step, and lets her in once she gives it', async () => {
      const { request, googleReturn, session, owner, auth, login, engine } =
        setup({ step: true })
      const start = (await request('/auth/google?voltar=/filme/tt0000001'))!
      const back = (await googleReturn(start))!
      expect(back.headers.get('location')).toBe(
        '/aceite?voltar=%2Ffilme%2Ftt0000001',
      )
      const cookie = session(back)!
      expect(await owner(cookie)).toBeNull()
      const asHer = new Request(ORIGIN, { headers: { cookie } })
      expect(await auth.pendingConsent(asHer)).toMatchObject({
        person: 'bruno',
        missing: ['adult', 'terms', 'visibility'],
      })

      const all = `adulto=sim&aceito=sim&termos=${TERMS.version}&perfil=privado&voltar=%2Ffilme%2Ftt0000001`
      expect(
        (await accept(request, cookie, all, 'https://evil.test'))!.status,
      ).toBe(403)
      expect(
        (await accept(
          request,
          cookie,
          `adulto=sim&termos=${TERMS.version}&perfil=publico&voltar=%2Ffilme%2Ftt0000001`,
        ))!.headers.get('location'),
      ).toBe('/aceite?voltar=%2Ffilme%2Ftt0000001&recusa=faltou')
      // Nothing chosen for her: no Visibilidade, no step.
      expect(
        (await accept(
          request,
          cookie,
          `adulto=sim&aceito=sim&termos=${TERMS.version}&voltar=%2Ffilme%2Ftt0000001`,
        ))!.headers.get('location'),
      ).toBe('/aceite?voltar=%2Ffilme%2Ftt0000001&recusa=faltou')
      expect(await owner(cookie)).toBeNull()

      expect(
        (await accept(request, cookie, all))!.headers.get('location'),
      ).toBe('/filme/tt0000001')
      expect(await owner(cookie)).toMatchObject({ person: 'bruno' })
      expect(await auth.pendingConsent(asHer)).toBeNull()
      // "Perfil privado" closed the Perfil and the Histórico.
      expect(await profileOf(engine, 'bruno')).toEqual({
        public: false,
        showHistory: false,
      })
      // Her next login goes straight in.
      expect((await login())!.headers.get('location')).toBe('/')
    })

    it('refuses the MCP connector until she gives the step on the site', async () => {
      const { connectorCode } = setup({ step: true })
      expect(await connectorCode()).toEqual({ error: 'access_denied' })
    })
  })

  describe('the Visibilidade of the sign-up step (#2535)', () => {
    it('asks a Conta of before the Visibilidade only it, and keeps her age and Termos', async () => {
      const usersDb = join(tempFolder('users'), 'u.sqlite')
      const { request, session, owner, auth, login, engine } = setup({
        step: true,
        usersDb,
      })
      const cookie = session((await login())!)!
      const all = `adulto=sim&aceito=sim&termos=${TERMS.version}&perfil=privado`
      expect(
        (await accept(request, cookie, all))!.headers.get('location'),
      ).toBe('/')
      // As a Conta that gave the step before #2535.
      const db = new DatabaseSync(usersDb)
      db.prepare('UPDATE accounts SET visibility_on = NULL').run()
      db.close()
      const asHer = new Request(ORIGIN, { headers: { cookie } })
      expect(await auth.pendingConsent(asHer)).toMatchObject({
        missing: ['visibility'],
      })

      // The page asks only the choice: nothing else is posted.
      expect(
        (await accept(request, cookie, 'perfil=publico'))!.headers.get(
          'location',
        ),
      ).toBe('/')
      expect(await owner(cookie)).toMatchObject({ person: 'bruno' })
      expect(await profileOf(engine, 'bruno')).toEqual({
        public: true,
        showHistory: true,
      })
    })
  })

  describe('the sign-up step and her data rights (LGPD art. 18)', () => {
    it('finds her Conta before she gives the step only for her rights', async () => {
      const { login, session, auth } = setup({ step: true })
      const cookie = session((await login())!)!
      const headers = { cookie }
      const asHer = new Request(ORIGIN, { headers })
      expect(await auth.current(asHer)).toBeNull()
      expect(await auth.rightsHolder(asHer)).toMatchObject({ person: 'bruno' })
    })
  })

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
      setIdentity({
        email: 'bruno@example.org',
        email_verified: true,
        sub: 'b',
      })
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
      expect(response.headers.get('location')).toBe(
        '/entrar?recusa=reivindicar',
      )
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
      const members = '/casas/casa-do-bruno#membros'
      expect(await back(members)).toBe(members)
      for (const forged of [
        '/casas/../operacoes#membros',
        '/casas/sala/acao#membros',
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
        const back = await googleReturn(
          (await request('/auth/google'))!,
          '',
          ip,
        )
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

  describe('the sign-ups’ IP summaries, swept (#2531)', () => {
    it('sweeps nothing, and makes no database, before the first login (#2531)', () => {
      const missing = join(tempFolder('auth'), 'not-yet', 'auth.sqlite')
      const { engine } = setup()
      const fresh = new Auth({
        databasePath: missing,
        accounts: consentingAccounts(engine),
      })
      expect(() => fresh.sweepSignUps()).not.toThrow()
      expect(existsSync(missing)).toBe(false)
    })

    it('keeps no IP summary past its hour, with no sign-up to clear it (#2531)', async () => {
      let now = Date.UTC(2026, 10, 20, 12)
      const { auth, googleReturn, request, databasePath, setIdentity } = setup({
        now: () => now,
      })
      setIdentity({ email: 'nova@example.org', email_verified: true })
      await googleReturn((await request('/auth/google'))!, '', '203.0.113.7')
      const summaries = () => {
        const db = openAuthDatabase(databasePath)
        try {
          return db.prepare('SELECT COUNT(*) AS n FROM sign_ups').get()?.n
        } finally {
          db.close()
        }
      }
      expect(summaries()).toBe(1)
      now += 59 * 60 * 1000
      auth.sweepSignUps()
      expect(summaries()).toBe(1)
      now += 60 * 1000
      auth.sweepSignUps()
      expect(summaries()).toBe(0)
    })
  })

  describe('the MCP connector’s login, sign-ups by IP (#527)', () => {
    it('counts its new accounts with the web’s, and refuses one past the limit', async () => {
      const { request, googleReturn, connectorCode, setIdentity } = setup()
      const ip = '203.0.113.7'
      const web = async (name: string) => {
        setIdentity({ email: `${name}@example.org`, email_verified: true })
        const back = await googleReturn(
          (await request('/auth/google'))!,
          '',
          ip,
        )
        return back!.headers.get('location')
      }
      const mcp = (name: string) => {
        setIdentity({ email: `${name}@example.org`, email_verified: true })
        return connectorCode(ip)
      }
      for (let n = 1; n <= 10; n++) expect(await web(`w${n}`)).toBe('/')
      for (let n = 1; n <= 10; n++)
        expect((await mcp(`m${n}`)).code).toBeTruthy()

      expect(await web('w11')).toBe('/entrar?recusa=muitas-contas')
      expect(await mcp('m11')).toEqual({ error: 'access_denied' })
      // An account that exists still connects.
      expect((await mcp('w1')).code).toBeTruthy()
    })
  })

  describe('the Google login, refusing', () => {
    it('refuses an email Google has not verified', async () => {
      const lines = outsideLog()
      const { login, setIdentity } = setup()
      setIdentity({ email: 'bruno@example.org', email_verified: false })
      expect((await login())!.headers.get('location')).toBe(
        '/entrar?recusa=google',
      )
      expect(lines()).toEqual(['outside: google identity: empty'])
    })

    it("refuses an identity without Google's id", async () => {
      const { login, setIdentity } = setup()
      setIdentity({ email: 'bruno@example.org', email_verified: true, sub: '' })
      expect((await login())!.headers.get('location')).toBe(
        '/entrar?recusa=google',
      )
    })

    it('says Google failed when it does not answer', async () => {
      const lines = outsideLog()
      const { login, setIdentity } = setup()
      setIdentity('down')
      expect((await login())!.headers.get('location')).toBe(
        '/entrar?recusa=google',
      )
      expect(lines()).toEqual(['outside: google token: failed'])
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
      expect(otherBrowser!.headers.get('location')).toBe(
        '/entrar?recusa=expirou',
      )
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
        (await request('/auth/callback?state=s&code=c'))!.headers.get(
          'location',
        ),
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
        databasePath: join(tempFolder('auth'), 'auth.sqlite'),
        accounts: consentingAccounts(engineOver(FIXTURE)),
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
        databasePath: join(tempFolder('auth'), 'auth.sqlite'),
        accounts: consentingAccounts(engineOver(FIXTURE)),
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
      AUTH_DATABASE_PATH: join(tempFolder('auth'), 'auth.sqlite'),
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
    const directory = dirname(databasePath)
    const moved = tempFolder('auth-moved')
    // Windows locks the open SQLite file. Move its junction while keeping the cached handle alive.
    if (process.platform === 'win32') {
      renameSync(directory, join(moved, 'original'))
      symlinkSync(join(moved, 'original'), directory, 'junction')
    }
    const cookie = session((await login())!)
    expect((await owner(cookie))?.person).toBe('bruno')
    renameSync(directory, join(moved, 'old'))
    mkdirSync(directory)
    expect(await owner(cookie)).toBeNull()
  })
})

describe('owners', () => {
  // The Link de reivindicação through the app (#521): the keeper's form makes
  // the signed link, the public page reads it, and the Google login that
  // starts from it gives the Pessoa to the account that signs in.

  const ORIGIN = 'http://localhost:3000'
  const VERA = {
    person: 'vera',
    name: 'Vera',
    email: 'vera@example.org',
    admin: false,
  }

  /** A Google that checks the PKCE verifier and says who signs in. */
  function fakeGoogle() {
    let who = { sub: 'g-teo', email: 'teo@example.org' }
    const challenges = new Map<string, string>()
    const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : input.toString()
      if (!url.endsWith('/token'))
        return Response.json({ ...who, email_verified: true })
      const form = new URLSearchParams(init?.body as URLSearchParams)
      const challenge = createHash('sha256')
        .update(form.get('code_verifier') ?? '')
        .digest('base64url')
      return challenges.get(form.get('code') ?? '') === challenge
        ? Response.json({ access_token: 'token' })
        : Response.json({ error: 'invalid_grant' }, { status: 400 })
    }) as typeof globalThis.fetch
    return { fetch, challenges, as: (next: typeof who) => (who = next) }
  }

  async function claimSetup(fixture: Fixture, answer?: ClaimByLink) {
    onTestFinished(closeAuthDatabases)
    const base = makeEngine(fixture.vars)
    onTestFinished(() => base.dispose())
    const database = join(fixture.root, 'auth.sqlite')
    const vera = await fixture.ok(
      signedUp({ sub: 'g-vera', email: 'vera@example.org', name: null }),
    )
    if (vera.kind !== 'account') throw new Error('no account')
    // Vera's requests run as her Conta, as the app's engine does.
    const asVera: Engine = {
      run: (effect, options) =>
        base.run(effect, { account: vera.account, ...options }),
      dispose: base.dispose,
    }
    const google = fakeGoogle()
    const auth = new Auth({
      origin: ORIGIN,
      clientId: 'client',
      clientSecret: 'secret',
      databasePath: database,
      accounts: consentingAccounts(base),
      claims: answer
        ? { claim: async () => answer }
        : claimsFromEngine(base, database),
      endpoints: {
        authorize: 'https://google.test/authorize',
        token: 'https://google.test/token',
        userinfo: 'https://google.test/userinfo',
      },
      fetch: google.fetch,
    })
    const request = (path: string, init: RequestInit = {}) =>
      auth.handle(new Request(`${ORIGIN}${path}`, init))
    /** The keeper's form, as Vera. */
    const keeper = async (acao: string) => {
      const form = new URLSearchParams()
      form.set('acao', acao)
      const response = await claimKeeperAction(
        command(claimKeeperActionInput, {
          headers: { origin: ORIGIN },
          fields: form,
        }),
        'teo',
        VERA,
        asVera,
        { origin: ORIGIN, database },
      )
      return new URL(response.to!, ORIGIN)
    }
    /** Opens the link's Google login and comes back from Google. */
    const claim = async (chave: string) => {
      const start = (await request(`/auth/google?reivindicar=${chave}`))!
      const target = new URL(start.headers.get('location')!)
      const browser = start.headers.get('set-cookie')!.split(';')[0]!
      google.challenges.set('code', target.searchParams.get('code_challenge')!)
      const state = target.searchParams.get('state')!
      return (await request(`/auth/callback?state=${state}&code=code`, {
        headers: { cookie: browser },
      }))!
    }
    return { fixture, base, asVera, auth, database, google, keeper, claim }
  }

  test('a keeper makes the link, a new account opens it and becomes Teo', async () => {
    const { auth, base, asVera, database, keeper, claim } =
      await claimSetup(OwnersuseFixture())

    const made = await keeper('criar')
    const chave = made.searchParams.get('chave')!
    expect(made.pathname).toBe('/pessoas/teo/entregar')
    expect(made.searchParams.get('feito')).toBe('criado')
    expect(await claimPage(chave, base, database)).toEqual({
      status: 'valid',
      person: 'teo',
      name: 'Teo',
    })
    const page = await claimKeeperPage('teo', asVera, { chave, origin: ORIGIN })
    expect(page).toMatchObject({
      name: 'Teo',
      state: { claimable: true, live: { expiresOn: '2026-11-27' } },
      address: `${ORIGIN}/reivindicar?chave=${chave}`,
    })

    const back = await claim(chave)
    expect(back.headers.get('location')).toBe('/meu-gosto?reivindicada=1')
    const session = back.headers.get('set-cookie')!.split(';')[0]!
    const asTeo = () =>
      new Request(`${ORIGIN}/`, { headers: { cookie: session } })
    // Her new Conta gives the sign-up step first (#2534).
    expect(await auth.current(asTeo())).toBeNull()
    expect(await auth.pendingConsent(asTeo())).toMatchObject({ person: 'teo' })
    const accepted = await auth.handle(
      new Request(`${ORIGIN}/auth/aceite`, {
        method: 'POST',
        headers: {
          cookie: session,
          origin: ORIGIN,
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: `adulto=sim&aceito=sim&termos=${TERMS.version}&perfil=publico`,
      }),
    )
    expect(accepted!.headers.get('location')).toBe('/')
    const owner = await auth.current(asTeo())
    expect(owner).toMatchObject({ person: 'teo', email: 'teo@example.org' })

    // Used: the link's page says so.
    expect(await claimPage(chave, base, database)).toEqual({ status: 'used' })
    expect((await claim(chave)).headers.get('location')).toBe(
      `/reivindicar?chave=${chave}`,
    )
  })

  test('an account whose Pessoa has Notas is sent back with the reason', async () => {
    const { fixture, google, keeper, claim } =
      await claimSetup(OwnersuseFixture())
    await fixture.ok(
      signedUp({ sub: 'g-bruno', email: 'bruno@example.org', name: null }),
    )
    const chave = (await keeper('criar')).searchParams.get('chave')!

    google.as({ sub: 'g-bruno', email: 'bruno@example.org' })

    expect((await claim(chave)).headers.get('location')).toBe(
      `/reivindicar?chave=${chave}&recusa=notas`,
    )
  })

  test('a claim that crossed another of the same account says to try again', async () => {
    const { keeper, claim } = await claimSetup(OwnersuseFixture(), {
      kind: 'refused',
      reason: 'changed',
    })
    const chave = (await keeper('criar')).searchParams.get('chave')!

    expect((await claim(chave)).headers.get('location')).toBe(
      `/reivindicar?chave=${chave}&recusa=mudou`,
    )
  })

  test('a revoked link and a forged key give no Pessoa', async () => {
    const { base, database, keeper } = await claimSetup(OwnersuseFixture())
    const chave = (await keeper('criar')).searchParams.get('chave')!

    const revoked = await keeper('revogar')

    expect(revoked.searchParams.get('feito')).toBe('revogado')
    expect(await claimPage(chave, base, database)).toEqual({
      status: 'revoked',
    })
    const forged = `${chave.slice(0, 44)}${'A'.repeat(43)}`
    expect(await claimPage(forged, base, database)).toEqual({
      status: 'unknown',
    })
    expect(await claimPage(undefined, base, database)).toEqual({
      status: 'unknown',
    })
    expect((await keeper('outra')).searchParams.get('erro')).toBe('pedido')
  })

  test('a Dono gets no link: she enters with her own account', async () => {
    const { asVera, database } = await claimSetup(OwnersuseFixture())
    const form = new URLSearchParams()
    form.set('acao', 'criar')

    const response = await claimKeeperAction(
      command(claimKeeperActionInput, {
        headers: { origin: ORIGIN },
        fields: form,
      }),
      'bruno',
      VERA,
      asVera,
      { origin: ORIGIN, database },
    )

    expect(response.to).toBe('/pessoas/bruno/entregar?erro=dono')
    expect(await claimKeeperPage('nobody', asVera)).toBe('unknown')
  })

  const engines: Engine[] = []
  afterAll(() => Promise.all(engines.map((engine) => engine.dispose())))

  /** The Donos the engine finds with `root` as filmes-dados. */
  function ownersOver(root: string) {
    const engine = makeEngine({
      FILMES_CONFIG: join(import.meta.dirname, '../../../config'),
      FILMES_DADOS: root,
      FILMES_LOCAL: join(tmpdir(), 'filmes-no-local.toml'),
    })
    engines.push(engine)
    const people = peopleDirectory(engine)
    return { ownerByEmail: (email: string) => people.byEmail(email, true) }
  }

  function repo(folder: string, people: Record<string, string>) {
    const root = tempFolder('data')
    mkdirSync(join(root, folder))
    for (const [slug, text] of Object.entries(people))
      writeFileSync(
        join(root, folder, slug.includes('.') ? slug : `${slug}.md`),
        text,
      )
    return ownersOver(root)
  }

  describe('the Donos in filmes-dados', () => {
    it('reads the Pessoa files of people/', async () => {
      const owners = repo('people', {
        ygor: '---\nname: Ygor\nowner: true\nemail: Ygor@Example.org\nadmin: true\n---\nbody\n',
        ana: '---\nname: Ana\nowner: true\nemail: ana@example.org\n---\n',
      })
      expect(await owners.ownerByEmail(' ygor@example.ORG ')).toEqual({
        person: 'ygor',
        name: 'Ygor',
        email: 'ygor@example.org',
        admin: true,
      })
      expect(await owners.ownerByEmail('ana@example.org')).toMatchObject({
        person: 'ana',
        name: 'Ana',
        admin: false,
      })
    })

    it('reads no Portuguese folder: filmes-dados is English since the cutover', async () => {
      const owners = repo('pessoas', {
        ygor: '---\nnome: Ygor\ndono: true\nemail: ygor@example.org\n---\n',
      })
      expect(await owners.ownerByEmail('ygor@example.org')).toBeNull()
    })
  })

  describe('the Donos in filmes-dados that do not count', () => {
    it('needs an email with an @, and owner: true as YAML 1.1 reads it', async () => {
      const owners = repo('people', {
        ana: '---\nname: Ana\nowner: yes\nemail: ana@example.org\n---\n',
        bia: '---\nname: Bia\nowner: true\nemail: bia\n---\n',
        caio: '---\nname: Caio\nemail: caio@example.org\n---\n',
      })
      expect((await owners.ownerByEmail('ana@example.org'))?.person).toBe('ana')
      expect(await owners.ownerByEmail('bia')).toBeNull()
      expect(await owners.ownerByEmail('caio@example.org')).toBeNull()
    })

    it('finds no one when the data repo has no Pessoas folder', async () => {
      const root = tempFolder('data')
      expect(await ownersOver(root).ownerByEmail('a@example.org')).toBeNull()
    })
  })

  describe('the accounts, when the engine cannot answer', () => {
    it('lets no one in and keeps no account (#497)', async () => {
      // users.sqlite cannot be opened, so every account question fails.
      const engine = makeEngine({
        FILMES_CONFIG: join(import.meta.dirname, '../../../config'),
        FILMES_DADOS: tempFolder('data'),
        FILMES_USERS_DB: join(tmpdir(), 'no-such-folder-497', 'users.sqlite'),
        FILMES_LOCAL: join(tmpdir(), 'filmes-no-local.toml'),
      })
      engines.push(engine)
      const accounts = consentingAccounts(engine)
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      try {
        expect(
          await accounts.signIn({
            sub: 's',
            email: 'a@example.org',
            name: 'A',
          }),
        ).toBeNull()
        expect(await accounts.login('any')).toBeNull()
        expect(await accounts.idByEmail('a@example.org')).toBeNull()
        expect(error).toHaveBeenCalledWith(
          expect.stringMatching(/^engine: account: /),
        )
      } finally {
        error.mockRestore()
      }
    })
  })

  describe('requestMemo', () => {
    it('works a key out once per request, and again in the next one', () => {
      let runs = 0
      const owner = () => requestMemo('owner', () => ++runs)
      expect(withRequestScope(() => [owner(), owner(), owner()])).toEqual([
        1, 1, 1,
      ])
      expect(withRequestScope(owner)).toBe(2)
    })

    it('computes every time outside a request', () => {
      let runs = 0
      requestMemo('owner', () => ++runs)
      requestMemo('owner', () => ++runs)
      expect(runs).toBe(2)
    })
  })
})

describe('attempt-limit', () => {
  const MINUTE = 60_000
  const limit = () => attemptLimit({ max: 5, windowMs: MINUTE, waitMs: MINUTE })

  test('five wrong attempts in a minute make the client wait a minute', () => {
    const brake = limit()
    for (let s = 0; s < 4; s++) brake.wrong('a', s * 1000)
    expect(brake.waiting('a', 4000)).toBe(false)
    brake.wrong('a', 4000)

    expect(brake.waiting('a', 5000)).toBe(true)
    expect(brake.waiting('b', 5000)).toBe(false)
    expect(brake.waiting('a', 4000 + MINUTE - 1)).toBe(true)
    expect(brake.waiting('a', 4000 + MINUTE)).toBe(false)
    expect(brake.waitLeft('a', 5000)).toBe(MINUTE - 1000)
    expect(brake.waitLeft('a', 4000 + MINUTE)).toBe(0)
  })

  test('wrong attempts spread over more than a minute never make it wait', () => {
    const brake = limit()
    for (let n = 0; n < 10; n++) {
      brake.wrong('a', n * 15_000)
      expect(brake.waiting('a', n * 15_000)).toBe(false)
    }
  })

  function setup(response: () => Response | Promise<Response>) {
    const lines: string[] = []
    let clock = 1000
    const fetch = withRequestLog(async () => response(), {
      write: (line) => lines.push(line),
      now: () => (clock += 12),
    })
    return { fetch, lines }
  }

  describe("the server's log of each request", () => {
    test('keeps only method, path, status and time', async () => {
      const { fetch, lines } = setup(() => new Response('ok', { status: 200 }))

      await fetch(
        new Request(
          'https://cinema.temestudo.cloud/oauth/callback?code=s3cr3t&state=xyz#top',
        ),
      )

      expect(lines).toEqual(['GET /oauth/callback 200 12ms'])
      expect(lines.join('\n')).not.toMatch(/s3cr3t|xyz|[?&=#]/)
    })

    // The proxy received it 2 s before: the thread was held until now.
    const HELD = 't=1795219200.000'
    const NOW = 1_795_219_202_000

    test('with the thread held 2 s, the line and the answer say the wait and the request’s own time (#5288)', async () => {
      const lines: string[] = []
      let clock = 1000
      const fetch = withRequestLog(
        async (request) =>
          withRequestScope(
            () =>
              withServerTiming(
                new Response('ok'),
                [],
                12,
                requestServerWaitMs(),
              ),
            'GET /casas',
            undefined,
            serverWaitMs(request, () => NOW),
          ),
        {
          write: (line) => lines.push(line),
          now: () => (clock += 12),
          wallClock: () => NOW,
        },
      )
      const response = await fetch(
        new Request('https://cinema.temestudo.cloud/casas?x=1', {
          headers: { 'x-request-start': HELD },
        }),
      )
      expect(lines).toEqual(['GET /casas 200 12ms serverWait 2000ms'])
      expect(response.headers.get('Server-Timing')).toBe(
        'serverWait;dur=2000, server;dur=12',
      )
    })

    test.each([
      null,
      '',
      'abc',
      '1795219200.000',
      't=1795219200',
      't=1795219200.000, t=1795219201.000',
      't=-1795219200.000',
      't=NaN',
      // Ahead of our clock, and longer than the proxy waits for an answer.
      't=1795219203.000',
      't=1795218000.000',
    ])('a start that our proxy cannot have written is no wait: %s', (value) => {
      const headers = value === null ? undefined : { 'x-request-start': value }
      const request = new Request('https://cinema.temestudo.cloud/', {
        headers,
      })
      expect(serverWaitMs(request, () => NOW)).toBeUndefined()
    })

    test('leaves out the body, the cookies, the e-mail and the IP', async () => {
      const { fetch, lines } = setup(() => new Response('{}', { status: 201 }))

      await fetch(
        new Request('https://cinema.temestudo.cloud/_serverFn/abc?x=1', {
          method: 'POST',
          headers: {
            'x-forwarded-for': '203.0.113.7',
            cookie: 'session=abc',
          },
          body: JSON.stringify({ email: 'ana@example.com' }),
        }),
      )

      expect(lines).toEqual(['POST /_serverFn/abc 201 12ms'])
    })

    test('of how fast a page was, only a refusal has a line', async () => {
      const send = async (status: number, method = 'POST') => {
        const { fetch, lines } = setup(() => new Response(null, { status }))
        await fetch(
          new Request('https://cinema.temestudo.cloud/api/velocidade', {
            method,
          }),
        )
        return lines
      }

      expect(await send(204)).toEqual([])
      expect(await send(429)).toEqual(['POST /api/velocidade 429 12ms'])
      expect(await send(200, 'GET')).toEqual(['GET /api/velocidade 200 12ms'])
    })

    test('the response goes on as it came', async () => {
      const { fetch } = setup(
        () => new Response('ok', { headers: { 'content-type': 'text/html' } }),
      )

      const response = await fetch(
        new Request('https://cinema.temestudo.cloud/'),
      )

      expect(response.headers.get('content-type')).toBe('text/html')
      expect(await response.text()).toBe('ok')
    })

    test('a request that blows up on the server becomes a line with status 500', async () => {
      const { fetch, lines } = setup(() => {
        throw new Error('broke')
      })

      await expect(
        fetch(new Request('https://cinema.temestudo.cloud/x?y=1')),
      ).rejects.toThrow('broke')
      expect(lines).toEqual(['GET /x 500 12ms'])
    })
  })

  const ORIGIN = 'https://cinema.example'
  const from = (headers: Record<string, string>) =>
    new Request(`${ORIGIN}/participar/votos`, { method: 'POST', headers })

  describe('fromThisSite', () => {
    it("takes the link's no-referrer form, told apart by Sec-Fetch-Site", () => {
      expect(
        fromThisSite(
          from({ origin: 'null', 'sec-fetch-site': 'same-origin' }),
          ORIGIN,
        ),
      ).toBe(true)
      expect(
        fromThisSite(
          from({ origin: 'null', 'sec-fetch-site': 'cross-site' }),
          ORIGIN,
        ),
      ).toBe(false)
      expect(
        fromThisSite(
          from({ origin: ORIGIN, 'sec-fetch-site': 'same-site' }),
          ORIGIN,
        ),
      ).toBe(false)
    })

    it('falls back to the Origin without Fetch Metadata', () => {
      expect(fromThisSite(from({ origin: ORIGIN }), ORIGIN)).toBe(true)
      expect(fromThisSite(from({ origin: 'null' }), ORIGIN)).toBe(false)
      expect(
        fromThisSite(from({ origin: 'https://elsewhere.example' }), ORIGIN),
      ).toBe(false)
      expect(fromThisSite(from({}), ORIGIN)).toBe(false)
      expect(fromThisSite(from({ origin: ORIGIN }), undefined)).toBe(false)
    })
  })

  // Each engine call of a request, timed into its `Server-Timing` and, over
  // 500 ms, into the log (#888), on the real engine fixture.

  /** A clock that moves `steps` milliseconds at each read. */
  const clock = (...steps: number[]) => {
    let at = 0
    let i = 0
    return () => (at += steps[i++ % steps.length] ?? 0)
  }

  describe('timedEngine', () => {
    it('keeps each call in the request, named by its caller, and logs the slow one', async () => {
      const fixture = useFixture()
      const base = makeEngine(fixture.vars)
      const lines: string[] = []
      // Each call starts at one read of the clock and ends at the next: the
      // first takes 20 ms, the second 700.
      const engine = timedEngine(base, {
        now: clock(0, 20, 0, 700),
        // Read as each call starts and, for the slow one, as it ends.
        cpu: clock(0, 5, 90),
        // The machine's own disk reads and preemptions would join the line.
        stops: () => ({ diskMb: 0, preempted: 0 }),
        write: (line) => lines.push(line),
      })
      try {
        const timings = await withRequestScope(async () => {
          async function listThePeople() {
            return engine.run(readPeople)
          }
          expect((await listThePeople()).exitCode).toBe(0)
          expect((await listThePeople()).exitCode).toBe(0)
          return requestTimings()
        }, 'GET /pessoas')
        expect(timings).toEqual([
          { name: 'listThePeople', ms: 20 },
          { name: 'listThePeople', ms: 700 },
        ])
        expect(lines).toEqual([
          'engine: slow listThePeople 700ms (GET /pessoas): cpu 90ms',
        ])
      } finally {
        await base.dispose()
      }
    })

    it('logs the stages of a new Session and of its preparation, without whose it is', async () => {
      const fixture = useFixture()
      const base = makeEngine(fixture.vars)
      const lines: string[] = []
      const engine = timedEngine(base, {
        now: () => 0,
        write: (line) => lines.push(line),
      })
      const request = { attendees: ['bruno', 'iara'], request: 'algo leve' }
      try {
        await engine.run(prepareSession(request), { owner: 'bruno' })
        await engine.run(recommendSession(request), { owner: 'bruno' })
        await engine.run(readPeople)
      } finally {
        await base.dispose()
      }
      expect(lines.map((line) => line.replace(/\d+ms/g, 'Nms'))).toEqual([
        'engine: prepare computed ok Nms: request Nms, sharing Nms, candidates Nms, signals Nms, order Nms, wording Nms, rest Nms; 0 source asks',
        'engine: open reused ok Nms: request Nms, trakt Nms, sharing Nms, writing Nms, rest Nms; 0 source asks',
      ])
    })
  })

  describe('watchThread', () => {
    /** The watch over a clock the test moves; `look` is its timer going off. */
    function watched() {
      let at = 0
      let cpu = 0
      let stops = { diskMb: 0, preempted: 0 }
      const lines: string[] = []
      const { look, stop } = watchThread({
        now: () => at,
        cpu: () => cpu,
        stops: () => stops,
        write: (line) => lines.push(line),
      })
      onTestFinished(stop)
      const pass = (ms: number, worked = ms) => {
        at += ms
        cpu += worked
      }
      const stopped = (diskMb: number, preempted: number) => {
        stops = {
          diskMb: stops.diskMb + diskMb,
          preempted: stops.preempted + preempted,
        }
      }
      return {
        look,
        pass,
        stopped,
        lines,
        now: () => at,
        cpu: () => cpu,
        stops: () => stops,
      }
    }

    it('says how long the thread was held and which engine calls ran, by the one that ran longest in it', async () => {
      const { look, pass, lines, now } = watched()
      const held = Promise.withResolvers<void>()
      const base = {
        run: () => held.promise,
        dispose: async () => {},
      } as unknown as Engine
      const engine = timedEngine(base, { now, write: () => {} })
      const catalogMatch = async () => engine.run(readPeople)
      const similarCards = async () => engine.run(readPeople)
      await withRequestScope(async () => {
        const first = catalogMatch()
        pass(100)
        look()
        pass(1500)
        const second = similarCards()
        pass(600)
        held.resolve()
        await Promise.all([first, second])
      }, 'GET /pessoas/ana')
      look()
      expect(lines).toEqual([
        'server: thread held 2000ms, cpu 2100ms, engine calls: catalogMatch, similarCards',
      ])
      // What ended before a hold is not in it.
      pass(100)
      look()
      pass(24_800, 3)
      look()
      expect(lines.slice(1)).toEqual([
        'server: thread held 24700ms, cpu 3ms, engine calls: none',
      ])
    })

    it('a slow call says the processor time, the time the thread was held and its longest parts (#5582)', async () => {
      const { look, pass, now, cpu, stops } = watched()
      const lines: string[] = []
      const base = {
        run: async (_: unknown, options: RunOptions) => {
          pass(110)
          look()
          pass(800, 700)
          look()
          options.onTiming?.('started', 100)
          options.onTiming?.('tiles', 600)
          options.onTiming?.('started', 90)
          // Still held as it ends.
          pass(400, 300)
        },
        dispose: async () => {},
      } as unknown as Engine
      const engine = timedEngine(base, {
        now,
        cpu,
        stops,
        write: (line) => lines.push(line),
      })
      const unfinished = async () => engine.run(readPeople)
      // A hold from before it is not in it.
      pass(5000)
      look()
      await withRequestScope(unfinished, 'GET /')
      expect(lines).toEqual([
        'engine: slow unfinished 1310ms (GET /): cpu 1110ms, held 1000ms; tiles 600ms, started 190ms',
      ])
    })

    it('tells a thread that waited for the disk from one whose processor others took (Falha 134)', async () => {
      const { look, pass, stopped, lines, now, cpu, stops } = watched()
      // Before the hold: not of it.
      stopped(300, 40)
      pass(100)
      look()
      pass(3100, 900)
      stopped(61.4, 3)
      look()
      pass(3100, 900)
      stopped(0, 812)
      look()
      expect(lines).toEqual([
        'server: thread held 3000ms, cpu 900ms, disk 61MB, preempted 3, engine calls: none',
        'server: thread held 3000ms, cpu 900ms, preempted 812, engine calls: none',
      ])

      const slow: string[] = []
      const base = {
        run: async () => {
          pass(700, 100)
          stopped(12, 0)
        },
        dispose: async () => {},
      } as unknown as Engine
      const engine = timedEngine(base, {
        now,
        cpu,
        stops,
        write: (line) => slow.push(line),
      })
      const explore = async () => engine.run(readPeople)
      await withRequestScope(explore, 'GET /explorar')
      expect(slow).toEqual([
        'engine: slow explore 700ms (GET /explorar): cpu 100ms, held 600ms, disk 12MB',
      ])
    })

    it('says nothing of a thread held for up to 1 s', () => {
      const { look, pass, lines } = watched()
      pass(1100)
      look()
      pass(100)
      look()
      expect(lines).toEqual([])
    })
  })

  describe('server timing parts and request boundaries', () => {
    it('keeps each part a call names, as the caller’s, after the call', async () => {
      const fixture = useFixture()
      const base = makeEngine(fixture.vars)
      const engine = timedEngine(base, { write: () => {} })
      try {
        const timings = await withRequestScope(async () => {
          async function statsPage() {
            return engine.run(personStats({ person: 'bruno', period: 'all' }))
          }
          expect((await statsPage()).exitCode).toBe(0)
          return requestTimings()
        }, 'GET /pessoas/bruno/estatisticas')
        expect(timings.map((t) => t.name)).toEqual([
          'statsPage.filmSet',
          'statsPage.totals',
          'statsPage.ratings',
          'statsPage.decades',
          'statsPage.calendar',
          'statsPage.genres',
          'statsPage.countries',
          'statsPage.languages',
          'statsPage.crew',
          'statsPage.mostWatchedFilms',
          'statsPage.crowd',
          'statsPage.progress',
          'statsPage.themes',
          'statsPage.shows',
          'statsPage',
        ])
        expect(timings.filter((t) => t.part === true)).toHaveLength(14)
      } finally {
        await base.dispose()
      }
    })

    it('keeps nothing outside a request', async () => {
      const fixture = useFixture()
      const base = makeEngine(fixture.vars)
      try {
        expect((await timedEngine(base).run(readPeople)).exitCode).toBe(0)
        expect(requestTimings()).toEqual([])
      } finally {
        await base.dispose()
      }
    })
  })

  describe('callerOf', () => {
    it('names the first frame after the wrapper, never a path', () => {
      const stack = [
        'Error: engine call',
        '    at timedEngineRun (/app/server/chunks/engine-Ab12.mjs:10:5)',
        '    at Object.options (/app/server/chunks/sessions-Cd34.mjs:200:9)',
        '    at async appRequestOptions (/app/server/x.mjs:1:1)',
      ].join('\n')
      expect(callerOf(stack)).toBe('options')
    })

    it('goes past an engine that only passes the call on', () => {
      const stack = [
        'Error: engine call',
        '    at timedEngineRun (/app/server/chunks/engine-Ab12.mjs:10:5)',
        '    at Object.run (/app/server/chunks/engine-Ab12.mjs:90:10)',
        '    at run (/app/server/chunks/engine-Ab12.mjs:70:10)',
        '    at namePageFor (/app/server/chunks/name-page-Cd34.mjs:8:9)',
      ].join('\n')
      expect(callerOf(stack)).toBe('namePageFor')
      expect(callerOf(stack.split('\n').slice(0, 3).join('\n'))).toBe('run')
    })

    it('names an anonymous caller by its file', () => {
      const stack = [
        'Error: engine call',
        '    at timedEngineRun (/app/a.mjs:1:1)',
        '    at /app/server/chunks/seed-grid.mjs:3:4',
      ].join('\n')
      expect(callerOf(stack)).toBe('seed-grid')
      expect(callerOf(undefined)).toBe('engine')
    })
  })

  describe('Server-Timing', () => {
    it('gives the total and each call, in order', () => {
      expect(
        serverTimingHeader([
          { name: 'options', ms: 12.34 },
          { name: 'seedTiles', ms: 1500 },
        ]),
      ).toBe(
        'engine;desc="2 engine calls";dur=1512.3, e1;desc="options";dur=12.3, e2;desc="seedTiles";dur=1500',
      )
      expect(serverTimingHeader([])).toBeUndefined()
    })

    it('leaves the parts out of the total, which they are inside of', () => {
      expect(
        serverTimingHeader([
          { name: 'statsPage.crew', ms: 300, part: true },
          { name: 'statsPage', ms: 400 },
        ]),
      ).toBe(
        'engine;desc="1 engine calls";dur=400, e1;desc="statsPage.crew";dur=300, e2;desc="statsPage";dur=400',
      )
    })

    it('says the whole request’s time, with or without an engine call', () => {
      expect(serverTimingHeader([], 80.04)).toBe('server;dur=80')
      expect(serverTimingHeader([{ name: 'options', ms: 12 }], 80)).toBe(
        'server;dur=80, engine;desc="1 engine calls";dur=12, e1;desc="options";dur=12',
      )
    })

    it('puts the time in the JSON of an app that asked, and in nothing else', async () => {
      const timed = (response: Response) =>
        withRequestScope(() => withServerMs(response))
      const answer = await timed(Response.json({ rows: [1] }))
      expect(await answer.json()).toEqual({
        rows: [1],
        serverMs: expect.any(Number),
      })
      // The wait goes only to an app that knows it (#5288).
      const waited = (withServerWait: boolean) =>
        withRequestScope(
          async () =>
            (
              await withServerMs(Response.json({ rows: [] }), withServerWait)
            ).json(),
          '',
          undefined,
          2000,
        )
      expect(await waited(true)).toEqual({
        rows: [],
        serverMs: expect.any(Number),
        serverWaitMs: 2000,
      })
      expect(await waited(false)).not.toHaveProperty('serverWaitMs')
      expect(await (await timed(Response.json({}))).json()).toEqual({
        serverMs: expect.any(Number),
      })
      expect(await (await timed(Response.json([1]))).json()).toEqual([1])
      const refused = Response.json({ error: 'no' }, { status: 400 })
      expect(await timed(refused)).toBe(refused)
    })

    it('goes on a response whose headers are fixed, and not on one with no call', async () => {
      const fetched = Response.redirect('https://example.org/', 303)
      const timed = withServerTiming(fetched, [{ name: 'options', ms: 1 }])
      expect(timed.status).toBe(303)
      expect(timed.headers.get('Server-Timing')).toContain('desc="options"')
      const plain = new Response('ok')
      expect(withServerTiming(plain, [])).toBe(plain)
      expect(plain.headers.has('Server-Timing')).toBe(false)
    })
  })
})

describe('oauth-server', () => {
  // The authorization server's refusals, request by request: what a client
  // gets wrong (registration, authorize, token, revoke) and what an attacker
  // could try (another redirect, a code twice, a code without its verifier).
  // The happy path, with the SDK's client, is `mcp-endpoint.test.ts`.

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
    /** Whose Conta is open on the site in this browser. */
    site: { account: string; owner: ReturnType<Server['login']> } | null = null
    /** Runs inside the gate's account read: what changes meanwhile. */
    meanwhile = () => {}
    readonly path: string
    readonly verifier = randomBytes(32).toString('base64url')
    readonly google: GoogleLogin
    readonly oauth: OAuthServer

    constructor() {
      const path = join(tempFolder('oauth'), 'auth.sqlite')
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
        accounts: this.directory(),
        onSite: async () => this.site,
        households: { of: async () => [], pair: async () => null },
        now,
      })
    }

    /** The accounts, as the fake Google's e-mails make them. */
    private directory(): AccountDirectory {
      return {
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
            consentPending: false,
          }
        },
        login: async (id) => {
          this.meanwhile()
          const email = [...this.accounts].find(([, a]) => a === id)?.[0]
          return email && !this.gone.has(id) ? this.login(email) : null
        },
        idBySubject: async () => null,
        idByEmail: async (email) => this.accounts.get(email) ?? null,
        signUpsPerHour: async () => null,
        consent: async () => null,
        giveConsent: async () => false,
      }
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
      const authorize = (
        redirect: string,
        extra: Record<string, string> = {},
      ) =>
        server.authorize(client.client_id!, {
          redirect_uri: redirect,
          ...extra,
        })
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

  /** `email`'s Conta is open on the site: the button of the page, with no
   * other login (#4069). */
  function deviceLogin(server: Server, userCode: string) {
    const account = `account-${server.email}`
    server.accounts.set(server.email, account)
    const owner = server.login(server.email)
    server.site = { account, owner }
    return confirmed(server, userCode, owner.person)
  }

  const confirmed = async (server: Server, userCode: string, pessoa: string) =>
    (await server.send('/oauth/device', {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        origin: ORIGIN,
      },
      body: new URLSearchParams({ user_code: userCode, pessoa }),
    }))!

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
      server.site = { account: 'account-ana', owner: server.login('ana@x') }
      const page = await server.send(
        `/oauth/device?${new URLSearchParams({ user_code: typed })}`,
      )
      expect(page!.status).toBe(200)
      const html = await page!.text()
      expect(html).toContain('Claude Code')
      expect(html).toContain(device.user_code)
      expect(html).toContain('@ana')

      const done = await deviceLogin(server, device.user_code!)
      expect(done.status).toBe(200)
      expect(await done.text()).toContain('como bruno')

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

  /** A device code of the phone's client, with the scope it asks for. */
  async function phoneStart(server: Server, scope = 'finder') {
    const registered = await server.register({
      client_name: 'Finder no celular',
      grant_types: [DEVICE, 'refresh_token'],
    })
    const clientId = (await json(registered)).client_id!
    const started = await server.post('/oauth/device_authorization', {
      client_id: clientId,
      scope,
    })
    return { clientId, started }
  }

  it('a ChatGPT client gets no device code for the finder scope (ADR 0007)', async () => {
    const server = new Server()
    const registered = await server.register({
      redirect_uris: [CHATGPT],
      grant_types: ['authorization_code', DEVICE, 'refresh_token'],
    })
    const clientId = (await json(registered)).client_id!
    const start = (scope: string) =>
      server.post('/oauth/device_authorization', { client_id: clientId, scope })
    expect(await error(await start('finder'))).toBe('invalid_scope')
    expect((await start('mcp'))?.status).toBe(200)
  })

  it('Entrada pessoal: a phone gets a finder token without mcp, which the MCP refuses and no refresh widens (#2102)', async () => {
    const server = new Server()
    expect(server.oauth.metadata().scopes_supported).toContain('finder')
    const both = await phoneStart(server, 'finder mcp')
    expect(await error(both.started)).toBe('invalid_scope')
    const { clientId, started } = await phoneStart(server)
    const device = await json(started)
    server.site = { account: 'account-ana', owner: server.login('ana@x') }
    const page = await server.send(
      `/oauth/device?user_code=${device.user_code}`,
    )
    const html = await page!.text()
    expect(html).toContain('Finder no celular')
    expect(html).toContain(
      'ver e mudar o seu Perfil, o seu Diário, as suas Listas e as suas Notas, agir por você em Amigos e nas Sessões, e abrir o site já com a sua Conta.',
    )
    expect(html).not.toContain('Sessões e o gosto das Pessoas')
    await deviceLogin(server, device.user_code!)
    server.clock += 5_000
    const tokens = await json(await poll(server, clientId, device.device_code!))
    expect(tokens.scope).toBe('finder')
    const auth = await server.oauth.verifyAccessToken(tokens.access_token!)
    expect(auth.scopes).toEqual(['finder'])
    expect(auth.extra?.owner).toMatchObject({ person: 'bruno' })

    const mcp = await mcpRequest(
      new Request(`${ORIGIN}/mcp`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${tokens.access_token}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: '{}',
      }),
      { oauth: server.oauth } as never,
      {} as never,
    )
    expect(mcp!.status).toBe(403)

    expect(
      await error(
        await server.post('/oauth/token', {
          grant_type: 'refresh_token',
          refresh_token: tokens.refresh_token!,
          client_id: clientId,
          scope: 'mcp',
        }),
      ),
    ).toBe('invalid_scope')
  })

  it('Entrada pessoal: one network gets ten device codes, then a minute of waiting', async () => {
    const server = new Server()
    for (let i = 0; i < 10; i++)
      expect((await phoneStart(server)).started!.status).toBe(200)
    const refused = (await phoneStart(server)).started!
    expect(refused.status).toBe(429)
    expect((await json(refused)).error).toBe('slow_down')
    server.clock += 60_000
    expect((await phoneStart(server)).started!.status).toBe(200)
  })

  describe('her connected phones and apps (#2112)', () => {
    /** Bruno's phone, signed in with the device flow: its tokens. */
    async function brunoPhone(server: Server) {
      const { clientId, started } = await phoneStart(server)
      const device = await json(started)
      await deviceLogin(server, device.user_code!)
      server.clock += 5_000
      const tokens = await json(
        await poll(server, clientId, device.device_code!),
      )
      return { ...tokens, clientId } as Record<string, string>
    }

    const BRUNO = {
      account: 'account-bruno@example.org',
      email: 'bruno@example.org',
    }
    const ORIGIN_HEADERS = new Headers({ origin: ORIGIN })
    const bruno = {
      person: 'bruno',
      name: 'Bruno',
      email: 'bruno@example.org',
      admin: false,
    }

    it('lists only her own grants, with the app, what it may do and the last use', async () => {
      const server = new Server()
      const made = server.clock
      const connector = await server.tokens()
      server.clock += 24 * 60 * 60_000
      const phone = await brunoPhone(server)
      server.email = 'ana@example.org'
      await server.tokens()

      const list = connections(server.oauth, BRUNO)
      expect(list.map((c) => [c.app, c.kind])).toEqual([
        ['Finder no celular', 'phone'],
        ['App sem nome', 'connector'],
      ])
      const day = (ms: number) =>
        new Date(ms).toLocaleDateString('sv-SE', {
          timeZone: 'America/Sao_Paulo',
        })
      expect(list[1]).toMatchObject({
        since: day(made),
        lastUsed: day(made),
      })

      // A refresh marks its grant, and so does a checked token, at most
      // once a minute.
      server.clock += 3 * 24 * 60 * 60_000
      const refreshed = await json(
        await server.post('/oauth/token', {
          grant_type: 'refresh_token',
          refresh_token: connector.refresh_token!,
          client_id: connector.clientId!,
        }),
      )
      const usedAt = () =>
        server.sql((db) =>
          db
            .prepare('SELECT used_at FROM oauth_grants ORDER BY used_at DESC')
            .get(),
        )?.used_at
      expect(usedAt()).toBe(server.clock)
      server.clock += 30_000
      await server.oauth.verifyAccessToken(refreshed.access_token!)
      expect(usedAt()).toBe(server.clock - 30_000)
      server.clock += 30_000
      await server.oauth.verifyAccessToken(refreshed.access_token!)
      expect(usedAt()).toBe(server.clock)
      expect(connections(server.oauth, BRUNO)[0]).toMatchObject({
        app: 'App sem nome',
        lastUsed: day(server.clock),
      })
      expect(phone.scope).toBe('finder')
    })

    it('a grant whose tokens all expired is not listed (#2180)', async () => {
      const server = new Server()
      await brunoPhone(server)
      server.clock += 60 * 24 * 60 * 60_000
      await server.tokens()
      expect(connections(server.oauth, BRUNO)).toHaveLength(2)
      server.clock += 60 * 24 * 60 * 60_000
      expect(connections(server.oauth, BRUNO).map((c) => c.kind)).toEqual([
        'connector',
      ])
    })

    it('her phone is not the Claude connector (#2180)', async () => {
      const server = new Server()
      const connected = () =>
        server.sql((db) => hasConnector(db, 'bruno@example.org'))
      await brunoPhone(server)
      expect(connected()).toBe(false)
      await server.tokens()
      expect(connected()).toBe(true)
    })

    it('disconnecting a grant kills its access and refresh tokens at once', async () => {
      const server = new Server()
      const phone = await brunoPhone(server)
      const connector = await server.tokens()
      const [grant] = server.oauth
        .grantsOf(BRUNO)
        .filter((g) => g.scopes.includes('finder'))

      const back = disconnect(
        { headers: ORIGIN_HEADERS, data: { grant: grant!.id } },
        bruno,
        BRUNO.account,
        server.oauth,
        ORIGIN,
      )
      expect(back).toEqual({ to: '/meu-gosto/conta#conexoes' })
      await expect(
        server.oauth.verifyAccessToken(phone.access_token!),
      ).rejects.toThrow(/invalid or expired/)
      expect(
        await error(
          await server.post('/oauth/token', {
            grant_type: 'refresh_token',
            refresh_token: phone.refresh_token!,
            client_id: phone.clientId!,
          }),
        ),
      ).toBe('invalid_grant')
      // The connector's grant stays.
      const kept = await server.oauth.verifyAccessToken(connector.access_token!)
      expect(kept.scopes).toContain('mcp')
      expect(connections(server.oauth, BRUNO).map((c) => c.kind)).toEqual([
        'connector',
      ])
    })

    it('refuses without a login, from another site, without an id and on a grant not hers', async () => {
      const server = new Server()
      server.email = 'ana@example.org'
      const ana = await server.tokens()
      const [anaGrant] = server.oauth.grantsOf({
        account: 'account-ana@example.org',
        email: 'ana@example.org',
      })
      const asBruno = (headers: Headers, grant?: string) =>
        disconnect(
          { headers, data: { grant } },
          bruno,
          BRUNO.account,
          server.oauth,
          ORIGIN,
        )

      expect(
        disconnect(
          { headers: ORIGIN_HEADERS, data: { grant: anaGrant!.id } },
          null,
          undefined,
          server.oauth,
          ORIGIN,
        ),
      ).toEqual({ to: '/entrar' })
      expect(
        asBruno(new Headers({ origin: 'https://evil.example' }), anaGrant!.id),
      ).toMatchObject({ status: 403 })
      expect(asBruno(ORIGIN_HEADERS)).toMatchObject({ status: 400 })
      expect(asBruno(ORIGIN_HEADERS, anaGrant!.id)).toMatchObject({
        status: 404,
      })
      expect(connections(server.oauth, BRUNO)).toEqual([])
      // Ana's grant is untouched.
      const still = await server.oauth.verifyAccessToken(ana.access_token!)
      expect(accountOf(still)).toBe('account-ana@example.org')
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

    it('asks who is out to sign in, and brings her back to the code (#4069)', async () => {
      const server = new Server()
      const device = await deviceStart(server)
      const address = `/oauth/device?user_code=${device.user_code}`
      const out = await server.send(address)
      expect(location(out).origin).toBe('https://google.test')
      const back = await server.google.finish(
        new Request(
          `${ORIGIN}/auth/callback?state=${location(out).searchParams.get('state')}&code=g`,
          { headers: { cookie: out!.headers.get('set-cookie')! } },
        ),
      )
      expect(back).toMatchObject({ purpose: 'web', payload: address })
    })

    it('lets nobody in but whoever the page named (#4069)', async () => {
      const server = new Server()
      const device = await deviceStart(server)
      const code = device.user_code!
      const address = `/oauth/device?user_code=${code}`
      expect(
        (await confirmed(server, code, 'bruno')).headers.get('location'),
      ).toBe(address)
      server.site = { account: 'account-ana', owner: server.login('ana@x') }
      expect(
        (await confirmed(server, code, 'bruno')).headers.get('location'),
      ).toBe(address)
      expect(
        await error(await poll(server, device.clientId!, device.device_code!)),
      ).toBe('authorization_pending')
      expect((await deviceLogin(server, code)).status).toBe(200)
    })
  })

  /** The client's request that stays open for `wait` seconds (#4069). */
  const waits = (
    server: Server,
    device: Record<string, string>,
    wait: string,
    signal?: AbortSignal,
  ) =>
    server.send('/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: DEVICE,
        device_code: device.device_code!,
        client_id: device.clientId!,
        wait,
      }),
      signal,
    })
  /** Lets the request read its form and start to wait. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

  describe('a request that waits for the confirmation (#4069)', () => {
    it('answers with the tokens as soon as she confirms', async () => {
      const server = new Server()
      const device = await deviceStart(server)
      let answered = false
      const waiting = waits(server, device, '40').then((answer) => {
        answered = true
        return answer
      })
      await settle()
      expect(answered).toBe(false)
      await deviceLogin(server, device.user_code!)
      expect((await json(await waiting)).token_type).toBe('Bearer')
      // Given once, whoever asks again.
      expect(await error(await waits(server, device, '40'))).toBe(
        'invalid_grant',
      )
    })

    it('answers that nobody confirmed when the time asked is over', async () => {
      const server = new Server()
      const device = await deviceStart(server)
      expect(await error(await waits(server, device, '0.02'))).toBe(
        'authorization_pending',
      )
      expect(await error(await waits(server, device, '40'))).toBe('slow_down')
      expect(await error(await waits(server, device, 'x'))).toBe(
        'invalid_request',
      )
    })

    it('keeps the tokens for the next request when the client hung up', async () => {
      const server = new Server()
      const device = await deviceStart(server)
      const client = new AbortController()
      const waiting = waits(server, device, '40', client.signal)
      await settle()
      client.abort()
      expect(await error(await waiting)).toBe('authorization_pending')
      await deviceLogin(server, device.user_code!)
      server.clock += 5_000
      expect((await waits(server, device, '40'))!.status).toBe(200)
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
        (await post({ origin: 'null', 'sec-fetch-site': 'same-origin' }))!
          .status,
      ).toBe(303)
      expect(
        (await post({ origin: ORIGIN, 'sec-fetch-site': 'cross-site' }))!
          .status,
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
})

describe('mcp-endpoint', () => {
  // The connector as claude.ai sees it: discovery from the `401`, dynamic
  // registration, the authorization code with PKCE through the Google login
  // (a stand-in `fetch`), the token, a tool call over Streamable HTTP with the
  // bearer, and refresh with rotation. The client side is the MCP SDK's own
  // OAuth and transport code, on the real engine over a copy of the fixture.

  /** Accounts for an Auth that never logs anyone in. */
  const NO_ACCOUNTS = {
    signIn: async () => null,
    signUpsPerHour: async () => null,
    login: async () => null,
    idBySubject: async () => null,
    idByEmail: async () => null,
    consent: async () => null,
    giveConsent: async () => false,
  }

  const ORIGIN = 'http://localhost:3000'
  const SERVER = `${ORIGIN}/mcp`
  const CALLBACK = 'https://claude.ai/api/mcp/auth_callback'
  const CHATGPT = 'https://chatgpt.com/connector_platform_oauth_redirect'

  /** A JSON answer's fields. */
  const json = async (response: Response) =>
    (await response.json()) as Record<string, unknown>

  /** The JSON of a tool's one text block. */
  const toolOutput = (result: unknown) =>
    JSON.parse(
      (result as { content: Array<{ text: string }> }).content[0]!.text,
    ) as Record<string, unknown>

  /** Claude's state for one connection, as the SDK's helpers need it. */
  type Connection = {
    info: OAuthServerInfo
    client: OAuthClientInformationFull
  }

  /** The app's connector paths over a fixture copy, and Claude's side. */
  class Connector {
    clock = Date.now()
    email = 'bruno@example.org'
    /** Accounts taken away, by e-mail; the rest are the engine's own. */
    readonly gone = new Set<string>()
    /** E-mails whose Pessoa the test makes admin. */
    readonly admins = new Set<string>()
    readonly databasePath = join(tempFolder('mcp-auth'), 'auth.sqlite')
    readonly auth: Auth
    readonly handler: McpHttpHandler

    constructor(
      fixture: McpEndpointFixture,
      private readonly callback = CALLBACK,
    ) {
      const engine = makeEngine(fixture.vars)
      this.handler = mcpHandler(() => engine)
      onTestFinished(async () => {
        await this.handler.close()
        await engine.dispose()
      })
      const accounts = consentingAccounts(engine)
      this.auth = new Auth({
        origin: ORIGIN,
        now: () => this.clock,
        clientId: 'client',
        clientSecret: 'secret',
        databasePath: this.databasePath,
        accounts: {
          ...accounts,
          login: async (account) => {
            const owner = await accounts.login(account)
            return owner && !this.gone.has(owner.email)
              ? { ...owner, admin: owner.admin || this.admins.has(owner.email) }
              : null
          },
        },
        endpoints: {
          authorize: 'https://google.test/authorize',
          token: 'https://google.test/token',
          userinfo: 'https://google.test/userinfo',
        },
        fetch: (async (input: RequestInfo | URL) =>
          (input instanceof Request ? input.url : input.toString()).endsWith(
            '/token',
          )
            ? Response.json({ access_token: 'google-token' })
            : Response.json({
                sub: this.email,
                email: this.email,
                email_verified: true,
              })) as typeof fetch,
      })
    }

    /** `auth.sqlite`, for what no route shows. */
    sql<A>(read: (db: DatabaseSync) => A): A {
      const db = new DatabaseSync(this.databasePath)
      try {
        return read(db)
      } finally {
        db.close()
      }
    }

    /** The app: login, connector, then a 404 for the rest. */
    readonly fetchFn = async (url: string | URL, init?: RequestInit) => {
      const request = new Request(url, init)
      return (
        (await this.auth.handle(request)) ??
        (await mcpRequest(request, this.auth, this.handler)) ??
        new Response('app', { status: 404 })
      )
    }

    /** The browser: from the authorization URL through Google back to the
     * client's redirect. */
    async browse(authorizationUrl: URL) {
      const start = await this.fetchFn(authorizationUrl)
      const atGoogle = new URL(start.headers.get('location')!)
      assert.equal(atGoogle.origin, 'https://google.test')
      const cookie = start.headers.get('set-cookie')!.split(';')[0]!
      const state = atGoogle.searchParams.get('state')
      const back = await this.fetchFn(
        `${ORIGIN}/auth/callback?state=${state}&code=g`,
        { headers: { cookie } },
      )
      return new URL(back.headers.get('location')!)
    }

    /** Discovery and registration, as Claude does them. */
    async register(): Promise<Connection> {
      const info = await discoverOAuthServerInfo(SERVER, {
        fetchFn: this.fetchFn,
      })
      const client = await registerClient(info.authorizationServerUrl, {
        metadata: info.authorizationServerMetadata,
        clientMetadata: {
          client_name: 'Connector test',
          redirect_uris: [this.callback],
          token_endpoint_auth_method: 'none',
          grant_types: ['authorization_code', 'refresh_token'],
          response_types: ['code'],
        },
        fetchFn: this.fetchFn,
      })
      return { info, client }
    }

    /** Up to the client's redirect, logged in to Google as `email`. */
    async authorize(email: string, connection?: Connection) {
      this.email = email
      connection ??= await this.register()
      const { authorizationUrl, codeVerifier } = await startAuthorization(
        connection.info.authorizationServerUrl,
        {
          metadata: connection.info.authorizationServerMetadata,
          clientInformation: connection.client,
          redirectUrl: this.callback,
          scope: 'mcp offline_access',
          state: 'connector-state',
          resource: SERVER,
        },
      )
      return {
        ...connection,
        codeVerifier,
        back: await this.browse(authorizationUrl),
      }
    }

    /** The whole flow, to the tokens. */
    async tokens(email: string, connection?: Connection) {
      const { info, client, codeVerifier, back } = await this.authorize(
        email,
        connection,
      )
      assert.equal(back.origin + back.pathname, this.callback)
      assert.equal(back.searchParams.get('state'), 'connector-state')
      const tokens = await exchangeAuthorization(info.authorizationServerUrl, {
        metadata: info.authorizationServerMetadata,
        clientInformation: client,
        authorizationCode: back.searchParams.get('code')!,
        iss: back.searchParams.get('iss')!,
        codeVerifier,
        redirectUri: this.callback,
        resource: SERVER,
        fetchFn: this.fetchFn,
      })
      return { info, client, tokens }
    }

    refresh({ info, client }: Connection, refreshToken: string) {
      return refreshAuthorization(info.authorizationServerUrl, {
        metadata: info.authorizationServerMetadata,
        clientInformation: client,
        refreshToken,
        resource: SERVER,
        fetchFn: this.fetchFn,
      })
    }

    /** An MCP client over HTTP with the bearer. */
    async mcp(accessToken: string) {
      const client = new Client({ name: 'connector-test', version: '0' })
      await client.connect(
        new StreamableHTTPClientTransport(new URL(SERVER), {
          fetch: this.fetchFn,
          requestInit: { headers: { authorization: `Bearer ${accessToken}` } },
        }),
      )
      onTestFinished(() => client.close())
      return client
    }

    /** A raw `tools/list` with `accessToken`: its HTTP status. */
    async status(accessToken: string) {
      const response = await this.fetchFn(SERVER, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${accessToken}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      })
      return response.status
    }
  }

  describe('discovery', () => {
    it('answers an unauthenticated call with the 401 that leads to the metadata', async () => {
      const { fetchFn } = new Connector(useFixture())
      const response = await fetchFn(SERVER, { method: 'POST', body: '{}' })
      expect(response.status).toBe(401)
      expect(response.headers.get('www-authenticate')).toContain(
        `resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource"`,
      )
      for (const path of ['', '/mcp'])
        expect(
          await json(
            await fetchFn(
              `${ORIGIN}/.well-known/oauth-protected-resource${path}`,
            ),
          ),
        ).toMatchObject({
          resource: SERVER,
          authorization_servers: [ORIGIN],
        })
    })

    it('advertises PKCE S256, public clients and no CIMD', async () => {
      const { fetchFn } = new Connector(useFixture())
      const metadata = await json(
        await fetchFn(`${ORIGIN}/.well-known/oauth-authorization-server`),
      )
      expect(metadata).toMatchObject({
        issuer: ORIGIN,
        authorization_response_iss_parameter_supported: true,
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'],
      })
      expect(metadata).not.toHaveProperty(
        'client_id_metadata_document_supported',
      )
    })
  })

  describe('a tool call with the token', () => {
    it('runs as the account the token belongs to', async () => {
      const connector = new Connector(useFixture())
      // Vera is a second Dono, so the Owner cannot be the default one.
      const { tokens } = await connector.tokens('vera@example.org')
      expect(tokens).toMatchObject({
        token_type: 'Bearer',
        scope: 'mcp offline_access',
      })
      const client = await connector.mcp(tokens.access_token)
      const { tools } = await client.listTools()
      expect(tools.map((tool) => tool.name)).toContain('recommend')
      const result = await client.callTool({
        name: 'recommend',
        arguments: { attendees: ['dono'] },
      })
      expect(toolOutput(result).attendees).toEqual(['vera'])
    })

    it('makes the account of a brand-new e-mail, which sees only her own Pessoa', async () => {
      const connector = new Connector(useFixture())
      const { tokens } = await connector.tokens('nina@example.org')
      const client = await connector.mcp(tokens.access_token)

      const own = await client.callTool({
        name: 'person',
        arguments: { action: 'view', person: 'dono' },
      })
      const other = await client.callTool({
        name: 'recommend',
        arguments: { attendees: ['dono', 'bruno'] },
      })

      expect(toolOutput(own)).toMatchObject({ person: 'nina', owner: true })
      expect(other.isError).toBe(true)
      expect(toolOutput(other)).toMatchObject({
        error: { code: 'unknown_person' },
      })
    })
  })

  describe('MCP grants and account ownership', () => {
    it('claims the Pessoa with the e-mail and no account on her first login (#518)', async () => {
      const connector = new Connector(useFixture())
      const { back } = await connector.authorize('iara@example.org')
      expect(back.searchParams.has('error')).toBe(false)
      expect(back.searchParams.get('code')).toEqual(expect.any(String))
    })

    it('stops once the account is gone', async () => {
      const connector = new Connector(useFixture())
      const { tokens } = await connector.tokens('bruno@example.org')
      expect(await connector.status(tokens.access_token)).toBe(200)
      connector.gone.add('bruno@example.org')
      expect(await connector.status(tokens.access_token)).toBe(401)
    })

    it('keeps a grant of a Dono of before working after the migration', async () => {
      const connector = new Connector(useFixture())
      const { tokens } = await connector.tokens('bruno@example.org')
      // What the migration leaves of a grant made before it: no account.
      connector.sql((db) => db.exec('UPDATE oauth_grants SET account = NULL'))

      const client = await connector.mcp(tokens.access_token)
      const result = await client.callTool({
        name: 'recommend',
        arguments: { attendees: ['dono'] },
      })

      expect(toolOutput(result).attendees).toEqual(['bruno'])
      expect(
        connector.sql((db) =>
          db.prepare('SELECT account FROM oauth_grants').get(),
        )?.account,
      ).toEqual(expect.any(String))
    })
  })

  describe('the admin tools', () => {
    it('a non-admin token neither lists nor calls consult and evaluate', async () => {
      const connector = new Connector(useFixture())
      const { tokens } = await connector.tokens('bruno@example.org')
      const client = await connector.mcp(tokens.access_token)

      const names = (await client.listTools()).tools.map((tool) => tool.name)

      expect(names).toContain('person')
      expect(names).not.toContain('consult')
      expect(names).not.toContain('evaluate')
      await expect(
        client.callTool({ name: 'consult', arguments: { sql: 'SELECT 1' } }),
      ).rejects.toThrow(/consult not found/)
    })

    it('an admin token lists and calls them', async () => {
      const connector = new Connector(useFixture())
      connector.admins.add('bruno@example.org')
      const { tokens } = await connector.tokens('bruno@example.org')
      const client = await connector.mcp(tokens.access_token)

      const names = (await client.listTools()).tools.map((tool) => tool.name)
      const result = await client.callTool({
        name: 'consult',
        arguments: { sql: 'SELECT 1 AS n' },
      })

      expect(names).toEqual(expect.arrayContaining(['consult', 'evaluate']))
      expect(toolOutput(result)).toEqual({ columns: ['n'], rows: [[1]] })
    })
  })

  describe('the ChatGPT pilot', () => {
    it('reconnects the same non-admin Dono and serves only the Session tools', async () => {
      const connector = new Connector(useFixture(), CHATGPT)
      const { tokens, ...connection } =
        await connector.tokens('bruno@example.org')
      connector.clock += 25 * 60 * 60_000
      await connector.register() // DCR prunes old clients without a grant.
      const refresh = await connector.refresh(connection, tokens.refresh_token!)
      expect(await connector.status(refresh.access_token)).toBe(200)

      const reconnected = await connector.tokens(
        'bruno@example.org',
        connection,
      )
      expect(reconnected.client.client_id).toBe(connection.client.client_id)
      const client = await connector.mcp(reconnected.tokens.access_token)
      const { tools } = await client.listTools()
      expect(client.getInstructions()).not.toContain('watch_order')
      expect(tools.map((tool) => tool.name)).toEqual([
        'open_sessions',
        'recommend',
        'billboard',
        'answer_billboard',
        'verify_answer',
        'record_feedback',
        'search_catalog',
        'film_details',
        'search_tags',
        'search_sagas',
        'saga_films',
        'record_seen',
      ])
      for (const tool of tools)
        expect(tool._meta?.securitySchemes).toEqual([
          { type: 'oauth2', scopes: ['mcp'] },
        ])
      await expect(
        client.callTool({
          name: 'person',
          arguments: { action: 'view', person: 'dono' },
        }),
      ).rejects.toThrow(/person not found/)

      const result = await client.callTool({
        name: 'recommend',
        arguments: { attendees: ['dono'] },
      })
      expect(toolOutput(result).attendees).toEqual(['bruno'])
    })
  })

  describe('refresh', () => {
    it('rotates the tokens and refuses the spent refresh token', async () => {
      const connector = new Connector(useFixture())
      const { tokens, ...connection } =
        await connector.tokens('bruno@example.org')
      const next = await connector.refresh(connection, tokens.refresh_token!)
      expect(next.refresh_token).not.toBe(tokens.refresh_token)
      await expect(
        connector.refresh(connection, tokens.refresh_token!),
      ).rejects.toThrow(/invalid or expired/)
      expect(await connector.status(tokens.access_token)).toBe(401)
      const result = await (
        await connector.mcp(next.access_token)
      ).callTool({
        name: 'open_sessions',
        arguments: {},
      })
      expect(result.isError).toBeFalsy()
    })
  })

  describe('without the Google login', () => {
    it('stays off', async () => {
      const auth = new Auth({
        origin: ORIGIN,
        databasePath: join(tempFolder('mcp-off'), 'auth.sqlite'),
        accounts: NO_ACCOUNTS,
      })
      const send = (path: string, init?: RequestInit) =>
        mcpRequest(new Request(`${ORIGIN}${path}`, init), auth, {} as never)
      expect((await send('/mcp', { method: 'POST' }))!.status).toBe(503)
      const metadata = await send('/.well-known/oauth-protected-resource')
      expect(metadata!.status).toBe(404)
      expect(await send('/oauth/register', { method: 'POST' })).toBeNull()
    })
  })
})
