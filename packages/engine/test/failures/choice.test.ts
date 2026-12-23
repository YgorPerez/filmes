import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import {
  accountLogin,
  childBirthYearSet,
  deleteMyAccount,
  exportMyData,
  failureReportChoice,
  failureReportsLeave,
  failures,
  keepFailureReport,
  setFailureReportChoice,
  Zip,
} from '../../src/index.ts'
import { signedUp } from '../consent.ts'
import { asAdmin, setAccountRow, signUp } from '../data/accounts.ts'
import { onSqlite, useFixture, type Fixture } from '../fixture.ts'
import { keptReports } from './kept.ts'

// What a Conta knows of the Relatórios de falha and decides about them (#2925): the strip, the switch, her copy and
// her deletion.

const REPORT = { client: 'site', operation: 'playback', code: 'media_error_4' }

/** A Conta of before the policy that announced the reports. */
const before = async (f: Fixture, sub: string, name: string) => {
  const signed = await f.ok(
    signedUp({ sub, email: `${sub}@example.org`, name }),
  )
  if (signed.kind !== 'account') throw new Error('no account')
  await setAccountRow(
    f,
    'UPDATE accounts SET failure_notice_shown_on = NULL, failure_notice_closed_on = NULL WHERE id = ?',
    signed.account,
  )
  const { person } = signed.login
  return {
    person,
    account: signed.account,
    as: { account: signed.account, owner: person },
  }
}

test('a Conta of before is told once: nothing leaves until the strip was on her screen, and it stays there until she closes it', async () => {
  const f = useFixture()
  const { as, account, person } = await before(f, 'lia-sub', 'Lia Nova')
  const leave = () => f.ok(failureReportsLeave([]), {}, as)
  const notice = async () => (await f.ok(accountLogin(account)))?.failureNotice

  expect(await notice()).toBe('new')
  expect(await leave()).toBe(false)

  const shown = await f.ok(
    setFailureReportChoice({ person, notice: 'shown' }),
    {},
    as,
  )
  expect(shown).toEqual({ automatic: true, notice: 'shown' })
  expect(await notice()).toBe('shown')
  expect(await leave()).toBe(true)

  await f.ok(setFailureReportChoice({ person, notice: 'closed' }), {}, as)
  expect(await notice()).toBeUndefined()
  // A second tab that still had it open does not bring it back.
  await f.ok(setFailureReportChoice({ person, notice: 'shown' }), {}, as)
  expect(await notice()).toBeUndefined()
})

test('a Conta that accepts the policy in force at sign-up sees no strip', async () => {
  const f = useFixture()
  const signed = await f.ok(
    signedUp({ sub: 'nina-sub', email: 'nina@example.org', name: 'Nina' }),
  )
  if (signed.kind !== 'account') throw new Error('no account')
  const as = { account: signed.account, owner: signed.login.person }
  expect(
    (await f.ok(accountLogin(signed.account)))?.failureNotice,
  ).toBeUndefined()
  expect(await f.ok(failureReportsLeave([]), {}, as)).toBe(true)
})

test('the switch is the Conta’s: off on her login and on every device where she watches', async () => {
  const f = useFixture()
  const { as, person } = await before(f, 'lia-sub', 'Lia Nova')
  const off = await f.ok(
    setFailureReportChoice({ person, automatic: false }),
    {},
    as,
  )
  // Whoever used the switch knows about the reports.
  expect(off).toEqual({ automatic: false, notice: null })

  expect(await f.ok(failureReportsLeave([]), {}, as)).toBe(false)
  // A paired TV or a Casa's browser, which has no login.
  expect(await f.ok(failureReportsLeave([person]))).toBe(false)
  expect(await f.ok(failureReportsLeave(['iara', person]))).toBe(false)
  expect(await f.ok(failureReportChoice(person))).toEqual(off)

  // And back, from the TV.
  await f.ok(setFailureReportChoice({ person, automatic: true }))
  expect(await f.ok(failureReportsLeave([]), {}, as)).toBe(true)
})

test('a profile without a Conta follows whoever keeps it, and decides nothing; a stranger has no one to ask', async () => {
  const f = useFixture()
  const { as, account, person } = await before(f, 'lia-sub', 'Lia Nova')
  await setAccountRow(
    f,
    "INSERT INTO person_access (person, account, role) VALUES ('teo', ?, 'keeper')",
    account,
  )
  await f.ok(
    childBirthYearSet({ person: 'teo', birthYear: 2016 }),
    {},
    { owner: 'bruno' },
  )
  expect(await f.ok(failureReportsLeave(['teo']))).toBe(false)
  await f.ok(setFailureReportChoice({ person, automatic: true }), {}, as)
  expect(await f.ok(failureReportsLeave(['teo']))).toBe(true)

  expect(await f.ok(failureReportChoice('teo'))).toBeNull()
  expect(
    await f.run(setFailureReportChoice({ person: 'teo', automatic: false })),
  ).toMatchObject({ output: { error: { code: 'invalid_usage' } } })
  expect(await f.ok(failureReportsLeave([]))).toBe(true)
})

test('no one changes another Conta’s switch', async () => {
  const f = useFixture()
  const lia = await before(f, 'lia-sub', 'Lia Nova')
  const { as } = await signUp(f, 'rui-sub', 'Rui Novo')
  expect(
    await f.run(
      setFailureReportChoice({ person: lia.person, automatic: false }),
      {},
      as,
    ),
  ).toMatchObject({ output: { error: { code: 'invalid_usage' } } })
  expect(await f.ok(failureReportChoice(lia.person), {}, as)).toBeNull()
})

test('Baixar meus dados has her reports and no one else’s', async () => {
  const f = useFixture()
  const lia = await signUp(f, 'lia-sub', 'Lia Nova')
  const rui = await signUp(f, 'rui-sub', 'Rui Novo')
  const keep = (as: object, code: string) =>
    f.ok(
      keepFailureReport({ watchers: [], report: { ...REPORT, code } }),
      {},
      as,
    )
  const { id } = await keep(lia.as, 'media_error_1')
  await keep(rui.as, 'media_error_2')
  await keep({}, 'no_source')

  const { content } = await f.ok(exportMyData({ account: lia.account }))
  const zip = new Zip(Buffer.from(content))
  const text = (name: string) => new TextDecoder().decode(zip.read(name))
  const path = `failure-reports/${id}.json`
  expect(JSON.parse(text(path))).toMatchObject({
    id,
    report: { ...REPORT, code: 'media_error_1' },
  })
  expect(
    zip.names().filter((name) => name.startsWith('failure-reports/')),
  ).toEqual([path])
  expect(text('manifest.json')).toContain(path)
  expect(text('LEIAME.txt')).toContain('failure-reports/')
})

test.skipIf(!onSqlite)(
  'the Conta deleted takes her reports with her, bytes and all, and the Falha they were in stays counted and known',
  async () => {
    const f = useFixture()
    const admin = await asAdmin(f)
    const { as, account, person } = await signUp(f, 'lia-sub', 'Lia Nova')
    const keep = (who: object, code: string, film: string) =>
      f.ok(
        keepFailureReport({ watchers: [], report: { ...REPORT, code, film } }),
        {},
        who,
      )
    await keep(as, 'media_silent', 'tt9000301')
    await keep({}, 'no_source', 'tt9000102')

    await f.ok(deleteMyAccount({ confirm: person }), {}, as)

    const kept = await keptReports(f, admin)
    expect(kept.map((r) => r.report.code)).toEqual(['no_source'])
    const disk = readdirSync(f.root)
      .filter((name) => name.includes('-reports.sqlite'))
      .map((name) => readFileSync(join(f.root, name), 'latin1'))
      .join('')
    // Its code is the Falha's too; the title and the Conta were only hers.
    expect(disk).toContain('no_source')
    expect(disk).not.toContain('tt9000301')
    expect(disk).not.toContain(account)

    const known = async () =>
      (await f.ok(failures, {}, admin)).find((x) => x.code === 'media_silent')
    expect(await known()).toMatchObject({ state: 'new', count: 1, accounts: 0 })
    const again = await keep({}, 'media_silent', 'tt9000102')
    expect(again.news).toBeNull()
    expect(await known()).toMatchObject({ count: 2, accounts: 0 })
  },
)
