import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vite-plus/test'
import { exportData, keepPageSpeed, pageSpeeds } from '../../src/index.ts'
import { asAdmin, signUp } from '../data/accounts.ts'
import { onSqlite, useFixture, type Fixture } from '../fixture.ts'

// How fast the pages of the site are for real people (#3484): what is kept of each one, and what an admin reads.

const FILM = { page: 'film', device: 'phone', content: 1800, answer: 120 }

const keep = (f: Fixture, change: object = {}, today = '2026-11-20') =>
  f.ok(keepPageSpeed({ ...FILM, ...change }), { FILMES_HOJE: today })

const read = async (f: Fixture) => f.ok(pageSpeeds, {}, await asAdmin(f))

const refused = (reason?: string) => ({
  output: { error: { code: 'invalid_usage', ...(reason && { reason }) } },
})

/** What the files of the speed hold, as bytes on the disk. */
const onDisk = (f: Fixture) =>
  readdirSync(f.root)
    .filter((name) => name.includes('-speed.sqlite'))
    .map((name) => readFileSync(join(f.root, name), 'latin1'))
    .join('')

test('an admin reads the median and the slow tail of each kind of page, apart by device and by day', async () => {
  const f = useFixture()
  // Ten loads of a film's page on the phone: 1 to 9 s, and one of 30 s.
  for (const content of [5, 1, 9, 2, 8, 3, 7, 4, 6, 30])
    await keep(f, { content: content * 1000 })
  await keep(f, { content: 4000, answer: 40 }, '2026-11-19')
  await keep(f, { device: 'computer', content: 700, answer: undefined })
  await keep(f, { page: 'home', content: undefined, answer: 300 })

  expect(await read(f)).toEqual([
    {
      page: 'home',
      device: 'phone',
      content: null,
      answer: { count: 1, median: 300, slow: 300 },
      days: [
        {
          day: '2026-11-20',
          content: null,
          answer: { count: 1, median: 300, slow: 300 },
        },
      ],
    },
    {
      page: 'film',
      device: 'phone',
      content: { count: 11, median: 5000, slow: 9000 },
      answer: { count: 11, median: 120, slow: 120 },
      days: [
        {
          day: '2026-11-20',
          content: { count: 10, median: 5000, slow: 9000 },
          answer: { count: 10, median: 120, slow: 120 },
        },
        {
          day: '2026-11-19',
          content: { count: 1, median: 4000, slow: 4000 },
          answer: { count: 1, median: 40, slow: 40 },
        },
      ],
    },
    {
      page: 'film',
      device: 'computer',
      content: { count: 1, median: 700, slow: 700 },
      answer: null,
      days: [
        {
          day: '2026-11-20',
          content: { count: 1, median: 700, slow: 700 },
          answer: null,
        },
      ],
    },
  ])
})

test.each([
  ['a field that is not of the four', { film: 'tt9000102' }],
  ['a Conta', { account: 'bruno' }],
  ['a page that is no kind', { page: '/filme/tt9000102' }],
  ['a device that is no kind', { device: 'Pixel 8' }],
  ['a time that is a text', { content: '1800' }],
  ['a time below zero', { answer: -1 }],
  ['what is no object', null],
  ['no time at all', { content: undefined, answer: undefined }],
])('refuses %s, and keeps nothing', async (_, change) => {
  const f = useFixture()
  const sent = change && { ...FILM, ...change }
  expect(await f.run(keepPageSpeed(sent))).toMatchObject(refused())
  expect(await read(f)).toEqual([])
})

test('what is kept are counts by day: no visit has a row, an hour or a place in an order', async () => {
  const f = useFixture()
  await keep(f, { content: 1843, answer: 96 })
  await keep(f, { content: 1812 })
  const db = new DatabaseSync(join(f.root, 'filmes-speed.sqlite'))
  const rows = db.prepare('SELECT * FROM speeds ORDER BY measure, ms').all()
  db.close()
  const row = { day: '2026-11-20', page: 'film', device: 'phone' }
  expect(rows).toEqual([
    { ...row, measure: 'answer', ms: 96, count: 1 },
    { ...row, measure: 'answer', ms: 120, count: 1 },
    { ...row, measure: 'content', ms: 1800, count: 2 },
  ])
})

test('a time past a minute counts as one', async () => {
  const f = useFixture()
  await keep(f, { content: 9_000_000 })
  expect((await read(f))[0]?.content).toMatchObject({ median: 60_000 })
})

test('it is gone after 30 days, also from the disk', async () => {
  const f = useFixture()
  await keep(f, { page: 'series' }, '2026-10-21')
  await keep(f, { page: 'film' }, '2026-10-22')
  expect(onDisk(f)).toContain('series')
  expect((await read(f)).map(({ page }) => page)).toEqual(['film'])
})

test('only an admin reads it', async () => {
  const f = useFixture()
  const { as } = await signUp(f, 'lia-sub', 'Lia Nova')
  for (const who of [{}, as])
    expect(await f.run(pageSpeeds, {}, who)).toMatchObject(refused('not_admin'))
})

test.skipIf(!onSqlite)(
  'neither users.sqlite, which the night copies, nor its export has it',
  async () => {
    const f = useFixture()
    await keep(f)
    expect(onDisk(f)).toContain('speeds')
    const out = join(f.root, 'export')
    await f.ok(exportData(out))
    const copied = readdirSync(out, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
    expect(copied.length).toBeGreaterThan(0)
    for (const file of [...copied, f.usersDb])
      expect(readFileSync(file, 'latin1')).not.toContain('speeds')
  },
)
