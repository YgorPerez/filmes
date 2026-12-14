// The device-flow client of Claude Code's `headersHelper` against the app's
// own login and connector: the OAuth server of `auth.ts` with a stand-in
// Google, and `/mcp` on the real engine over a copy of the fixture. The
// poll's wait and the clock are the test's, so nothing sleeps.

import assert from 'node:assert/strict'
import {
  mkdtempSync,
  readFileSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { makeEngine } from '@filmes/engine'
import { describe, expect, it, onTestFinished } from 'vite-plus/test'
import { useFixture, type Fixture } from '../../packages/engine/test/fixture.ts'
import { Auth } from '../src/platform/auth'
import { mcpHandler, mcpRequest } from '../src/platform/mcp-endpoint'
import { accountsFromEngine } from '../src/platform/owners'
import { headers, login, main, type TokenFile } from './mcp-token.ts'

const ORIGIN = 'http://localhost:3000'

/** The app (login, connector) on a fixture copy, and a terminal. */
class App {
  clock = Date.now()
  readonly donos = new Set(['bruno@example.org'])
  readonly auth: Auth
  readonly file = join(mkdtempSync(join(tmpdir(), 'mcp-token-')), 'token.json')
  readonly out: string[] = []
  readonly err: string[] = []
  /** The token requests the app answered, by grant. */
  readonly grants: string[] = []
  private readonly handler

  constructor(fixture: Fixture) {
    const engine = makeEngine(fixture.vars)
    this.handler = mcpHandler(() => engine)
    onTestFinished(async () => {
      await this.handler.close()
      await engine.dispose()
    })
    const accounts = accountsFromEngine(engine)
    this.auth = new Auth({
      origin: ORIGIN,
      now: () => this.clock,
      clientId: 'client',
      clientSecret: 'secret',
      databasePath: join(mkdtempSync(join(tmpdir(), 'mcp-auth-')), 'a.sqlite'),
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

describe('login', () => {
  it('signs in through the device flow and keeps the tokens outside the repository', async () => {
    const app = new App(useFixture())
    await app.login()
    expect(app.out.join('\n')).toMatch(/[B-Z]{4}-[B-Z]{4}/)
    const stored = app.stored()
    expect(stored).toMatchObject({
      origin: ORIGIN,
      client_id: expect.any(String),
      refresh_token: expect.any(String),
      access_token: expect.any(String),
      expires_at: app.clock + 3600_000,
    })
    expect(statSync(app.file).mode & 0o777).toBe(0o600)
    expect(app.grants).toEqual([
      'urn:ietf:params:oauth:grant-type:device_code',
      'urn:ietf:params:oauth:grant-type:device_code',
    ])
  })

  it('stops when the Google account is not a Dono', async () => {
    const app = new App(useFixture())
    app.donos.clear()
    await expect(app.login()).rejects.toThrow(/access_denied/)
  })
})

describe('headers', () => {
  it('prints a bearer that /mcp accepts, without refreshing a live token', async () => {
    const app = new App(useFixture())
    await app.login()
    const before = app.grants.length
    const header = await app.headers()
    expect(header).toEqual({
      Authorization: `Bearer ${app.stored().access_token}`,
    })
    expect(app.grants).toHaveLength(before)
    expect(await app.status(header)).toBe(200)
    expect(await app.status({})).toBe(401)
  })

  it('refreshes once a token near its end, and keeps the rotated refresh token', async () => {
    const app = new App(useFixture())
    await app.login()
    const first = app.stored()
    app.clock = first.expires_at - 60_000
    const header = await app.headers()
    const second = app.stored()
    expect(second.refresh_token).not.toBe(first.refresh_token)
    expect(header.Authorization).toBe(`Bearer ${second.access_token}`)
    expect(await app.status(header)).toBe(200)
    expect(app.grants.filter((g) => g === 'refresh_token')).toHaveLength(1)
    expect(statSync(app.file).mode & 0o777).toBe(0o600)
  })

  it('refreshes only once when two sessions start together', async () => {
    const app = new App(useFixture())
    await app.login()
    app.clock = app.stored().expires_at + 1
    app.out.length = 0
    let turns = 0
    const wait = async () => {
      turns += 1
      if (turns > 50) throw new Error('the lock never freed')
      await new Promise((resolve) => setImmediate(resolve))
    }
    await Promise.all([headers(app.io(wait)), headers(app.io(wait))])
    expect(app.grants.filter((g) => g === 'refresh_token')).toHaveLength(1)
    const bearer = { Authorization: `Bearer ${app.stored().access_token}` }
    expect(app.out.map((line) => JSON.parse(line))).toEqual([bearer, bearer])
    expect(await app.status(bearer)).toBe(200)
  })
})

describe('MCP header refresh recovery and missing credentials', () => {
  it('takes over the lock a helper left when it died', async () => {
    const app = new App(useFixture())
    await app.login()
    app.clock = app.stored().expires_at + 1
    writeFileSync(`${app.file}.lock`, '')
    const old = new Date(Date.now() - 60_000)
    utimesSync(`${app.file}.lock`, old, old)
    const header = await app.headers()
    expect(await app.status(header)).toBe(200)
  })

  it('keeps the old token while it lasts when the site is down', async () => {
    const app = new App(useFixture())
    await app.login()
    const stored = app.stored()
    app.clock = stored.expires_at - 60_000
    const down = async () => {
      throw new TypeError('fetch failed')
    }
    app.out.length = 0
    await headers({ ...app.io(), fetch: down as typeof fetch })
    expect(app.out).toEqual([
      JSON.stringify({ Authorization: `Bearer ${stored.access_token}` }),
    ])
    expect(app.err.join('\n')).toContain('fetch failed')
  })

  it('prints no header when the refresh is refused, so Claude Code falls back to OAuth', async () => {
    const app = new App(useFixture())
    await app.login()
    const stored = app.stored()
    writeFileSync(
      app.file,
      JSON.stringify({ ...stored, refresh_token: 'spent', expires_at: 0 }),
    )
    expect(await app.headers()).toEqual({})
    expect(app.err.join('\n')).toContain('mcp-token.ts login')
  })

  it('prints no header before any login', async () => {
    const app = new App(useFixture())
    expect(await app.headers()).toEqual({})
    expect(app.err.join('\n')).toContain('mcp-token.ts login')
  })
})

describe('the command line', () => {
  it('runs login and headers, and refuses anything else', async () => {
    const app = new App(useFixture())
    await main(['headers'], app.io())
    expect(app.out).toEqual(['{}'])
    const exit = process.exitCode
    onTestFinished(() => {
      process.exitCode = exit
    })
    await main(['logout'], app.io())
    expect(process.exitCode).toBe(2)
    app.donos.clear()
    await main(['login'], {
      ...app.io(),
      fetch: (async () =>
        Response.json({ error: 'nope' }, { status: 400 })) as typeof fetch,
    })
    expect(process.exitCode).toBe(1)
    expect(app.err.join('\n')).toContain('register: nope')
  })
})
