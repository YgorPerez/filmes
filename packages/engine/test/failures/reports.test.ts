import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import {
  childBirthYearSet,
  exportData,
  failureReport,
  failures,
  keepFailureReport,
} from '../../src/index.ts'
import { asAdmin, signUp } from '../data/accounts.ts'
import { keptReports } from './kept.ts'
import { onSqlite, useFixture, type Fixture } from '../fixture.ts'

// The Relatórios de falha (#2923), kept and read through the engine.

const REPORT = {
  client: 'site',
  operation: 'playback',
  code: 'media_error_4',
  version: '20261120.101500-7ac8dd0a4',
  film: 'tt9000102',
  file: {
    id: 'a'.repeat(64),
    name: 'Mare.Baixa.2012.1080p.WEB-DL.DDP5.1.H.264.mkv',
    size: 2_800_000_000,
    container: 'mkv',
    audio: ['pt-BR', 'en'],
    provider: 'torrentio',
    route: 'debrid',
    infoHash: 'b'.repeat(40),
    fileIndex: 2,
    link: {
      readable: false,
      status: 206,
      type: 'video/x-matroska',
      ranges: true,
      cache: 'answered',
    },
  },
  position: 754.6,
  audio: 'pt-BR',
  subtitle: 'off',
  device: {
    kind: 'phone',
    network: 'wifi',
    browser: 'brave',
    browserVersion: '143.0',
    engine: 'blink',
    system: 'android',
    systemVersion: '16',
  },
  opening: {
    before: { network: 'wifi', validated: true, downKbps: 12000 },
    after: { metered: false, rttMs: 90 },
    steps: [{ step: 'start', ago: 41000, duration: 100 }],
  },
  playbackStart: {
    id: 'd'.repeat(32),
    movingAudioMs: 3200,
    delivery: [{ attempt: 1, upstreamMs: 2100, delay: 'upstream' }],
    cues: 'unavailable',
    captions: 'selected',
  },
  steps: [
    {
      step: 'start',
      ago: 5200,
      duration: 812,
      status: 200,
      reason: 'success',
      discovery: {
        mapped: 1,
        conflicts: 2,
        empty: 3,
        failed: 1,
        exhausted: 1,
        converterMs: 1900,
        directMs: 4800,
        providers: [{ slot: 1, state: 'answered', matched: 2, selected: 1 }],
      },
    },
    {
      step: 'conversion',
      ago: 3100,
      reason: 'failed/first_byte',
      converterMs: 7000,
      proxyMs: 4521,
    },
    { step: 'start', ago: 2400, remaining: 0, waitConfirmed: true },
    {
      step: 'recovery',
      ago: 1500,
      reason: 'wrong_length',
      resolution: 2160,
      videoMs: 3600000,
      catalogMs: 9300000,
      previousMs: 9200000,
    },
    { step: 'track', ago: 900, reason: 'subtitle', language: 'off' },
    { step: 'seek', ago: 400, reason: 'landed', position: 754 },
    { step: 'pick', ago: 200, reason: 'media_stalled', route: 'link' },
    { step: 'media', ago: 3, reason: 'error' },
  ],
}

/** What the reports' files hold, as bytes on the disk. */
const onDisk = (f: Fixture) =>
  readdirSync(f.root)
    .filter((name) => name.includes('-reports.sqlite'))
    .map((name) => readFileSync(join(f.root, name), 'latin1'))
    .join('')

test('a report is kept whole, with its Conta and title, and an admin reads it by its number', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const { as } = await signUp(f, 'lia-sub', 'Lia Nova')

  const { id } = await f.ok(
    keepFailureReport({
      watchers: [],
      report: {
        ...REPORT,
        opening: {
          ...REPORT.opening,
          before: { ...REPORT.opening.before, ssid: 'private wifi', rttMs: -1 },
        },
        playbackStart: {
          ...REPORT.playbackStart,
          dialogue: 'private words',
          delivery: [
            {
              ...REPORT.playbackStart.delivery[0],
              url: 'https://private.example/token',
              title: 'private film',
              person: 'private person',
              proxyMs: -1,
              conversionMs: 'private key',
            },
            { delay: 'private.example' },
          ],
        },
        steps: REPORT.steps.map((step) =>
          step.discovery
            ? {
                ...step,
                converterMs: -1,
                proxyMs: 'private',
                videoMs: 'private',
                waitConfirmed: 'private',
                remaining: -1,
                discovery: {
                  ...step.discovery,
                  opened: 'https://private',
                  providers: step.discovery.providers.map((row) => ({
                    ...row,
                    name: 'private',
                    limit: 'private',
                    listed: 'https://private',
                  })),
                },
              }
            : step,
        ),
      },
    }),
    {},
    as,
  )

  const kept = await f.ok(failureReport(id), {}, admin)
  expect(kept).toMatchObject({
    id,
    account: 'Lia Nova',
    title: { title: 'Maré Baixa' },
    report: { ...REPORT, position: 755 },
  })
  expect(JSON.stringify(kept)).not.toContain('private')
  // Only the one read by its number brings its image.
  const { image, titles, ...listed } = kept!
  expect(image).toBeNull()
  expect(titles).toContain('Maré Baixa')
  expect(await keptReports(f, admin)).toEqual([listed])
  expect(await f.ok(failureReport(id + 1), {}, admin)).toBeNull()
})

test('a pick that found no source says which ending it had, and nothing else fits there', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  /** Each of another title: the same one again only counts. */
  let title = 9000400
  const endingOf = async (ending: string) => {
    const film = `tt${title++}`
    const report = { ...REPORT, code: 'no_source', film, ending }
    const { id } = await f.ok(keepFailureReport({ watchers: [], report }))
    return (await f.ok(failureReport(id), {}, admin))!.report.ending
  }
  for (const ending of [
    'same_file',
    'not_better',
    'left_list',
    'no_language',
    'nothing_found',
  ])
    expect(await endingOf(ending)).toBe(ending)
  expect(await endingOf('https://link.example/d/T0K3N')).toBeUndefined()
  expect(await endingOf('mare_baixa')).toBeUndefined()
  // They are still one Falha.
  expect(await f.ok(failures, {}, admin)).toMatchObject([
    { code: 'no_source', count: 7 },
  ])
})

test('a play says how it ended beside its code, and names the audio codec of its file (#5287)', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  let title = 9000500
  const kept = async (said: object) => {
    const film = `tt${title++}`
    const report = { ...REPORT, code: 'media_error', film, ...said }
    const { id } = await f.ok(keepFailureReport({ watchers: [], report }))
    return (await f.ok(failureReport(id), {}, admin))!.report
  }
  const playEnd = { code: 'no_source', status: 404 }
  const said = await kept({ playEnd, file: { audioCodec: 'e-ac-3' } })
  expect(said).toMatchObject({ code: 'media_error', playEnd })
  expect(said.file).toEqual({ audioCodec: 'e-ac-3' })
  // Only a name that a play may have.
  expect(await kept({ playEnd: { code: 'mare_baixa' } })).not.toHaveProperty(
    'playEnd',
  )
  expect(await f.ok(failures, {}, admin)).toMatchObject([
    { code: 'media_error', count: 2 },
  ])
})

test('a file left before its picture says why, from a closed list, and how long it had (#5013)', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const left = (reason: string) => ({
    step: 'left_file',
    ago: 900,
    duration: 6200,
    status: 403,
    reason,
    origin: 'media_io_bad_http_status',
    route: 'debrid',
  })
  const steps = [
    ...[
      'no_answer',
      'refused',
      'data_stopped',
      'unplayable',
      'nobody',
      'late',
      'another_file',
      'wrong_file',
      'closed',
      'unknown',
    ].map(left),
    // A later app's reason, and one with words of its own.
    left('mare_baixa'),
    left('https://link.example/d/T0K3N'),
    // An old app's step is kept as it always was.
    { step: 'recovery', reason: 'next_file', ago: 800 },
  ]
  const { id } = await f.ok(
    keepFailureReport({ watchers: [], report: { ...REPORT, steps } }),
  )
  const kept = (await f.ok(failureReport(id), {}, admin))!.report.steps!
  expect(kept.slice(0, 10)).toEqual(steps.slice(0, 10))
  expect(kept.slice(10, 12)).toEqual([left('unknown'), left('unknown')])
  expect(kept[12]).toEqual(steps[12])
})

test('a file left for its audio says the languages wanted, advertised and found, as codes alone (#5256)', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const step = {
    step: 'left_file',
    ago: 900,
    reason: 'wrong_file',
    origin: 'wrong_language',
    wanted: ['ja', 'pt-BR'],
    advertised: ['ja'],
    actual: ['en', 'und'],
  }
  const said = { ...step, actual: [...step.actual, 'Nome do filme'] }
  const { id } = await f.ok(
    keepFailureReport({ watchers: [], report: { ...REPORT, steps: [said] } }),
  )
  const kept = (await f.ok(failureReport(id), {}, admin))!.report.steps!
  expect(kept).toEqual([step])
})

test('a report stuffed with a key, a cookie, a tokened link and an address keeps none of them', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const key = 'QWERTY1234567890ASDFGHJKLZXCVBNM0987654321QWERTY1234'
  const cookie = 'session=s3cr3t-cookie'
  const link = 'https://download.example/d/T0K3N9/film.mkv?token=abc123'
  const address = '203.0.113.77'
  const address6 = '2001:db8:85a3::8a2e:370:7334'
  const everything = [key, cookie, link, address, address6]
  const stuffed = everything.join(' ')

  // In every field it has, in fields it does not have, and in the ones below.
  const stuff = (value: unknown): unknown =>
    Array.isArray(value)
      ? [...value.map(stuff), ...everything]
      : typeof value === 'object' && value !== null
        ? {
            ...Object.fromEntries(
              Object.entries(value).map(([k, v]) => [k, stuff(v)]),
            ),
            url: link,
            headers: { cookie, authorization: `Bearer ${key}` },
          }
        : stuffed
  const { client, operation, code, file, ...rest } = REPORT
  const names = [
    `Filme.${key}.mkv`,
    `Filme ${address}.mkv`,
    `Filme [${address6}].mkv`,
    `Filme Cookie: ${cookie}`,
    link,
    stuffed,
  ]
  for (const name of names)
    await f.ok(
      keepFailureReport({
        watchers: [],
        report: {
          ...(stuff(rest) as object),
          client,
          operation,
          code,
          file: { ...(stuff(file) as object), name },
          ip: address,
        },
      }),
    )

  const kept = JSON.stringify(await keptReports(f, admin))
  for (const text of [kept, onDisk(f)])
    for (const secret of [
      key,
      's3cr3t',
      'T0K3N9',
      'abc123',
      'download.example',
      address,
      '2001:db8',
      '8a2e',
    ])
      expect(text).not.toContain(secret)
  expect(kept).toContain('media_error_4')
})

test('a report that says neither who, what nor why is refused', async () => {
  const f = useFixture()
  for (const report of [
    null,
    'text',
    {},
    { ...REPORT, client: 'curl' },
    { ...REPORT, operation: 'https://example.org' },
    { ...REPORT, code: 'Não abriu' },
  ])
    expect(
      await f.run(keepFailureReport({ watchers: [], report })),
    ).toMatchObject({ output: { error: { code: 'invalid_usage' } } })
})

test('a child, a profile without a Conta and a stranger leave the same nameless report', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const { as, person } = await signUp(f, 'lia-sub', 'Lia Nova')
  await f.ok(
    childBirthYearSet({ person: 'teo', birthYear: 2016 }),
    {},
    { owner: 'bruno' },
  )
  // Each of another title: the same one again would only count.
  let film = 9000102
  const keep = (watchers: string[], who = {}) =>
    f.ok(
      keepFailureReport({
        watchers,
        report: { ...REPORT, film: `tt${film++}` },
      }),
      {},
      who,
    )

  await keep([person])
  await keep(['iara'])
  await keep([])
  // A child alone, with a grown-up, and on a grown-up's own login.
  await keep(['teo'])
  await keep([person, 'teo'])
  await keep([person, 'teo'], as)

  const kept = await keptReports(f, admin)
  expect(kept.map((r) => r.account).reverse()).toEqual([
    'Lia Nova',
    null,
    null,
    null,
    null,
    null,
  ])
  const nameless = kept.slice(0, 5).map((r) => ({
    ...r,
    id: 0,
    at: '',
    title: null,
    report: { ...r.report, film: '' },
  }))
  for (const report of nameless) expect(report).toEqual(nameless[0])
})

test('nobody but an admin reads a report', async () => {
  const f = useFixture()
  const { as } = await signUp(f, 'lia-sub', 'Lia Nova')
  const { id } = await f.ok(
    keepFailureReport({ watchers: [], report: REPORT }),
    {},
    as,
  )
  for (const who of [as, {}, { owner: 'bruno' }]) {
    const refused = { output: { error: { reason: 'not_admin' } } }
    expect(await f.run(failureReport(id), {}, who)).toMatchObject(refused)
  }
})

test('a report lives 30 days, then its bytes are gone and its number is not used again', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const keep = { watchers: [], report: REPORT }
  const { id } = await f.ok(keepFailureReport(keep))

  const last = { FILMES_HOJE: '2026-12-19' }
  expect(await f.ok(failureReport(id), last, admin)).not.toBeNull()
  expect(onDisk(f)).toContain('Mare.Baixa')
  const after = { FILMES_HOJE: '2026-12-20' }
  expect(await f.ok(failureReport(id), after, admin)).toBeNull()
  // Its title and file are gone; its Falha stays (`failures.test.ts`).
  expect(onDisk(f)).not.toContain('tt9000102')
  expect(onDisk(f)).not.toContain('Mare.Baixa')
  const next = await f.ok(keepFailureReport(keep), after)
  expect(next.id).toBeGreaterThan(id)
})

test('one that waited on the device lives 30 days from when it failed, however long it says it waited', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const DAY = 86_400_000
  const keep = async (waited: number, film: string) => {
    const report = { ...REPORT, film, waited }
    return (await f.ok(keepFailureReport({ watchers: [], report }))).id
  }
  const waited = await keep(10 * DAY, 'tt9000102')
  const old = await keep(400 * DAY, 'tt9000301')
  const read = (id: number, day: string) =>
    f.ok(failureReport(id), { FILMES_HOJE: day }, admin)
  expect(await read(old, '2026-11-20')).toBeNull()
  expect(await read(waited, '2026-12-09')).not.toBeNull()
  expect(await read(waited, '2026-12-10')).toBeNull()
})

test.skipIf(!onSqlite)(
  'neither users.sqlite, which the night copies, nor its export has a report',
  async () => {
    const f = useFixture()
    await f.ok(keepFailureReport({ watchers: [], report: REPORT }))
    expect(onDisk(f)).toContain('media_error_4')
    const out = join(f.root, 'export')
    await f.ok(exportData(out))
    const copied = readdirSync(out, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
    expect(copied.length).toBeGreaterThan(0)
    for (const file of [...copied, f.usersDb])
      expect(readFileSync(file, 'latin1')).not.toContain('media_error_4')
  },
)
