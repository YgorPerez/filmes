// An agent's login on the site (#4069), against the app's own login (`test/mcp-app.ts`).

import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { makeEngine, type PlaybackCohort } from '@filmes/engine'
import type { setResponseHeader } from '@tanstack/react-start/server'
import { expect, it, onTestFinished, vi } from 'vite-plus/test'
import { makeAdmin } from '../../packages/engine/test/data/accounts.ts'
import { personalPlayback } from '../test/finder'
import { useFixture, type Fixture } from '../../packages/engine/test/fixture.ts'
import {
  askPlaybackReport,
  type PlaybackQuestion,
} from '../src/content/operations-page'
import * as engines from '../src/platform/engine'
import * as owners from '../src/platform/owners'
import { App, ORIGIN } from '../test/mcp-app'
import { deviceLogin, load } from './mcp-token.ts'
import { siteLogin } from './site-login.ts'

// What the compiler and the router do around a server function: its middleware finds who asks in the browser's request,
// then it checks what was sent and runs.
const getRequest = vi.hoisted(() => vi.fn<() => Request>())
vi.mock('@tanstack/react-start/server', async (original) => ({
  ...(await original<object>()),
  getRequest,
  setResponseHeader: vi.fn<typeof setResponseHeader>(),
}))
type Next = (more: { context: object }) => Promise<unknown>
type Middleware = {
  options: { server: (call: { next: Next; data: unknown }) => Promise<unknown> }
}
vi.mock('@tanstack/react-start', async (original) => ({
  ...(await original<object>()),
  createServerFn: () => {
    let check = (value: unknown) => value
    let around: Middleware[] = []
    const built = {
      middleware: (list: Middleware[]) => {
        around = list
        return built
      },
      validator: (next: typeof check) => {
        check = next
        return built
      },
      handler:
        (run: (call: { context: object; data: unknown }) => unknown) =>
        ({ data }: { data?: unknown } = {}) => {
          const from = async (at: number, context: object): Promise<unknown> =>
            at === around.length
              ? run({ context, data: check(data) })
              : around[at]!.options.server({
                  data,
                  next: (more) => from(at + 1, { ...context, ...more.context }),
                })
          return from(0, {})
        },
    }
    return built
  },
}))

function terminal(app: App) {
  onTestFinished(() => {
    process.exitCode = undefined
  })
  const run = async (...argv: string[]) => {
    app.out.length = 0
    app.err.length = 0
    process.exitCode = undefined
    await siteLogin(argv, app.authorizing())
    return { out: app.out.join('\n'), err: app.err.join('\n') }
  }
  return { app, file: app.file, run }
}

it('signs a browser in once the Dono confirms the code, and leaves nothing after the end', async () => {
  const { app, file, run } = terminal(new App(useFixture()))
  const { out } = await run('login', file)
  expect(out).toMatch(/oauth\/device\?user_code=[B-Z]{4}-[B-Z]{4}/)
  expect(out).toContain('Autorizado.')
  expect(statSync(file).mode & 0o777).toBe(0o600)
  const tokens = load(file)!
  expect(out).not.toContain(tokens.access_token)
  expect(out).not.toContain(tokens.refresh_token)

  const { out: url } = await run('link', file, '/para-ver')
  expect(url.startsWith(`${ORIGIN}/auth/app?chave=`)).toBe(true)
  const opened = await app.fetch(url)
  expect(opened.headers.get('location')).toBe('/para-ver')
  expect(opened.headers.get('set-cookie')).toBeTruthy()

  // Only the site: the MCP refuses it.
  expect(
    await app.status({ Authorization: `Bearer ${tokens.access_token}` }),
  ).toBe(403)

  expect((await run('end', file)).out).toBe('Acesso encerrado.')
  expect(existsSync(file)).toBe(false)
  await expect(
    app.auth.oauth!.verifyAccessToken(tokens.access_token),
  ).rejects.toThrow(/invalid or expired/)
})

it('confirms a code this agent asked for, and only for the app it names', async () => {
  const { app, file, run } = terminal(new App(useFixture()))
  await run('login', file)
  let shown = (_code: string) => {}
  const code = new Promise<string>((resolve) => (shown = resolve))
  const io = app.io(async () => {
    await new Promise((resolve) => setImmediate(resolve))
  })
  const asked = deviceLogin(
    {
      ...io,
      print: (line) => shown(/^Código: (\S+)/m.exec(line)![1]!),
    },
    { client: 'Celular de teste', scope: 'finder' },
  )

  const { err } = await run('approve', file, await code, 'Outro aplicativo')
  expect(err).toContain('not confirmed')
  expect(process.exitCode).toBe(1)

  const { out } = await run('approve', file, await code, 'Celular de teste')
  expect(out).toBe('Confirmado.')
  expect((await asked).access_token).toBeTruthy()

  expect(
    (await run('approve', file, 'BBBB-BBBB', 'Celular de teste')).err,
  ).toContain('no code BBBB-BBBB waiting')
  expect((await run('approve', file, 'BBBB-BBBB')).err).toContain('Usage')
})

it('keeps one login a file, outside the repository, and the file until the site ended it', async () => {
  const { app, file, run } = terminal(new App(useFixture()))
  expect(
    (await run('login', join(import.meta.dirname, 'login.json'))).err,
  ).toContain('outside the repository')
  await run('login', file)
  expect((await run('login', file)).err).toContain('end it first')

  app.err.length = 0
  await siteLogin(['end', file], {
    ...app.io(),
    fetch: (async () => new Response(null, { status: 502 })) as typeof fetch,
  })
  expect(app.err.join()).toContain('502')
  expect(process.exitCode).toBe(1)
  expect(existsSync(file)).toBe(true)
})

it('says how to use it, and that there is no login', async () => {
  const { file, run } = terminal(new App(useFixture()))
  expect((await run('login')).err).toContain('Usage')
  expect(process.exitCode).toBe(2)
  expect((await run('link', file, '/')).err).toContain('no login')
  expect((await run('end', file)).err).toContain('no login')
})

const code = 'a'.repeat(32)
const report = ORIGIN + '/api/pessoal/diagnostico'

it('refuses a code on its own and a signed-in viewer claiming to be the investigator', async () => {
  const { app, file, run } = terminal(new App(useFixture()))
  const ask = (authorization?: string) =>
    app.fetch(report, {
      method: 'POST',
      headers: authorization ? { authorization } : {},
      body: JSON.stringify({ code, owner: { admin: true } }),
    })
  expect((await ask()).status).toBe(401)
  await run('login', file)
  const token = load(file)!.access_token
  expect((await ask('Bearer ' + token)).status).toBe(403)
  const denied = await run('timeline', file, code)
  expect(denied.out).toBe('')
  expect(denied.err).toContain('403')
  expect(denied.err).not.toContain(code)
})

it('returns only anonymous ordered evidence for the chosen sample through an authorized machine login', async () => {
  const fixture = useFixture()
  makeAdmin(fixture, 'bruno')
  const { app, file, run } = terminal(new App(fixture))
  await run('login', file)
  const { post } = personalPlayback(fixture)
  const entries = [
    { type: 'started', trigger: 'play', order: 1, at: 0 },
    { type: 'gap', order: 4, at: 120 },
    { type: 'ended', order: 5, at: 180 },
  ]
  const tell = (
    id: string,
    sample: string,
    day: string,
    events: object[] = entries,
  ) =>
    post('desfecho', {
      start: {
        id,
        mode: 'phone',
        sample,
        events: [],
        timeline: { day, entries: events },
      },
    })
  const control = 'b'.repeat(32)
  const expired = 'c'.repeat(32)
  expect((await tell(code, 'real', '2026-11-14')).status).toBe(204)
  expect((await tell(control, 'cold', '2026-11-20')).status).toBe(204)
  expect((await tell(expired, 'real', '2026-11-13')).status).toBe(400)
  const read = async (id: string, ...options: string[]) => {
    const result = await run('timeline', file, id, ...options)
    expect(result.err).toBe('')
    const report: unknown = JSON.parse(result.out)
    if (
      !report ||
      typeof report !== 'object' ||
      !('parts' in report) ||
      !Array.isArray(report.parts)
    )
      throw new Error('Expected a playback report with a parts array')
    return report
  }
  const privateCode = 'd'.repeat(32)
  const contaminated = [
    { ...entries[0], url: 'https://private.invalid', title: 'private' },
  ]
  expect(
    (await tell(privateCode, 'real', '2026-11-20', contaminated)).status,
  ).toBe(400)
  expect(await read(privateCode)).toEqual({ parts: [] })
  const real = await read(code)
  expect(real.parts).toMatchObject([
    {
      sample: 'real',
      part: 'whole',
      mode: 'phone',
      entries,
      missing: expect.arrayContaining(['motion', 'sound']),
    },
  ])
  expect(JSON.stringify(real)).not.toContain(code)
  const cut = 'e'.repeat(32)
  await tell(cut, 'real', '2026-11-20', entries.slice(0, 2))
  expect((await read(cut)).parts).toMatchObject([{ cutOff: false }])
  expect((await post('desfecho', { cut: { id: cut } })).status).toBe(204)
  expect((await read(cut)).parts).toMatchObject([{ cutOff: true }])
  expect(await read(expired)).toEqual({ parts: [] })
  expect(await read(control)).toEqual({ parts: [] })
  expect((await read(control, '--controls')).parts).toMatchObject([
    { sample: 'cold' },
  ])
  expect(await read(code, '--controls')).toEqual({ parts: [] })
  const response = await app.fetch(report, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + load(file)!.access_token },
    body: JSON.stringify({ code }),
  })
  expect(response.headers.get('cache-control')).toContain('no-store')
  expect(await response.json()).toEqual(real)
  const invalid = await run('timeline', file, 'private')
  expect(invalid.err).toContain('400')
  expect(invalid.err).not.toContain('private')
  const token = load(file)!.access_token
  await run('end', file)
  const revoked = await app.fetch(report, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token },
    body: JSON.stringify({ code }),
  })
  expect(revoked.status).toBe(401)
})

/** Made-up plays of one week that is final on the fixture's day. */
function madeUp(fixture: Fixture, groups: [number, object?][]) {
  const db = new DatabaseSync(join(fixture.root, 'filmes-speed.sqlite'))
  // The question that made the file split the week already, with nobody in it.
  db.exec('DELETE FROM cohort_weeks')
  for (const [count, more] of groups) {
    const play = {
      day: '2026-11-03',
      control: 0,
      mode: 'phone',
      version: '1150',
      route: 'debrid',
      opening: 'start',
      verdict: 'passed',
      ...more,
    }
    db.prepare(
      'INSERT INTO playback_cohorts VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(...Object.values(play), count)
  }
  db.close()
}

it('compares protected groups with the same authorized login, and names what it dropped', async () => {
  const fixture = useFixture()
  makeAdmin(fixture, 'bruno')
  const { file, run } = terminal(new App(fixture))
  await run('login', file)
  const read = async (...options: string[]) => {
    const { out, err } = await run('cohorts', file, ...options)
    expect(err).toBe('')
    return (JSON.parse(out) as { cohort: PlaybackCohort }).cohort
  }
  expect((await read()).totals).toBeNull()
  madeUp(fixture, [
    [40],
    [40, { mode: 'computer' }],
    [3, { mode: 'computer', version: '1151' }],
    [25, { control: 1 }],
  ])
  const dimensions = ['--version', '1150', '--route', 'debrid']
  expect(
    await read('--mode', 'phone', ...dimensions, '--opening', 'start'),
  ).toMatchObject({ dropped: [], totals: { plays: 40, passed: 40 } })
  expect(await read('--mode', 'computer', '--version', '1151')).toMatchObject({
    asked: { mode: 'computer', version: 1151 },
    applied: { mode: 'computer' },
    dropped: ['version'],
    totals: { plays: 40 },
  })
  expect(await read('--controls')).toMatchObject({ totals: { plays: 25 } })
  expect(await read()).toMatchObject({ totals: { plays: 80 } })
})

it('compares nothing for who is no investigator, nor what is not in the vocabulary', async () => {
  const fixture = useFixture()
  const { app, file, run } = terminal(new App(fixture))
  const ask = (body: object, authorization?: string) =>
    app.fetch(report, {
      method: 'POST',
      headers: authorization ? { authorization } : {},
      body: JSON.stringify(body),
    })
  expect((await ask({ cohort: {} })).status).toBe(401)
  await run('login', file)
  const mine = 'Bearer ' + load(file)!.access_token
  expect((await ask({ cohort: {} }, mine)).status).toBe(403)
  const denied = await run('cohorts', file)
  expect(denied.out).toBe('')
  expect(denied.err).toContain('403')

  makeAdmin(fixture, 'bruno')
  expect((await ask({ cohort: {} }, mine)).status).toBe(200)
  for (const body of [
    { cohort: { mode: 'private' } },
    { cohort: { route: 'https://private.invalid' } },
    { cohort: { opening: 'play' } },
    { cohort: { version: '1150' } },
    { cohort: { version: 1.5 } },
    { cohort: { day: '2026-11-03' } },
    { cohort: { constructor: 'x' } },
    { cohort: [] },
    { cohort: null },
    { cohort: {}, code },
    { cohort: {}, day: '2026-11-03' },
    { cohort: {}, controls: 'yes' },
  ])
    expect((await ask(body, mine)).status).toBe(400)
  expect((await run('cohorts', file, '--version', 'x')).err).toContain('400')
  expect((await run('cohorts', file, '--day', '1')).err).toContain('Usage')
})

/** Timelines as the file keeps them, even one past its day that no sweep took
 * yet. */
function keptTimelines(
  fixture: Fixture,
  rows: [id: string, part: string, mode: string, day: string][],
) {
  const db = new DatabaseSync(join(fixture.root, 'filmes-speed.sqlite'))
  const keep = db.prepare(
    `INSERT INTO playback_timelines (id, part, mode, sample, control, day, ordinal, entries)
     VALUES (?, ?, ?, 'real', 0, ?, 1, ?)`,
  )
  for (const row of rows)
    keep.run(
      ...row,
      JSON.stringify([{ type: 'started', trigger: 'play', order: 1, at: 0 }]),
    )
  db.close()
}

it('answers Operações with what it answers the command, whoever asks and whatever is asked', async () => {
  const fixture = useFixture()
  const { app, file, run } = terminal(new App(fixture))
  const engine = makeEngine(fixture.vars)
  await run('login', file)
  const authorization = 'Bearer ' + load(file)!.access_token
  // The same login in a browser, which the site itself recognizes.
  const opened = await app.fetch((await run('link', file, '/operacoes')).out)
  const cookie = opened.headers
    .getSetCookie()
    .map((kept) => kept.split(';')[0]!)
    .join('; ')
  getRequest.mockImplementation(
    () => new Request(ORIGIN + '/_serverFn/test', { headers: { cookie } }),
  )
  const spies = [
    vi.spyOn(engines, 'appEngine').mockReturnValue(engine),
    vi
      .spyOn(owners, 'currentOwner')
      .mockImplementation((request) => app.auth.current(request)),
  ]
  onTestFinished(async () => {
    for (const spy of spies) spy.mockRestore()
    await engine.dispose()
  })
  const inPanel = (question: object) =>
    askPlaybackReport({ data: question as PlaybackQuestion })
  const both = async (question: object) => {
    const command = await app.fetch(report, {
      method: 'POST',
      headers: { authorization },
      body: JSON.stringify(question),
    })
    const panel = await inPanel(question)
    expect(panel).toEqual({
      status: command.status,
      ...((await command.json()) as object),
    })
    expect(JSON.stringify(panel)).not.toContain(code)
    return panel
  }

  // Signed in, and no admin.
  expect(await both({ code })).toEqual({ status: 403, error: 'forbidden' })
  expect((await both({ cohort: {} })).status).toBe(403)

  makeAdmin(fixture, 'bruno')
  const { post } = personalPlayback(fixture)
  const told = await post('desfecho', {
    start: {
      id: code,
      mode: 'phone',
      sample: 'real',
      events: [],
      timeline: {
        day: '2026-11-14',
        entries: [
          { type: 'started', trigger: 'play', order: 1, at: 0 },
          { type: 'gap', order: 4, at: 120 },
        ],
      },
    },
  })
  expect(told.status).toBe(204)
  expect((await both({ code })).parts).toHaveLength(1)
  expect(await both({ code, controls: true })).toEqual({
    status: 200,
    parts: [],
  })
  expect((await both({ code: 'e'.repeat(32) })).parts).toEqual([])

  const cast = 'c'.repeat(32)
  const expired = 'd'.repeat(32)
  keptTimelines(fixture, [
    [cast, 'sender', 'cast', '2026-11-20'],
    [cast, 'receiver', 'cast', '2026-11-20'],
    [expired, 'whole', 'phone', '2026-11-12'],
  ])
  expect((await both({ code: cast })).parts?.map(({ part }) => part)).toEqual([
    'sender',
    'receiver',
  ])
  expect(await both({ code: expired })).toEqual({ status: 200, parts: [] })
  expect((await both({ code: 'private' })).status).toBe(400)

  expect((await both({ cohort: {} })).cohort?.totals).toBeNull()
  madeUp(fixture, [
    [40],
    [40, { mode: 'computer' }],
    [3, { mode: 'computer', version: '1151' }],
    [25, { control: 1 }],
  ])
  for (const cohort of [
    {},
    { mode: 'phone', version: 1150, route: 'debrid', opening: 'start' },
    { mode: 'computer', version: 1151 },
    { mode: 'cast' },
  ])
    for (const controls of [false, true])
      expect((await both({ cohort, controls })).cohort?.mayOmit).toBe(true)
  for (const question of [
    { cohort: { version: Number.NaN } },
    { cohort: { day: '2026-11-03' } },
    { cohort: {}, code },
  ])
    expect((await both(question)).status).toBe(400)

  // Nobody signed in: the command says so, and the panel tells no more than
  // that she may not ask.
  getRequest.mockImplementation(() => new Request(ORIGIN + '/_serverFn/test'))
  expect(await inPanel({ code })).toEqual({ status: 403, error: 'forbidden' })
  const nobody = await app.fetch(report, {
    method: 'POST',
    body: JSON.stringify({ code }),
  })
  expect(nobody.status).toBe(401)
})
