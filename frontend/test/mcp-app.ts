// The app's own login and connector on a fixture copy, for the scripts that sign in with the device flow
// (`mcp-token.ts`, `site-login.ts`) and call `/mcp`: the OAuth server of `owners.ts` with a stand-in Google, and the
// real engine. The Dono confirms as soon as the link is printed and the clock is the test's, so nothing sleeps.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { type FailureNews, makeEngine, type Vars } from '@filmes/engine'
import { onTestFinished } from 'vite-plus/test'
import type { Fixture } from '../../packages/engine/test/fixture.ts'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import { headers, login, type TokenFile } from '../scripts/mcp-token.ts'
import { personalRequest } from '../src/platform/finder-personal'
import { mcpHandler, mcpRequest } from '../src/platform/mcp-endpoint'
import { Auth, requestLimit } from '../src/platform/owners'
import { consentingAccounts } from './consent'

export const ORIGIN = 'http://localhost:3000'

/** The app (login, connector) on a fixture copy, and a terminal. */
export class App {
  clock = Date.now()
  readonly donos = new Set(['bruno@example.org'])
  readonly auth: Auth
  readonly file = join(tempFolder('mcp-token'), 'token.json')
  readonly out: string[] = []
  readonly err: string[] = []
  /** The token requests the app answered, by grant. */
  readonly grants: string[] = []
  /** What the admins were told of a Falha. */
  readonly told: FailureNews[] = []
  private readonly engine
  private readonly handler

  constructor(fixture: Fixture, vars: Vars = {}) {
    const engine = (this.engine = makeEngine({ ...fixture.vars, ...vars }))
    this.handler = mcpHandler(() => engine, undefined, {
      tellAdmins: (news) => this.told.push(news),
    })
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
      databasePath: join(tempFolder('mcp-auth'), 'a.sqlite'),
      accounts: {
        ...accounts,
        login: async (account) => {
          const owner = await accounts.login(account)
          return owner && this.donos.has(owner.email) ? owner : null
        },
      },
      endpoints: {
        authorize: 'https://google.test/authorize',
        token: 'https://google.test/token',
        userinfo: 'https://google.test/userinfo',
      },
      fetch: (async (input: RequestInfo | URL) =>
        String(input instanceof Request ? input.url : input).endsWith('/token')
          ? Response.json({ access_token: 'google-token' })
          : Response.json({
              sub: 'bruno@example.org',
              email: 'bruno@example.org',
              email_verified: true,
            })) as typeof fetch,
    })
  }

  readonly fetch = (async (url: string | URL, init?: RequestInit) => {
    const request = new Request(url, init)
    if (request.url.endsWith('/oauth/token'))
      this.grants.push(
        new URLSearchParams(await request.clone().text()).get('grant_type')!,
      )
    const personal = ORIGIN + '/api/pessoal/'
    if (request.url.startsWith(personal))
      return personalRequest(request, request.url.slice(personal.length), {
        engine: this.engine,
        reads: requestLimit({ max: 100, windowMs: 60_000, waitMs: 60_000 }),
        cursorKey: new Uint8Array(32),
        verify: (token) => this.auth.oauth!.verifyAccessToken(token),
        siteLink: (holder, path) => this.auth.siteLink(holder, path),
      })
    return (
      (await this.auth.handle(request)) ??
      (await mcpRequest(request, this.auth, this.handler)) ??
      new Response('app', { status: 404 })
    )
  }) as typeof fetch

  /** What the script needs, with this app, clock and terminal. */
  io(
    wait: (ms: number) => Promise<void> = async (ms) => {
      this.clock += ms
    },
  ) {
    return {
      origin: ORIGIN,
      file: this.file,
      fetch: this.fetch,
      now: () => this.clock,
      wait,
      print: (line: string) => this.out.push(line),
      warn: (line: string) => this.err.push(line),
    }
  }

  /** The Dono signs in on the site with Google, and the browser comes back
   * to where the login was asked: its cookie. */
  private async signIn(start: Response) {
    const state = new URL(start.headers.get('location')!).searchParams.get(
      'state',
    )
    const back = await this.fetch(
      `${ORIGIN}/auth/callback?state=${state}&code=g`,
      { headers: { cookie: start.headers.get('set-cookie')!.split(';')[0]! } },
    )
    return back.headers
      .getSetCookie()
      .map((cookie) => cookie.split(';')[0]!)
      .filter((cookie) => !cookie.endsWith('='))
      .join('; ')
  }

  /** The Dono opens the printed link on the phone, signs in on the site and
   * confirms. */
  async confirm(link: string) {
    const cookie = await this.signIn(await this.fetch(link))
    const page = await this.fetch(link, { headers: { cookie } })
    assert.equal(page.status, 200)
    const done = await this.fetch(`${ORIGIN}/oauth/device`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        origin: ORIGIN,
        cookie,
      },
      body: new URLSearchParams({
        user_code: new URL(link).searchParams.get('user_code')!,
        pessoa: 'bruno',
      }),
    })
    assert.equal(done.status, 200)
  }

  /** The terminal of a Dono who confirms the link as soon as it is there. */
  authorizing() {
    return {
      ...this.io(),
      print: (line: string) => {
        this.out.push(line)
        const link = /http\S+\/oauth\/device\?\S+/.exec(line)
        if (link) void this.confirm(link[0])
      },
    }
  }

  /** `login`, with the Dono confirming while the script waits. */
  async login() {
    await login(this.authorizing())
  }

  stored() {
    return JSON.parse(readFileSync(this.file, 'utf8')) as TokenFile
  }

  /** `headers`' one line, parsed. */
  async headers() {
    this.out.length = 0
    await headers(this.io())
    assert.equal(this.out.length, 1)
    return JSON.parse(this.out[0]!) as Record<string, string>
  }

  /** A raw `tools/list` with the helper's headers: its HTTP status. */
  async status(header: Record<string, string>) {
    const response = await this.fetch(`${ORIGIN}/mcp`, {
      method: 'POST',
      headers: {
        ...header,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    })
    return response.status
  }
}
