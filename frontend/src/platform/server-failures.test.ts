import { existsSync, mkdirSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { failures, filmCards, makeEngine, type Engine } from '@filmes/engine'
import { DatabaseSync } from 'node:sqlite'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import { failedRequest } from '@filmes/finder/error-facts'
import { notFound, redirect } from '@tanstack/react-router'
import { OWNER_REQUIRED } from '#/content/required'
import { asAdmin } from '../../../packages/engine/test/data/accounts.ts'
import { keptReports } from '../../../packages/engine/test/failures/kept.ts'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import {
  keepMaps,
  sealMap,
  sourceMaps,
  type BuiltMap,
} from '../../server/source-maps'
import { tvOrigin } from '../../test/finder'
import * as engines from './engine'
import { keepServerFailure, serveFailureReports } from './failure-reports'
import * as owners from './owners'
import { serverTimingHeader, timedEngine, withRequestScope } from './server-env'
import {
  receiveServerFailures,
  reportThrown,
  serverFailed,
} from './server-failures'

// What the server says of its own failures, and the stack in our lines (#2929).

const KEY = 'a key of the test'
/** `viewing-AbCdEf12.js` line 1, column 1 is `film-watch.tsx` line 42. */
const MAP: BuiltMap = {
  version: 3,
  file: 'viewing-AbCdEf12.js',
  sourceRoot: '',
  sources: ['frontend/src/ui/film-watch.tsx'],
  sourcesContent: [],
  names: [],
  mappings: 'AAyCA',
  functions: {
    'frontend/src/ui/film-watch.tsx': [
      ['FilmWatch', 10, 90],
      ['play', 40, 50],
      ['stop', 51, 60],
    ],
  },
} as unknown as BuiltMap

function sealed(folder: string) {
  mkdirSync(folder, { recursive: true })
  const name = 'viewing-AbCdEf12.js'
  writeFileSync(join(folder, name), sealMap(name, MAP, KEY))
  return folder
}

async function serverOn(fixture: Fixture) {
  const engine = makeEngine(fixture.vars)
  const app = vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  const owner = vi.spyOn(owners, 'currentOwner').mockResolvedValue(null)
  vi.stubEnv('APP_ORIGIN', tvOrigin)
  vi.stubEnv('FILMES_FAILURE_REPORTS', 'on')
  vi.stubEnv('FILMES_SOURCE_MAPS_KEY', KEY)
  vi.stubEnv('FILMES_SOURCE_MAPS', sealed(join(fixture.root, 'maps')))
  const { readSourceMaps } = await import('./failure-reports')
  readSourceMaps()
  // Each report the server keeps, to wait for.
  const kept: Promise<unknown>[] = []
  receiveServerFailures((...said) => {
    const one = keepServerFailure(...said)
    kept.push(one)
    return one
  })
  onTestFinished(async () => {
    app.mockRestore()
    owner.mockRestore()
    receiveServerFailures(undefined)
    vi.unstubAllEnvs()
    await engine.dispose()
  })
  const admin = await asAdmin(fixture)
  return {
    engine,
    vars: fixture.vars,
    reports: async () => {
      await Promise.all(kept)
      return keptReports(fixture, admin)
    },
    failures: () => fixture.ok(failures, {}, admin),
    /** What a page sends. */
    send: (report: object) =>
      serveFailureReports(
        new Request(tvOrigin + '/api/falhas', {
          method: 'POST',
          headers: {
            origin: tvOrigin,
            'x-forwarded-for': `198.51.100.${Math.ceil(Math.random() * 200)}`,
          },
          body: JSON.stringify({ watchers: [], report }),
        }),
      ),
  }
}

const PAGE = {
  client: 'site',
  operation: 'page',
  code: 'type_error',
  stack: ['viewing-AbCdEf12.js:1:1', 'other-AbCdEf12.js:2:30'],
}

test('a page’s built lines become our file, line and function, and what no map knows stays built', async () => {
  const { send, reports, failures: known } = await serverOn(useFixture())
  expect((await send(PAGE)).status).toBe(204)
  const [kept] = await reports()
  expect(kept!.report.stack).toEqual([
    { file: 'frontend/src/ui/film-watch.tsx', line: 42, name: 'play' },
    { file: 'other-AbCdEf12.js', line: 2, column: 30 },
  ])
  expect(await known()).toMatchObject([
    { at: 'frontend/src/ui/film-watch.tsx play' },
  ])
})

test('a page says neither a place of ours nor a failure of the server', async () => {
  const { send, reports, failures: known } = await serverOn(useFixture())
  const forged = [
    { file: 'frontend/src/bruno.ts', line: 1, name: 'bruno' },
    'frontend/bruno.ts:1:1',
    'https://example.org/bruno.js?key=1:1:1',
  ]
  expect((await send({ ...PAGE, stack: forged })).status).toBe(204)
  expect(JSON.stringify([await reports(), await known()])).not.toContain(
    'bruno',
  )
  expect((await send({ ...PAGE, client: 'server' })).status).toBe(400)
})

test('a crash of the app says our Kotlin, whatever number its lambda has, and a page says none', async () => {
  const { send, reports, failures: known } = await serverOn(useFixture())
  const crash = (stack: string[], given = {}) =>
    send({
      client: 'phone',
      operation: 'crash',
      code: 'illegal_state_exception',
      stack,
      waited: 60_000,
      ...given,
    })
  const top = 'java.util.ArrayList.get(ArrayList.java:437)'
  const ours = (n: number, line: number) =>
    `cloud.temestudo.finder.FinderStore$sync$${n}.invoke(FinderStore.kt:${line})`
  await crash([top, ours(1, 540)])
  await crash([top, ours(2, 561)], { film: 'tt9000101' })
  await crash(['librivulet-engine.so:4096:'], {
    client: 'tv',
    code: 'native_crash',
  })
  await crash([ours(1, 540)], { client: 'site', code: 'bruno_exception' })
  const kotlin =
    'packages/finder/modules/finder-device/android/src/main/java/cloud/temestudo/finder/FinderStore.kt'
  const kept = (await reports()).map(({ report }) => [
    report.client,
    report.code,
    report.stack,
  ])
  expect(kept).toHaveLength(4)
  expect(kept).toEqual(
    expect.arrayContaining([
      [
        'phone',
        'illegal_state_exception',
        [
          { file: 'java/util/ArrayList.java', line: 437, name: 'get' },
          { file: kotlin, line: 540, name: 'sync' },
        ],
      ],
      ['tv', 'native_crash', [{ file: 'librivulet-engine.so', line: 4096 }]],
      ['site', 'error', undefined],
    ]),
  )
  expect((await known()).filter(({ at }) => at === `${kotlin} sync`)).toEqual([
    expect.objectContaining({ client: 'phone', count: 2 }),
  ])
})

test('a failure of the server is kept once for its request, with nothing the error said', async () => {
  const { reports } = await serverOn(useFixture())
  const secret = 'bruno@example.org saw https://example.org/f.mkv?token=T0K3N'
  const request = withRequestScope(() => {
    const first = serverFailed(new TypeError(secret))
    // What follows it is the same failure.
    expect(serverFailed(new Error('again'))).toBe(first)
    return first
  }, 'GET /u/bruno')
  const kept = await reports()
  expect(kept).toMatchObject([
    {
      account: null,
      report: {
        client: 'server',
        operation: 'request',
        code: 'type_error',
        request,
      },
    },
  ])
  expect(JSON.stringify(kept)).not.toMatch(/bruno|T0K3N|example/)
})

test('an engine run that breaks is a failure of the server, and a refusal is none', async () => {
  const { engine, reports, vars } = await serverOn(useFixture())
  const app: Engine = timedEngine(engine)
  await withRequestScope(async () => {
    await app.run(failures)
  })
  expect(await reports()).toEqual([])
  const db = new DatabaseSync(vars.FILMES_BANCO!)
  db.exec('PRAGMA foreign_keys = OFF; DROP TABLE filmes')
  db.close()
  await withRequestScope(() => app.run(filmCards(['tt9000301'])))
  expect(await reports()).toMatchObject([
    { report: { code: 'sqlite_error', reason: 'database_schema' } },
  ])
})

test('with the reports’ database locked, the page gets a 503 that says nothing to report', async () => {
  const { engine, vars, failures: known } = await serverOn(useFixture())
  vi.spyOn(engines, 'appEngine').mockReturnValue(timedEngine(engine))
  withRequestScope(() => serverFailed(new Error('first')))
  await known()
  const db = new DatabaseSync(
    vars.FILMES_REPORTS_DB ??
      vars.FILMES_BANCO!.replace(/\.sqlite$/, '-reports.sqlite'),
  )
  db.exec('BEGIN EXCLUSIVE')
  const request = new Request(tvOrigin + '/api/falhas', {
    method: 'POST',
    headers: { origin: tvOrigin, 'x-forwarded-for': '203.0.113.9' },
    body: JSON.stringify({ watchers: [], report: PAGE }),
  })
  const said = await withRequestScope(async () => {
    const answer = await serveFailureReports(request)
    return [answer.status, serverTimingHeader([])]
  }, 'POST /api/falhas')
  db.close()
  expect(said).toEqual([503, undefined])
  expect(await known()).toHaveLength(1)
})

test('someone who gave up, and a report that fails, are no failure', async () => {
  const { reports } = await serverOn(useFixture())
  const gone = new AbortController()
  gone.abort()
  withRequestScope(
    () => void serverFailed(new Error('closed')),
    'GET /',
    gone.signal,
  )
  serverFailed(new DOMException('stopped', 'AbortError'))
  withRequestScope(
    () => void serverFailed(new Error('full')),
    'POST /api/falhas',
  )
  expect(await reports()).toEqual([])
})

test('off, the server keeps none', async () => {
  const { reports } = await serverOn(useFixture())
  vi.stubEnv('FILMES_FAILURE_REPORTS', 'off')
  serverFailed(new Error('x'))
  expect(await reports()).toEqual([])
})

test('the maps are read only with their key, and the last week’s stay', () => {
  const { root } = useFixture()
  const built = sealed(join(root, 'built'))
  const kept = join(root, 'kept')
  const line = ['viewing-AbCdEf12.js:1:1']
  const file = 'viewing-AbCdEf12.js'
  expect(sourceMaps([built])(line)).toEqual([{ file, line: 1, column: 1 }])
  expect(sourceMaps([built], 'another')(line)).toEqual([
    { file, line: 1, column: 1 },
  ])
  keepMaps(built, kept)
  expect(sourceMaps([kept], KEY)(line)[0]).toMatchObject({ line: 42 })
  // A build that has it no more.
  const later = sealed(join(root, 'later'))
  const old = new Date(Date.now() - 8 * 86_400_000)
  writeFileSync(join(kept, 'gone.js'), '')
  utimesSync(join(kept, 'gone.js'), old, old)
  keepMaps(later, kept)
  expect(sourceMaps([kept], KEY)(line)[0]).toMatchObject({ line: 42 })
  expect(existsSync(join(kept, 'gone.js'))).toBe(false)
})

test('a server function that throws gives the page the number alone, and an expected refusal goes as it is', async () => {
  const { reports } = await serverOn(useFixture())
  const thrown = (error: unknown) =>
    withRequestScope(() =>
      reportThrown(() => Promise.reject(error)).catch(
        (given: unknown) => given,
      ),
    )
  for (const expected of [
    new Error(OWNER_REQUIRED),
    new Error('Forbidden'),
    redirect({ href: '/entrar' }),
    notFound(),
    new Response(null, { status: 409 }),
  ])
    expect(await thrown(expected)).toBe(expected)
  expect(await reports()).toEqual([])
  const given = (await thrown(new Error('bruno'))) as Error
  const [kept] = await reports()
  expect(given.message).toBe(failedRequest(kept!.report.request!))
  expect(await withRequestScope(() => reportThrown(async () => 1))).toBe(1)
})
