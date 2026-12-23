import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import {
  childBirthYearSet,
  failure,
  failureNews,
  failureReports,
  failures,
  keepFailureReport,
  sendFailureNews,
  setFailureState,
  setPushKinds,
  subscribePush,
  type NotificationSend,
  type RunOptions,
} from '../../src/index.ts'
import { asAdmin, signUp } from '../data/accounts.ts'
import { useFixture, type Fixture } from '../fixture.ts'

// Falhas (#2927): the Relatórios de falha joined by what failed technically, with a state that outlives them.

const V1 = '20261120.101500-7ac8dd0a4'
const V2 = '20261121.090000-1f2e3d4c5'
const V3 = '20261122.090000-0a1b2c3d4'

const REPORT = {
  client: 'site',
  operation: 'playback',
  code: 'media_error_4',
  version: V1,
  film: 'tt9000102',
  device: { browser: 'brave', browserVersion: '143.0', engine: 'blink' },
}

const keep = (
  f: Fixture,
  change: object = {},
  who?: RunOptions,
  day?: string,
) =>
  f.ok(
    keepFailureReport({ watchers: [], report: { ...REPORT, ...change } }),
    day === undefined ? {} : { FILMES_HOJE: day },
    who,
  )

/** Its numbers in `config/limits.toml`, for one test. */
const limits = (f: Fixture, numbers: Record<string, number>) => {
  const file = join(f.config, 'limits.toml')
  let text = readFileSync(file, 'utf8')
  for (const [key, value] of Object.entries(numbers))
    text = text.replace(new RegExp(`^${key} = \\d+`, 'm'), `${key} = ${value}`)
  writeFileSync(file, text)
}

test('equal failures are one, whatever the title, the Conta and the browser’s version, with its count, Contas and versions', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const lia = await signUp(f, 'lia-sub', 'Lia Nova')
  const caio = await signUp(f, 'caio-sub', 'Caio Novo')

  const first = await keep(f, { version: V2 }, lia.as)
  await keep(f, { film: 'tt9000301', version: V3 }, lia.as, '2026-11-22')
  const device = {
    ...REPORT.device,
    browser: 'chrome',
    browserVersion: '142.0',
  }
  await keep(f, { version: V1, device }, caio.as, '2026-11-22')
  await keep(f, {}, undefined, '2026-11-22')

  const [one, ...others] = await f.ok(
    failures,
    { FILMES_HOJE: '2026-11-22' },
    admin,
  )
  expect(others).toEqual([])
  expect(one).toEqual({
    id: first.failure,
    lacking: [],
    client: 'site',
    operation: 'playback',
    code: 'media_error_4',
    engine: 'blink',
    state: 'new',
    fixedIn: null,
    count: 4,
    accounts: 2,
    vouched: true,
    firstVersion: V1,
    lastVersion: V3,
    firstOn: '2026-11-20',
    lastOn: '2026-11-22',
  })

  const read = await f.ok(
    failure(one!.id),
    { FILMES_HOJE: '2026-11-22' },
    admin,
  )
  expect(read).toMatchObject(one!)
  expect(read!.reports.map((r) => [r.account, r.failure])).toEqual([
    [null, one!.id],
    ['Caio Novo', one!.id],
    ['Lia Nova', one!.id],
    ['Lia Nova', one!.id],
  ])
  expect(await f.ok(failure(one!.id + 1), {}, admin)).toBeNull()
})

test('a failure says whether the server or a Conta ever reported it, or only someone nameless', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const lia = await signUp(f, 'lia-sub', 'Lia Nova')
  const { failure: id } = await keep(f)
  const vouched = async (number = id, day?: string) =>
    (await f.ok(failure(number), day ? { FILMES_HOJE: day } : {}, admin))!
      .vouched
  expect(await vouched()).toBe(false)
  // A child's says nothing of the Conta that keeps her: it looks a visitor's.
  await f.ok(
    childBirthYearSet({ person: 'teo', birthYear: 2016 }),
    {},
    { owner: 'bruno' },
  )
  await f.ok(
    keepFailureReport({ watchers: ['teo'], report: REPORT }),
    {},
    lia.as,
  )
  expect(await vouched()).toBe(false)
  await keep(f, { film: 'tt9000301' }, lia.as)
  await keep(f)
  expect(await vouched()).toBe(true)
  expect(await vouched(id, '2027-03-01')).toBe(true)
  const server = { client: 'server', operation: 'request', code: 'error' }
  expect(await vouched((await keep(f, server)).failure)).toBe(true)
})

test('another client, code or browser engine is another failure, and the one that reached more Contas comes first', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const lia = await signUp(f, 'lia-sub', 'Lia Nova')
  await keep(f)
  await keep(f, { client: 'tv' })
  await keep(f, { code: 'no_source' }, lia.as)
  await keep(f, { device: { engine: 'webkit' } })
  await keep(f, { device: undefined })

  const list = await f.ok(failures, {}, admin)
  expect(list).toHaveLength(5)
  expect(list[0]).toMatchObject({ code: 'no_source', accounts: 1 })
})

test('a fixed failure comes back only with a report of a later version', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const { failure: id, news } = await keep(f, { version: V1 })
  expect(news).toMatchObject({ failure: id, state: 'new', version: V1 })
  const state = async () => (await f.ok(failure(id), {}, admin))!.state

  for (const said of ['investigating', 'not_repeated', 'ignored'] as const) {
    await f.ok(setFailureState(id, { state: said }), {}, admin)
    expect((await keep(f, { version: V3 })).news).toBeNull()
    expect(await state()).toBe(said)
  }

  const lacking = ['file', 'device'] as const
  const waiting = { state: 'not_repeated', lacking } as const
  expect(await f.ok(setFailureState(id, waiting), {}, admin)).toMatchObject(
    waiting,
  )
  await keep(f, { version: V3 })
  expect(await f.ok(failure(id), {}, admin)).toMatchObject(waiting)

  const fixed = await f.ok(
    setFailureState(id, { state: 'fixed', version: V2 }),
    {},
    admin,
  )
  expect(fixed).toMatchObject({ state: 'fixed', fixedIn: V2, lacking: [] })
  // A browser still on a page of before the fix, and one that says no version.
  for (const version of [V1, V2, undefined])
    expect((await keep(f, { version })).news).toBeNull()
  expect(await state()).toBe('fixed')

  const later = await keep(f, { version: V3 })
  expect(later.news).toMatchObject({
    failure: id,
    state: 'returned',
    version: V3,
    fixedIn: V2,
  })
  expect((await keep(f, { version: V3 })).news).toBeNull()
  expect(await state()).toBe('returned')
})

test('the app’s versions are numbers, so 1000 is later than 999', async () => {
  const f = useFixture()
  const app = { client: 'tv', device: undefined }
  const { failure: id } = await keep(f, { ...app, version: '999' })
  const admin = await asAdmin(f)
  await f.ok(setFailureState(id, { state: 'fixed', version: '999' }), {}, admin)
  expect((await keep(f, { ...app, version: '998' })).news).toBeNull()
  expect((await keep(f, { ...app, version: '1000' })).news).toMatchObject({
    state: 'returned',
    fixedIn: '999',
  })
})

test('only an admin reads the failures or sets a state, one of the known, and `fixed` says where', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const { as } = await signUp(f, 'lia-sub', 'Lia Nova')
  const { failure: id } = await keep(f)
  const ignore = { state: 'ignored' } as const
  for (const who of [as, {}, { owner: 'bruno' }])
    for (const refused of [
      await f.run(failures, {}, who),
      await f.run(failure(id), {}, who),
      await f.run(setFailureState(id, ignore), {}, who),
    ])
      expect(refused).toMatchObject({
        output: { error: { reason: 'not_admin' } },
      })

  const set = (number: number, change: object) =>
    f.run(setFailureState(number, change as typeof ignore), {}, admin)
  const invalid = { output: { error: { code: 'invalid_usage' } } }
  expect(await set(id, { state: 'fixed' })).toMatchObject(invalid)
  expect(
    await set(id, { state: 'fixed', version: 'https://example.org' }),
  ).toMatchObject(invalid)
  // `returned` is what a report says, never an admin.
  for (const state of ['returned', 'done'])
    expect(await set(id, { state })).toMatchObject(invalid)
  expect(await set(id + 1, ignore)).toMatchObject({
    output: { error: { code: 'not_found' } },
  })
})

test('a failure outlives its reports and is not new again', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const { as } = await signUp(f, 'lia-sub', 'Lia Nova')
  const { failure: id } = await keep(f, {}, as)
  const later = { FILMES_HOJE: '2027-03-01' }

  expect(await f.ok(failure(id), later, admin)).toMatchObject({
    count: 1,
    accounts: 0,
    firstVersion: V1,
    reports: [],
  })
  expect(await keep(f, {}, as, '2027-03-01')).toMatchObject({
    failure: id,
    news: null,
  })
  expect(await f.ok(failures, later, admin)).toMatchObject([
    { id, count: 2, accounts: 1, firstOn: '2026-11-20', lastOn: '2027-03-01' },
  ])
})

test('the same again within minutes only counts; another title, Conta or failure keeps its report', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const lia = await signUp(f, 'lia-sub', 'Lia Nova')
  const first = await keep(f, {}, lia.as)
  for (let n = 0; n < 5; n++)
    expect((await keep(f, {}, lia.as)).id).toBe(first.id)
  await keep(f)
  await keep(f, { film: 'tt9000301' }, lia.as)
  await keep(f, { code: 'no_source' }, lia.as)

  expect(await f.ok(failure(first.failure), {}, admin)).toMatchObject({
    count: 8,
    accounts: 1,
  })
  expect(await f.ok(failureReports, {}, admin)).toHaveLength(4)
})

test('a flood drops its own oldest reports, and stops making new failures for the day', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  limits(f, { kept: 4, new_failures_per_day: 2 })
  const quiet = await keep(f, { code: 'no_source' })
  for (let n = 0; n < 9; n++) await keep(f, { film: `tt900010${n}` })

  const kept = await f.ok(failureReports, {}, admin)
  expect(kept.map((r) => r.report.film)).toEqual([
    'tt9000108',
    'tt9000107',
    'tt9000106',
    'tt9000102',
  ])
  expect(kept.at(-1)!.id).toBe(quiet.id)
  expect((await f.ok(failures, {}, admin)).map((x) => x.count)).toEqual([9, 1])

  const invented = keepFailureReport({
    watchers: [],
    report: { ...REPORT, code: 'invented' },
  })
  expect(await f.run(invented)).toMatchObject({
    output: { error: { code: 'rate_limited' } },
  })
  // The ones it knows still count, and tomorrow has room.
  expect((await keep(f, { code: 'no_source' })).failure).toBe(quiet.failure)
  await f.ok(invented, { FILMES_HOJE: '2026-11-21' })
})

const browser = (name: string) => ({
  endpoint: `https://push/${name}`,
  keys: { p256dh: 'key', auth: 'auth' },
  device: 'Chrome no Android',
})

test('the admins are told of a new failure and of one that came back, with its technical part only', async () => {
  const f = useFixture()
  const ana = await asAdmin(f)
  const eva = await asAdmin(f, 'eva-sub')
  const { person, as } = await signUp(f, 'lia-sub', 'Lia Nova')
  for (const slug of [ana.owner!, eva.owner!, person])
    await f.ok(subscribePush(slug, browser(slug)))
  // Eva does not want them.
  await f.ok(setPushKinds(eva.owner!, `https://push/${eva.owner}`, []))
  const pushed: unknown[] = []
  const send: NotificationSend = async ({ kind, title, body, ...to }, at) => {
    pushed.push({ at: at.endpoint, kind, title, body, tag: to.tag })
    return 'sent'
  }
  const told = async (change: object) => {
    pushed.length = 0
    const { news } = await keep(f, change, as)
    if (news) await f.ok(sendFailureNews(news, send))
    return [...pushed]
  }

  const [first, ...others] = await told({})
  expect(others).toEqual([])
  expect(first).toEqual({
    at: `https://push/${ana.owner}`,
    kind: 'failure',
    title: 'Falha nova: media_error_4',
    body: `No site, versão ${V1}`,
    tag: 'failure:1',
  })
  expect(await told({})).toEqual([])
  expect(await told({ film: 'tt9000301' })).toEqual([])

  await f.ok(setFailureState(1, { state: 'fixed', version: V1 }), {}, ana)
  expect(await told({ version: V2 })).toMatchObject([
    {
      title: 'Falha voltou: media_error_4',
      body: `No site, versão ${V2}. Corrigida em ${V1}`,
    },
  ])
  expect(await told({ version: V3 })).toEqual([])
})

test('the admins are told where the hourly routine left a failure, and how the fix of an app went out', async () => {
  const f = useFixture()
  const ana = await asAdmin(f)
  await f.ok(subscribePush(ana.owner!, browser(ana.owner!)))
  const pushed: unknown[] = []
  const send: NotificationSend = async ({ title, body }) => {
    pushed.push({ title, body })
    return 'sent'
  }
  await keep(f, { version: V3 })
  const left = await f.ok(
    setFailureState(1, { state: 'not_repeated', lacking: ['file', 'device'] }),
    {},
    ana,
  )
  await f.ok(sendFailureNews(failureNews(left), send))
  expect(pushed).toMatchObject([
    {
      title: 'Falha não repetida: media_error_4',
      body: `No site, versão ${V3}. Falta: o arquivo, o aparelho`,
    },
  ])

  // A fix of the app that went out without an APK says so.
  pushed.length = 0
  const updated = { ...failureNews(left), lacking: [], fixedIn: '1106+update' }
  await f.ok(sendFailureNews({ ...updated, state: 'fixed' }, send))
  expect(pushed).toMatchObject([
    {
      title: 'Falha corrigida: media_error_4',
      body: `No site, versão ${V3}. Corrigida em 1106 (atualização)`,
    },
  ])
})

test('a child who meets a new failure is not in what the admins are told', async () => {
  const f = useFixture()
  await f.ok(
    childBirthYearSet({ person: 'teo', birthYear: 2016 }),
    {},
    { owner: 'bruno' },
  )
  const { news } = await f.ok(
    keepFailureReport({ watchers: ['teo'], report: REPORT }),
  )
  expect(news).toEqual({
    failure: 1,
    state: 'new',
    client: 'site',
    operation: 'playback',
    code: 'media_error_4',
    engine: 'blink',
    version: V1,
    fixedIn: null,
  })
})
