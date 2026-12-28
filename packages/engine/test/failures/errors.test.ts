import { expect, test } from 'vite-plus/test'
import {
  failure,
  failureReport,
  failures,
  keepFailureReport,
  setFailureState,
} from '../../src/index.ts'
import { asAdmin, signUp } from '../data/accounts.ts'
import { useFixture, type Fixture } from '../fixture.ts'

// Relatórios de falha of errors on a page and on the server (#2929).

const V1 = '20261120.101500-7ac8dd0a4'
const V2 = '20261121.090000-1f2e3d4c5'
const REQUEST = '0f52f556-d2d4-4609-8e2f-dd56d2d4d609'
const line = (file: string, at: number, name?: string) => ({
  file,
  line: at,
  ...(name && { name }),
})
const PAGE = {
  client: 'site',
  operation: 'page',
  code: 'type_error',
  reason: 'empty_value',
  version: V1,
  route: '/_owner/listas/$id',
  device: { engine: 'blink' },
  stack: [
    line('node_modules/react-dom/client.js', 10),
    line('frontend/src/ui/film-list.tsx', 120, 'FilmList'),
    line('frontend/src/ui/shell.tsx', 40),
  ],
}
const SERVER = {
  client: 'server',
  operation: 'request',
  code: 'error',
  version: V1,
  request: REQUEST,
  stack: [line('packages/engine/src/lists/lists.ts', 8, 'filmList')],
}

const keep = (f: Fixture, report: object, who = {}) =>
  f.ok(keepFailureReport({ watchers: [], report }), {}, who)

test.each([
  'anime_json_syntax',
  'anime_json',
  'anime_gzip',
  'anime_xml',
  'anime_private',
])('import failure reports preserve only known codes (%s)', async (code) => {
  const f = useFixture()
  const result = await keep(f, { ...PAGE, operation: 'action', code })
  expect(result.news).toMatchObject({
    code: code === 'anime_private' ? 'error' : code,
  })
})

test('errors are one Falha by our innermost function, whatever its line, and a fixed one comes back', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const { id, news } = await keep(f, PAGE)
  expect(news).toMatchObject({
    code: 'type_error',
    at: 'frontend/src/ui/film-list.tsx FilmList',
  })
  const moved = {
    ...PAGE,
    version: V2,
    stack: [line('frontend/src/ui/film-list.tsx', 131, 'FilmList')],
  }
  await f.ok(setFailureState(1, { state: 'fixed', version: V1 }), {}, admin)
  expect((await keep(f, moved)).news).toMatchObject({ state: 'returned' })
  const elsewhere = [line('frontend/src/ui/film-list.tsx', 9, 'Cover')]
  expect((await keep(f, { ...PAGE, stack: elsewhere })).news).toMatchObject({
    state: 'new',
  })
  expect((await f.ok(failureReport(id), {}, admin))?.report).toMatchObject(PAGE)
})

test('the page’s report and the server’s of the same request are one Falha, counted and told once', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const { as } = await signUp(f, 'lia-sub', 'Lia Nova')
  const page = {
    client: 'site',
    operation: 'action',
    code: 'server_error',
    request: REQUEST,
    version: V1,
  }
  // The server runs it inside her request, and it still says nobody.
  const server = await keep(f, SERVER, as)
  expect(server.news).not.toBeNull()
  const met = await keep(f, page, as)
  expect(met).toMatchObject({ failure: server.failure, news: null })
  // Within minutes the server's only count, and the page of each finds it, in
  // any order.
  const again = ['1', '2'].map((n) => REQUEST.replace('0', n))
  for (const request of again)
    expect(await keep(f, { ...SERVER, request })).toMatchObject({
      id: server.id,
    })
  for (const request of again)
    expect(await keep(f, { ...page, request }, as)).toMatchObject({
      failure: server.failure,
      news: null,
    })
  expect(await f.ok(failures, {}, admin)).toHaveLength(1)
  expect(await f.ok(failure(server.failure), {}, admin)).toMatchObject({
    client: 'server',
    count: 3,
    accounts: 1,
    reports: [
      { account: 'Lia Nova', report: { client: 'site' } },
      { account: null, report: { client: 'server' } },
    ],
  })
})

test('the times it failed while it waited count', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  await keep(f, { ...PAGE, times: 4, waited: 3_600_000 })
  await keep(f, PAGE)
  expect(await f.ok(failures, {}, admin)).toMatchObject([{ count: 5 }])
})

test('the Falha of an error has nothing a client can write: its code is of a list and its place is of ours', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const secret = 'bruno_lima'
  await keep(f, {
    ...PAGE,
    code: `${secret}_error`,
    reason: secret,
    message: secret,
    error: { message: secret },
    request: secret,
    stack: [line(`https://example.org/${secret}.js?token=1`, 1, 'x y')],
  })
  const [only] = await f.ok(failures, {}, admin)
  expect(only).toMatchObject({ code: 'error' })
  expect(only).not.toHaveProperty('at')
  const { reports } = (await f.ok(failure(only!.id), {}, admin))!
  expect(JSON.stringify([only, reports])).not.toContain('bruno')
})

test('TV artwork and motion failures keep only the fixed reasons', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  for (const code of [
    'picture_prefetch',
    'picture_display',
    'motion_unavailable',
    'picture_private',
  ]) {
    const { id } = await keep(f, { ...PAGE, code })
    expect((await f.ok(failureReport(id), {}, admin))?.report.code).toBe(
      code === 'picture_private' ? 'error' : code,
    )
  }
})

test('a video the TV could not play says why, by YouTube’s number or a cause of ours (#4521)', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const { stack: _, reason: __, ...page } = PAGE
  for (const [code, kept] of [
    ['video_refused_150', 'video_refused_150'],
    ['video_no_web_view', 'video_no_web_view'],
    ['video_web_view_gone', 'video_web_view_gone'],
    ['video_no_answer', 'video_no_answer'],
    ['video_failed', 'video_failed'],
    ['video_duna', 'error'],
  ]) {
    const { id } = await keep(f, { ...page, code })
    expect((await f.ok(failureReport(id), {}, admin))?.report.code).toBe(kept)
  }
})

test('an action in Cinemas that failed says why, by a cause of ours', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const { stack: _, reason: __, ...page } = PAGE
  const codes = [
    'cinema_seats_network',
    'cinema_seats_failed',
    'photon_429',
    'photon_timeout',
    'photon_network',
    'photon_response',
    'geolocation_0',
    'geolocation_3',
    'photon_duna',
  ]
  const kept = []
  for (const code of codes) {
    const { id } = await keep(f, { ...page, operation: 'action', code })
    kept.push((await f.ok(failureReport(id), {}, admin))?.report.code)
  }
  expect(kept).toEqual([...codes.slice(0, -1), 'error'])
})

test('the offline edits that a browser’s database refused say why, by a kind of the list (#3491)', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const { stack: _, reason: __, ...page } = PAGE
  const codes = []
  for (const code of ['edits_security_error', 'edits_error', 'edits_duna']) {
    const { id } = await keep(f, { ...page, code })
    codes.push((await f.ok(failureReport(id), {}, admin))?.report.code)
  }
  expect(codes).toEqual(['edits_security_error', 'edits_error', 'error'])
})

test('a query that fails is of who asked for it, not of what runs every query', async () => {
  const f = useFixture()
  const plumbing = [
    line('packages/engine/src/sqlite/Sqlite.ts', 380, 'all'),
    line('packages/engine/src/runtime/Engine.ts', 234, 'run'),
    line('frontend/src/platform/server-env.ts', 280, 'timedEngineRun'),
  ]
  const from = (name: string) => [
    ...plumbing,
    line('frontend/src/platform/watches.ts', 12, name),
  ]
  const kept = async (stack: object[]) =>
    (await keep(f, { ...SERVER, request: undefined, stack })).news?.at
  expect(await kept(from('history'))).toBe(
    'frontend/src/platform/watches.ts history',
  )
  expect(await kept(from('diary'))).toBe(
    'frontend/src/platform/watches.ts diary',
  )
  expect(await kept(plumbing)).toBe('packages/engine/src/sqlite/Sqlite.ts all')
})
