import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vite-plus/test'
import {
  addHouseholdMember,
  cancelHouseholdLink,
  childBirthYearSet,
  createHousehold,
  deleteHousehold,
  exportMyData,
  householdTvs,
  pairSignedIn,
  pairTv,
  readHouseholdAccess,
  readHouseholdLink,
  readHouseholdPassword,
  removeHouseholdMember,
  revokeAccess,
  setHouseholdLogin,
  shareHousehold,
  sharedProfiles,
  signInHousehold,
  signInHouseholdLink,
  tvAdministration,
  type Vars,
} from '../../src/index.ts'
import {
  engineUsersDb,
  onSqlite,
  useFixture,
  type Fixture,
} from '../fixture.ts'
import {
  AS_BRUNO,
  AS_VERA,
  casa,
  CASA,
  errorOf,
  refuses,
  signUp,
} from './support.ts'

// Entrar na Casa (#3205): a Dono member sees the password again and gives a
// link that enters the Casa. The password is sealed beside the hash that
// signs in; the link's token never says anything about it.

const ENV = { FILMES_DEBRID_CHAVE: 'fake-encryption-key-for-tests' }
const LOGIN = ['Sala-Azul', ' uma senha comprida '] as const
const on = (day: string) => ({ ...ENV, FILMES_HOJE: day })

const save = (
  f: Fixture,
  vars: Vars = ENV,
  login: readonly [string, string] = LOGIN,
) => f.ok(setHouseholdLogin(CASA, ...login), vars, AS_BRUNO)
const share = (f: Fixture, vars: Vars = ENV) =>
  f.ok(shareHousehold(casa), vars, AS_BRUNO)
const opens = async (f: Fixture, token: string, vars: Vars = ENV) =>
  f.ok(readHouseholdLink(token), vars)
const enters = async (f: Fixture, token: string, vars: Vars = ENV) =>
  (await f.run(signInHouseholdLink(token), vars)).exitCode === 0

/** Every value users.sqlite keeps outside the documents. */
function stored(f: Fixture, sql: string) {
  const db = new DatabaseSync(engineUsersDb(f))
  try {
    return db.prepare(sql).all()
  } finally {
    db.close()
  }
}

test('the password: a Dono member reads it as it was typed; the status only says it can be read', async () => {
  const f = useFixture()
  await save(f)
  const status = await f.ok(readHouseholdAccess(casa), ENV, AS_BRUNO)
  expect(status).toEqual({
    identifier: 'Sala-Azul',
    configuredOn: '2026-11-20',
    password: true,
  })
  expect(await f.ok(readHouseholdPassword(casa), ENV, AS_BRUNO)).toEqual({
    identifier: 'Sala-Azul',
    password: ' uma senha comprida ',
  })
  // A second Dono member of the Casa changes it, so sees it too.
  await f.ok(addHouseholdMember({ ...casa, person: 'vera' }), ENV, AS_BRUNO)
  await f.ok(readHouseholdPassword(casa), ENV, AS_VERA)
})

test('the password: another Casa’s Dono, a child, a grown-up with no Conta and nobody cannot read, share or cancel', async () => {
  const f = useFixture()
  await save(f)
  const { token } = await share(f)
  await f.ok(
    childBirthYearSet({ person: 'teo', birthYear: 2017 }),
    ENV,
    AS_BRUNO,
  )
  for (const [who, code] of [
    [AS_VERA, 'unknown_household'],
    [{ owner: 'teo' }, 'invalid_usage'],
    [{ owner: 'iara' }, 'invalid_usage'],
    [{}, 'invalid_usage'],
  ] as const)
    for (const act of [
      readHouseholdPassword(casa),
      shareHousehold(casa),
      cancelHouseholdLink(casa),
    ])
      expect((await errorOf(f.run(act, ENV, who)))?.code).toBe(code)
  expect(await opens(f, token)).toEqual({
    household: CASA,
    name: 'Casa do Bruno',
  })
})

test('the password: a device a Dono approved by code cannot, though it may change the login', async () => {
  const f = useFixture()
  const { account } = await signUp(f, 'bruno', 'Bruno')
  await save(f)
  const { id } = await f.ok(pairTv(CASA), ENV, AS_BRUNO)
  const { bind } = await f.ok(
    tvAdministration(CASA, id, () => true, account),
    ENV,
    AS_BRUNO,
  )
  for (const act of [
    readHouseholdPassword(casa),
    shareHousehold(casa),
    cancelHouseholdLink(casa),
  ])
    expect(await errorOf(f.run(bind(act), ENV, AS_BRUNO))).toMatchObject({
      reason: 'not_owner',
    })
  await f.ok(bind(setHouseholdLogin(CASA, ...LOGIN)), ENV, AS_BRUNO)
  await f.ok(readHouseholdPassword(casa), ENV, AS_BRUNO)
})

test('the password: one saved before is not readable, and saving the same one again makes it so', async () => {
  const f = useFixture()
  await save(f, { FILMES_DEBRID_CHAVE: undefined })
  const status = () => f.ok(readHouseholdAccess(casa), ENV, AS_BRUNO)
  expect(await status()).not.toHaveProperty('password')
  await refuses(f.run(readHouseholdPassword(casa), ENV, AS_BRUNO))
  await f.ok(signInHousehold(...LOGIN))
  await save(f)
  expect(await status()).toMatchObject({ password: true })
  expect(
    (await f.ok(readHouseholdPassword(casa), ENV, AS_BRUNO)).password,
  ).toBe(LOGIN[1])
})

test('the password: a seal that is not of the login that signs in now is not shown', async () => {
  const f = useFixture()
  await save(f)
  const path = `households/${CASA}.md`
  const before = f.docs.read(path)!
  await save(f, ENV, ['Sala-Azul', 'outra senha comprida'])
  // The Casa's document came back from a restore; the seal did not.
  f.docs.write(path, before)
  await f.ok(signInHousehold(...LOGIN))
  expect(
    await f.ok(readHouseholdAccess(casa), ENV, AS_BRUNO),
  ).not.toHaveProperty('password')
  await refuses(f.run(readHouseholdPassword(casa), ENV, AS_BRUNO))
})

test('the password: neither it nor the link’s token is in the clear in users.sqlite, the change log or the export', async () => {
  const f = useFixture()
  const { account } = await signUp(f, 'bruno', 'Bruno')
  await save(f)
  const { token } = await share(f)
  const tables = stored(
    f,
    "SELECT name FROM sqlite_master WHERE type = 'table'",
  )
  const all = JSON.stringify(
    tables.flatMap(({ name }) => stored(f, `SELECT * FROM ${String(name)}`)),
    (_, value: unknown) =>
      value instanceof Uint8Array ? Buffer.from(value).toString() : value,
  )
  // The ZIP is stored, not compressed: its files are there to read.
  const { content } = await f.ok(exportMyData({ account }), ENV, AS_BRUNO)
  const zip = Buffer.from(content).toString()
  expect(zip).toContain('households/casa-do-bruno.md')
  for (const secret of [LOGIN[1].trim(), token]) {
    expect(all).not.toContain(secret)
    expect(zip).not.toContain(secret)
  }
  expect(all).toContain(createHash('sha256').update(token).digest('hex'))
})

test('the link: many people enter with it, with what the password gives and no more', async () => {
  const f = useFixture()
  await save(f)
  const { token, expiresOn } = await share(f)
  expect(token).toMatch(/^[\w-]{43}$/)
  expect(expiresOn).toBe('2026-11-27')
  expect(await opens(f, token)).toEqual({
    household: CASA,
    name: 'Casa do Bruno',
  })
  const byPassword = await f.ok(signInHousehold(...LOGIN))
  const first = await f.ok(signInHouseholdLink(token))
  const second = await f.ok(signInHouseholdLink(token))
  expect(first).toEqual({ ...byPassword, session: first.session })
  expect(second.session).not.toBe(first.session)
  expect(await f.ok(sharedProfiles(first))).toEqual(
    await f.ok(sharedProfiles(byPassword)),
  )
})

test('the link: sharing again gives the same link while it works, to every Dono member', async () => {
  const f = useFixture()
  await save(f)
  const first = await share(f)
  await f.ok(addHouseholdMember({ ...casa, person: 'vera' }), ENV, AS_BRUNO)
  expect(await f.ok(shareHousehold(casa), on('2026-11-22'), AS_VERA)).toEqual(
    first,
  )
  expect(await f.ok(readHouseholdAccess(casa), ENV, AS_BRUNO)).toMatchObject({
    linkUntil: '2026-11-27',
  })
  const later = await share(f, on('2026-11-27'))
  expect(later).toMatchObject({ expiresOn: '2026-12-04' })
  expect(later.token).not.toBe(first.token)
})

test('the link: it stops on the 7th day', async () => {
  const f = useFixture()
  await save(f)
  const { token } = await share(f)
  expect(await enters(f, token, on('2026-11-26'))).toBe(true)
  expect(await enters(f, token, on('2026-11-27'))).toBe(false)
  expect(await opens(f, token, on('2026-11-27'))).toBeNull()
  expect(
    await f.ok(readHouseholdAccess(casa), on('2026-11-27'), AS_BRUNO),
  ).not.toHaveProperty('linkUntil')
})

test('the link: a kept token that is not the one that enters is replaced', async () => {
  const f = useFixture()
  await save(f)
  const first = await share(f)
  const db = new DatabaseSync(engineUsersDb(f))
  db.prepare('UPDATE household_links SET token_hash = ?').run('0'.repeat(64))
  db.close()

  const next = await share(f)
  expect(next.token).not.toBe(first.token)
  expect(await enters(f, next.token)).toBe(true)
  expect(await enters(f, first.token)).toBe(false)
})

test('the link: cancelling it stops it, and the next one is another', async () => {
  const f = useFixture()
  await save(f)
  const { token } = await share(f)
  await f.ok(cancelHouseholdLink(casa), ENV, AS_BRUNO)
  expect(await opens(f, token)).toBeNull()
  expect(await enters(f, token)).toBe(false)
  const next = await share(f)
  expect(next.token).not.toBe(token)
  expect(await enters(f, next.token)).toBe(true)
  expect(await enters(f, token)).toBe(false)
})

test('the link: a device enters by it only while it works, up to the moment it is paired', async () => {
  const f = useFixture()
  await save(f)
  const { token } = await share(f)
  const access = await f.ok(signInHouseholdLink(token))
  await f.ok(pairSignedIn(access, false, undefined, token), ENV)
  await f.ok(cancelHouseholdLink(casa), ENV, AS_BRUNO)
  await refuses(f.run(pairSignedIn(access, false, undefined, token), ENV))
  await share(f)
  await refuses(f.run(pairSignedIn(access, false, undefined, token), ENV))
  expect(await f.ok(householdTvs(CASA), ENV, AS_BRUNO)).toHaveLength(1)
})

test('the link: saving the password stops it, the same password too', async () => {
  const f = useFixture()
  await save(f)
  const { token } = await share(f)
  await save(f)
  expect(await opens(f, token)).toBeNull()
  expect(await enters(f, token)).toBe(false)
})

test('the link: a token no Casa gave opens nothing', async () => {
  const f = useFixture()
  await save(f)
  const { token } = await share(f)
  const other = (token.startsWith('A') ? 'B' : 'A') + token.slice(1)
  for (const wrong of ['', other, token + 'A', LOGIN[1]]) {
    expect(await opens(f, wrong)).toBeNull()
    expect(await enters(f, wrong)).toBe(false)
  }
})

test('the link: a Casa with no login, or a server that cannot seal, gives no link', async () => {
  const f = useFixture()
  const code = async (vars: Vars) =>
    (await errorOf(f.run(shareHousehold(casa), vars, AS_BRUNO)))?.code
  expect(await code(ENV)).toBe('invalid_usage')
  await save(f)
  expect(await code({ FILMES_DEBRID_CHAVE: undefined })).toBe('invalid_usage')
})

test('the link: a Dono who left the Casa can no longer see or cancel it', async () => {
  const f = useFixture()
  await f.ok(addHouseholdMember({ ...casa, person: 'vera' }), ENV, AS_BRUNO)
  await save(f)
  const { token } = await f.ok(shareHousehold(casa), ENV, AS_VERA)
  await f.ok(removeHouseholdMember({ ...casa, person: 'vera' }), ENV, AS_BRUNO)
  await refuses(f.run(cancelHouseholdLink(casa), ENV, AS_VERA))
  expect(await enters(f, token)).toBe(true)
})

test('deleting the Casa deletes the password and the link, and a new Casa of the same name gets neither', async () => {
  const f = useFixture()
  await save(f)
  const { token } = await share(f)
  await f.ok(deleteHousehold(casa), ENV, AS_BRUNO)
  for (const table of ['household_passwords', 'household_links'])
    expect(stored(f, `SELECT * FROM ${table}`)).toEqual([])
  const again = await f.ok(
    createHousehold({ name: 'Casa do Bruno' }),
    ENV,
    AS_BRUNO,
  )
  expect(again.household).toBe(CASA)
  expect(await opens(f, token)).toBeNull()
  expect(await f.ok(readHouseholdAccess(casa), ENV, AS_BRUNO)).toBeNull()
  await refuses(f.run(readHouseholdPassword(casa), ENV, AS_BRUNO))
})

/** Ana, the only Dono of a Casa with its password saved and shared. */
async function onlyDono(f: Fixture) {
  const ana = await signUp(f, 'ana', 'Ana')
  const { household } = await f.ok(createHousehold({ name: 'Sala' }), ENV, ana)
  await f.ok(setHouseholdLogin(household, ...LOGIN), ENV, ana)
  const { token } = await f.ok(shareHousehold({ household }), ENV, ana)
  const revoke = () => f.ok(revokeAccess({ person: 'ana' }), ENV, AS_BRUNO)
  const kept = () =>
    ['household_passwords', 'household_links'].flatMap((table) =>
      stored(f, `SELECT household FROM ${table}`),
    )
  return { token, path: `households/${household}.md`, revoke, kept }
}

test.skipIf(!onSqlite)(
  'a Casa left with no Dono keeps neither the password nor the link',
  async () => {
    const f = useFixture()
    const { token, revoke, kept } = await onlyDono(f)
    expect(kept()).toHaveLength(2)

    await revoke()

    expect(kept()).toEqual([])
    expect(await opens(f, token)).toBeNull()
    await refuses(f.run(signInHousehold(...LOGIN)))
  },
)

test.skipIf(!onSqlite)(
  'a Casa that cannot be read lets no one in, and is as it was once repaired',
  async () => {
    const f = useFixture()
    const { token, path, revoke, kept } = await onlyDono(f)
    const before = f.docs.read(path)!
    f.docs.write(path, '---\nname: [\nmembers: [ana]\n---\n')

    await revoke()

    expect(await enters(f, token)).toBe(false)
    await refuses(f.run(signInHousehold(...LOGIN)))
    expect(kept()).toHaveLength(2)
    f.docs.write(path, before)
    expect(await enters(f, token)).toBe(true)
  },
)
