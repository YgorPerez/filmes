import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import {
  childBirthYearSet,
  deleteMyAccount,
  exportMyData,
  failure,
  failureReport,
  failures,
  keepFailureReport,
  Zip,
} from '../../src/index.ts'
import { asAdmin, signUp } from '../data/accounts.ts'
import { onSqlite, useFixture, type Fixture } from '../fixture.ts'
import { jpeg } from './jpeg.ts'

// "Relatar problema" (#2928): a report someone sends, with a text and an image if she wants.

const PAGE = {
  client: 'site',
  operation: 'page',
  code: 'reported',
  route: '/filme/$id/',
  film: 'tt9000102',
  device: { browser: 'brave', engine: 'blink' },
}

const send = (
  f: Fixture,
  button: { text?: unknown; image?: Uint8Array } = {},
  who = {},
  {
    watchers = [],
    day,
    ...report
  }: Record<string, unknown> & {
    watchers?: string[]
    day?: string
  } = {},
) =>
  f.ok(
    keepFailureReport({ watchers, report: { ...PAGE, ...report }, button }),
    day === undefined ? {} : { FILMES_HOJE: day },
    who,
  )

const onDisk = (f: Fixture) =>
  readdirSync(f.root)
    .filter((name) => name.includes('-reports.sqlite'))
    .map((name) => readFileSync(join(f.root, name), 'latin1'))
    .join('')

test('her text and image are kept with the report, and an admin reads them', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const { as } = await signUp(f, 'lia-sub', 'Lia Nova')
  const text = 'Aos 1:02:05 a legenda some.\nVolta depois.'

  const { id } = await send(f, { text, image: jpeg() }, as)

  const kept = await f.ok(failureReport(id), {}, admin)
  expect(kept).toMatchObject({
    account: 'Lia Nova',
    title: { title: 'Maré Baixa' },
    report: { ...PAGE, button: true, text },
  })
  const image = Buffer.from(kept!.image!, 'base64').toString('latin1')
  expect(image).toMatch(/^\xff\xd8/)
  expect(image).toContain('pixels\xff\x00\xff\xd0end of the picture\xff\xd9')
  for (const gone of ['GPS', 'comment by Lia', 'PK'])
    expect(image).not.toContain(gone)
})

test('what is no whole JPEG, or is too large, is refused', async () => {
  const f = useFixture()
  const whole = jpeg()
  for (const image of [
    Buffer.from('<svg onload="alert(1)"/>'),
    Buffer.from([0xff, 0xd8]),
    Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
    whole.subarray(0, whole.length - 25),
    jpeg('x'.repeat(1_048_576)),
    jpeg('pixels', { width: 60_000 }),
  ])
    expect(
      await f.run(
        keepFailureReport({ watchers: [], report: PAGE, button: { image } }),
      ),
    ).toMatchObject({ output: { error: { code: 'invalid_usage' } } })
})

test('her text loses a link, a key, a password and an address, and keeps what she says around them', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const { id } = await send(f, {
    text: [
      'Abri https://example.org/d/T0K3N9 e parou.',
      'senha: segredo1 não entra',
      'Authorization: Bearer abc123 no aviso',
      'veio session=s3cr3t do 203.0.113.77, chave QWERTY1234567890ASDFGH.',
    ].join('\n'),
  })
  expect((await f.ok(failureReport(id), {}, admin))!.report.text).toBe(
    'Abri … e parou.\n… não entra\n… no aviso\nveio … do …, chave ….',
  )
})

test('from a child it takes neither text nor image, and nothing says why', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const { as, person } = await signUp(f, 'lia-sub', 'Lia Nova')
  await f.ok(
    childBirthYearSet({ person: 'teo', birthYear: 2016 }),
    {},
    { owner: 'bruno' },
  )
  const words = { text: 'Sou o Teo', image: jpeg() }
  const { id } = await send(f, words, as, { watchers: [person, 'teo'] })
  expect(await f.ok(failureReport(id), {}, admin)).toMatchObject({
    account: null,
    image: null,
    report: { ...PAGE, button: true },
  })
  expect(onDisk(f)).not.toContain('Sou o Teo')
  expect(onDisk(f)).not.toContain('end of the picture')
})

test('each about nothing known is a Falha of its own and told; one about a known failure joins it', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const first = await send(f, { text: 'um' })
  const second = await send(f, { text: 'dois' })
  expect(first.news).toMatchObject({ state: 'new', failure: first.failure })
  expect(second.news).toMatchObject({ state: 'new' })
  expect(second.failure).not.toBe(first.failure)

  const failed = { operation: 'playback', code: 'media_error_4' }
  const known = await f.ok(
    keepFailureReport({ watchers: [], report: { ...PAGE, ...failed } }),
  )
  // Minutes later, on the same title: her words are not lost as a repeat.
  const told = await send(f, { text: 'três' }, {}, failed)
  expect(told).toMatchObject({ failure: known.failure, news: null })
  expect(told.id).not.toBe(known.id)
  const { reports } = (await f.ok(failure(known.failure), {}, admin))!
  expect(reports.map((r) => r.report.text)).toEqual(['três', undefined])
})

test('a day full of new failures still takes the button’s, and the other way round', async () => {
  const f = useFixture()
  const file = join(f.config, 'limits.toml')
  writeFileSync(
    file,
    readFileSync(file, 'utf8').replace(
      /nameless_failures_per_day = \d+/,
      'nameless_failures_per_day = 1',
    ),
  )
  const fails = (code: string) =>
    f.run(keepFailureReport({ watchers: [], report: { ...PAGE, code } }))
  const refused = { output: { error: { code: 'rate_limited' } } }
  await fails('type_error')
  expect(await fails('range_error')).toMatchObject(refused)
  await send(f)
  expect(
    await f.run(keepFailureReport({ watchers: [], report: PAGE, button: {} })),
  ).toMatchObject(refused)
  expect(await f.ok(failures, {}, await asAdmin(f))).toHaveLength(2)
})

test('the image is in Baixar meus dados', async () => {
  const f = useFixture()
  const { as, account } = await signUp(f, 'lia-sub', 'Lia Nova')
  const { id } = await send(f, { text: 'Travou', image: jpeg() }, as)
  await send(f, { image: jpeg('of someone else') })

  const { content } = await f.ok(exportMyData({ account }))
  const zip = new Zip(Buffer.from(content))
  const path = `failure-reports/${id}`
  expect(
    zip.names().filter((name) => name.startsWith('failure-reports/')),
  ).toEqual([`${path}.json`, `${path}.jpg`])
  const words = new TextDecoder().decode(zip.read(`${path}.json`))
  expect(JSON.parse(words)).toMatchObject({ report: { text: 'Travou' } })
  expect(Buffer.from(zip.read(`${path}.jpg`)).toString('latin1')).toContain(
    'pixels',
  )
})

// The git store refuses to delete a Conta.
test.skipIf(!onSqlite)('the image goes with her Conta', async () => {
  const f = useFixture()
  const { as, person } = await signUp(f, 'lia-sub', 'Lia Nova')
  await send(f, { image: jpeg() }, as)
  await send(f, { image: jpeg('of someone else') })
  expect(onDisk(f)).toContain('pixels')

  await f.ok(deleteMyAccount({ confirm: person }), {}, as)
  expect(onDisk(f)).not.toContain('pixels')
  expect(onDisk(f)).toContain('of someone else')
})

test('the image goes with its report after 30 days, and past the limit the one who sent the most loses her oldest', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const { as } = await signUp(f, 'lia-sub', 'Lia Nova')
  const file = join(f.config, 'limits.toml')
  writeFileSync(
    file,
    readFileSync(file, 'utf8').replace(/images_kept = \d+/, 'images_kept = 2'),
  )
  const hers = await send(f, { image: jpeg('of Lia') }, as)
  const flood = await send(f, { image: jpeg('flood 1') })
  await send(f, { image: jpeg('flood 2') })
  const image = async (id: number) =>
    (await f.ok(failureReport(id), {}, admin))?.image
  expect(await image(hers.id)).toBeTruthy()
  expect(await image(flood.id)).toBeNull()

  await send(f, {}, {}, { day: '2026-12-20' })
  for (const gone of ['of Lia', 'flood 2', 'end of the picture'])
    expect(onDisk(f)).not.toContain(gone)
})
