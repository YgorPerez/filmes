import { expect, test } from 'vite-plus/test'
import {
  failure,
  failureReport,
  failures,
  keepFailureReport,
} from '../../src/index.ts'
import { asAdmin, signUp } from '../data/accounts.ts'
import { useFixture, type Fixture } from '../fixture.ts'

// A screen that took too long to open (#3167): one Falha for each route, with the time in each report.

const SLOW = {
  client: 'site',
  operation: 'page',
  code: 'slow',
  route: '/filme/$id/',
  took: 4210,
  version: '20261120.101500-7ac8dd0a4',
  film: 'tt9000102',
  device: { engine: 'blink' },
}

const keep = (f: Fixture, change: object = {}, who = {}) =>
  f.ok(
    keepFailureReport({ watchers: [], report: { ...SLOW, ...change } }),
    {},
    who,
  )

test('the same slow screen adds up in one Falha with its route, and each report says how long it took', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const lia = await signUp(f, 'lia-sub', 'Lia Nova')
  const first = await keep(f)
  const second = await keep(f, { film: 'tt9000301', took: 9800.4 }, lia.as)
  expect(second).toMatchObject({ failure: first.failure, news: null })
  await keep(f, { route: '/explorar' })
  await keep(f, { client: 'tv' })

  const list = await f.ok(failures, {}, admin)
  expect(
    list.map(({ client, code, route, count }) => [client, code, route, count]),
  ).toEqual([
    ['site', 'slow', '/filme/$id/', 2],
    ['tv', 'slow', '/filme/$id/', 1],
    ['site', 'slow', '/explorar', 1],
  ])
  const { reports } = (await f.ok(failure(first.failure), {}, admin))!
  expect(reports.map(({ report }) => report.took)).toEqual([9800, 4210])
})

test('a slow screen says where its time went, and only what the client knows', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const report = async (change: object) =>
    (await f.ok(failureReport((await keep(f, change)).id), {}, admin))!.report
  expect(
    await report({
      redirect: 2604.2,
      answer: 3900.4,
      serverWait: 2700,
      server: 3100,
      after: 310,
    }),
  ).toMatchObject({
    took: 4210,
    redirect: 2604,
    answer: 3900,
    serverWait: 2700,
    server: 3100,
    after: 310,
  })
  const unknown = await report({
    client: 'tv',
    answer: 3900,
    server: '3100',
    after: -1,
    serverWait: 'casas',
    redirect: 'https://example.org/',
  })
  expect(unknown.answer).toBe(3900)
  expect(unknown).not.toHaveProperty('server')
  expect(unknown).not.toHaveProperty('after')
  expect(unknown).not.toHaveProperty('serverWait')
  expect(unknown).not.toHaveProperty('redirect')
})

test('a report of slowness says no address, and only a page is slow', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const report = async (id: number) =>
    (await f.ok(failureReport(id), {}, admin))!.report
  const { id } = await keep(f, { route: '/explorar?q=duna', took: -1 })
  expect(await report(id)).not.toHaveProperty('route')
  expect(await report(id)).not.toHaveProperty('took')
  const other = await keep(f, { operation: 'playback' })
  expect((await report(other.id)).code).toBe('error')
})

test('the route tells no other kind of failure apart', async () => {
  const f = useFixture()
  const error = { code: 'type_error', took: undefined }
  const { failure: id } = await keep(f, error)
  expect(await keep(f, { ...error, route: '/explorar' })).toMatchObject({
    failure: id,
  })
})

test('the admins read which screen is slow', async () => {
  const f = useFixture()
  await asAdmin(f)
  const { news } = await keep(f)
  expect(news).toMatchObject({ code: 'slow', route: '/filme/$id/' })
})

test('a slow playback start keeps took, file and steps under playback/slow_start', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const { id } = await f.ok(
    keepFailureReport({
      watchers: [],
      report: {
        client: 'site',
        operation: 'playback',
        code: 'slow_start',
        took: 9420.6,
        film: 'tt9000102',
        file: { name: 'Mare.Baixa.2012.1080p.mkv', provider: 'torrentio' },
        steps: [
          { step: 'start', ago: 9420, duration: 4100, reason: 'success' },
        ],
      },
    }),
  )
  const kept = (await f.ok(failureReport(id), {}, admin))!.report
  expect(kept).toMatchObject({
    operation: 'playback',
    code: 'slow_start',
    took: 9421,
    file: { name: 'Mare.Baixa.2012.1080p.mkv', provider: 'torrentio' },
    steps: [{ step: 'start', ago: 9420, duration: 4100, reason: 'success' }],
  })
})

test('a screen with low FPS adds up by route and keeps bounded fps metrics', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const base = {
    client: 'phone',
    operation: 'page',
    code: 'low_fps',
    route: '/explorar',
    fps: {
      low: 18.4,
      mean: 42.6,
      worst: 95.2,
      ms: 2400,
      frames: 90,
      late: 2,
      launch: 9_000_000_000,
      open: 3100,
      refresh: 59.94,
    },
  }
  const first = await f.ok(keepFailureReport({ watchers: [], report: base }))
  const other = await f.ok(
    keepFailureReport({
      watchers: [],
      report: { ...base, route: '/filme/$id/' },
    }),
  )
  expect(other.failure).not.toBe(first.failure)
  expect(
    (await f.ok(failureReport(first.id), {}, admin))!.report,
  ).toMatchObject({
    operation: 'page',
    code: 'low_fps',
    route: '/explorar',
    fps: {
      low: 18,
      mean: 43,
      worst: 95,
      ms: 2400,
      frames: 90,
      late: 2,
      launch: 86_400_000,
      open: 3100,
      refresh: 60,
    },
  })

  const list = await f.ok(failures, {}, admin)
  expect(list.map(({ client, code, route }) => [client, code, route])).toEqual([
    ['phone', 'low_fps', '/filme/$id/'],
    ['phone', 'low_fps', '/explorar'],
  ])

  const bad = await f.ok(
    keepFailureReport({
      watchers: [],
      report: {
        ...base,
        route: '/voce',
        fps: { low: -1, mean: 1001, worst: Number.POSITIVE_INFINITY, ms: -5 },
      },
    }),
  )
  expect(
    (await f.ok(failureReport(bad.id), {}, admin))!.report,
  ).not.toHaveProperty('fps')
})
