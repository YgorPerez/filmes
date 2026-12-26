// The app's own login and connector on a fixture copy, for the scripts that sign in with the device flow
// (`mcp-token.ts`) and call `/mcp`: the OAuth server of `owners.ts` with a stand-in Google, and the real engine. The
// poll's wait and the clock are the test's, so nothing sleeps.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { type FailureNews, makeEngine, type Vars } from '@filmes/engine'
import { onTestFinished } from 'vite-plus/test'
import type { Fixture } from '../../packages/engine/test/fixture.ts'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import { headers, login, type TokenFile } from '../scripts/mcp-token.ts'
import { mcpHandler, mcpRequest } from '../src/platform/mcp-endpoint'
import { Auth } from '../src/platform/owners'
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
  private readonly handler

  constructor(fixture: Fixture, vars: Vars = {}) {
    const engine = makeEngine({ ...fixture.vars, ...vars })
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

  /** The Dono opens the printed link on the phone and confirms: the
   * device page's button, then Google. */
  async confirm(link: string) {
    const page = await this.fetch(link)
    assert.equal(page.status, 200)
    const code = new URL(link).searchParams.get('user_code')!
    const start = await this.fetch(`${ORIGIN}/oauth/device`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        origin: ORIGIN,
      },
      body: new URLSearchParams({ user_code: code }),
    })
    const state = new URL(start.headers.get('location')!).searchParams.get(
      'state',
    )
    const cookie = start.headers.get('set-cookie')!.split(';')[0]!
    // A Dono sees 200, anyone else 403; the poll tells the script.
    await this.fetch(`${ORIGIN}/auth/callback?state=${state}&code=g`, {
      headers: { cookie },
    })
  }

  /** `login`, with the Dono confirming while the script polls. */
  async login() {
    // The first poll finds the Dono still away; they confirm before the
    // second.
    let waits = 0
    await login(
      this.io(async (ms) => {
        this.clock += ms
        waits += 1
        if (waits !== 2) return
        const link = /http\S+\/oauth\/device\?\S+/.exec(this.out.join('\n'))
        await this.confirm(link![0])
      }),
    )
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
