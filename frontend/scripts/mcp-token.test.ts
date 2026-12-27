// The device-flow client of Claude Code's `headersHelper` against the app's
// own login and connector: the OAuth server of `owners.ts` with a stand-in
// Google, and `/mcp` on the real engine over a copy of the fixture. The
// clock and the wait between requests are the test's, so nothing sleeps.

import { statSync, utimesSync, writeFileSync } from 'node:fs'
import { describe, expect, it, onTestFinished } from 'vite-plus/test'
import { useFixture } from '../../packages/engine/test/fixture.ts'
import { App, ORIGIN } from '../test/mcp-app'
import { headers, login, main } from './mcp-token.ts'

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
    // One request, open until the Dono confirmed.
    expect(app.grants).toEqual(['urn:ietf:params:oauth:grant-type:device_code'])
  })

  it('polls a site that does not hold the request, and goes on when it is away for a moment', async () => {
    const app = new App(useFixture())
    const io = app.io()
    let asked = 0
    const answers = [
      () => Promise.reject(new TypeError('fetch failed')),
      () => Promise.resolve(pending()),
      () => app.confirm(/http\S+/.exec(app.out.join('\n'))![0]).then(pending),
    ]
    const pending = () =>
      Response.json({ error: 'authorization_pending' }, { status: 400 })
    const start = app.clock
    await login({
      ...io,
      fetch: ((url: string, init?: RequestInit) =>
        url.endsWith('/oauth/token') && asked < answers.length
          ? answers[asked++]!()
          : io.fetch(url, init)) as typeof fetch,
    })
    expect(app.stored().access_token).toBeTruthy()
    // It kept the interval between requests that came back at once.
    expect(app.clock - start).toBe(15_000)
  })

  it('stops when nobody confirms in time', async () => {
    const app = new App(useFixture())
    const io = app.io()
    await expect(
      login({
        ...io,
        fetch: ((url: string, init?: RequestInit) =>
          url.endsWith('/oauth/token')
            ? Promise.reject(new TypeError('fetch failed'))
            : io.fetch(url, init)) as typeof fetch,
      }),
    ).rejects.toThrow(/expired_token/)
  })

  it('stops when the account that confirmed is gone', async () => {
    const app = new App(useFixture())
    const io = app.io()
    const goneOnceConfirmed = async (url: string, init?: RequestInit) => {
      if (url.endsWith('/oauth/token')) {
        await app.confirm(/http\S+/.exec(app.out.join('\n'))![0])
        app.donos.clear()
      }
      return io.fetch(url, init)
    }
    await expect(
      login({ ...io, fetch: goneOnceConfirmed as typeof fetch }),
    ).rejects.toThrow(/access_denied/)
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
