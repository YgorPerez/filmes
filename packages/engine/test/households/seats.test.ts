import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vite-plus/test'
import {
  addHouseholdMember,
  claimByLink,
  createClaimLink,
  createHousehold,
  deleteMyAccount,
  addToHouseholdList,
  listHouseholds,
  openDevice,
  pairTv,
  personCreate,
  personDelete,
  revokeAccess,
  readClaimLink,
  readHousehold,
  setHouseholdDebrid,
  setHouseholdLogin,
  sharedProfiles,
  signInHousehold,
  signInDevice,
  tvProfiles,
} from '../../src/index.ts'
import {
  engineUsersDb,
  onSqlite,
  useFixture,
  type Fixture,
} from '../fixture.ts'
import { errorOf, refuses, signUp } from './support.ts'

// A Pessoa's place in a Casa goes with her (#3205): the Casas keep their
// members by slug, so a slug in one is never given to someone else.

const ENV = { FILMES_DEBRID_CHAVE: 'fake-encryption-key-for-tests' }
const LOGIN = ['sala-azul', 'uma senha da fixture'] as const

/** Two Contas and a Casa of both, made by the first. */
async function pair(f: Fixture) {
  const ana = await signUp(f, 'ana', 'Ana')
  const beto = await signUp(f, 'beto', 'Beto')
  const { household } = await f.ok(
    createHousehold({ name: 'Casa das Notas', members: ['beto'] }),
    {},
    // As a script: a Conta does not find another by name.
    { owner: ana.owner, account: null },
  )
  return { ana, beto, casa: { household } }
}
const leaves = (f: Fixture, as: { owner: string }) =>
  f.ok(deleteMyAccount({ confirm: as.owner }), {}, as)
const rows = (f: Fixture, table: string) => {
  const db = new DatabaseSync(engineUsersDb(f))
  try {
    return db.prepare(`SELECT * FROM ${table}`).all()
  } finally {
    db.close()
  }
}
const doc = (f: Fixture, household: string) =>
  f.docs.read(`households/${household}.md`)

test.skipIf(!onSqlite)(
  'a deleted Conta leaves her Casas, which stop naming her',
  async () => {
    const f = useFixture()
    const { ana, beto, casa } = await pair(f)
    await leaves(f, ana)

    expect(await f.ok(readHousehold(casa), {}, beto)).toMatchObject({
      members: ['beto'],
      createdBy: 'pessoa-excluida',
    })
    expect(doc(f, casa.household)).not.toMatch(/\bana\b/u)

    const other = await signUp(f, 'other', 'Ana')
    expect(await f.ok(listHouseholds({}), {}, other)).toMatchObject({
      households: [],
    })
  },
)

test.skipIf(!onSqlite)(
  'a Casa filed under her name stays with the others',
  async () => {
    const f = useFixture()
    const { ana, beto } = await pair(f)
    const { household } = await f.ok(
      createHousehold({ name: 'Ana', members: ['beto'] }),
      {},
      { owner: ana.owner, account: null },
    )
    expect(household).toBe('ana')

    await leaves(f, ana)

    expect(await f.ok(readHousehold({ household }), {}, beto)).toMatchObject({
      members: ['beto'],
    })
  },
)

test.skipIf(!onSqlite)(
  'a slug a Casa still has as a member is given to no one new',
  async () => {
    const f = useFixture()
    const { ana, beto, casa } = await pair(f)
    const before = doc(f, casa.household)
    await leaves(f, ana)
    // A Conta deleted before this left her place behind.
    f.docs.write(`households/${casa.household}.md`, before)

    const other = await signUp(f, 'other', 'Ana')
    expect(other.owner).toBe('ana-2')
    expect((await f.run(readHousehold(casa), {}, other)).exitCode).not.toBe(0)
    expect(
      await errorOf(
        f.run(personCreate({ name: 'Ana', slug: 'ana' }), {}, beto),
      ),
    ).toMatchObject({ code: 'person_exists' })
  },
)

test.skipIf(!onSqlite)(
  'the last Dono to go ends every way into the Casa, and the others keep it',
  async () => {
    const f = useFixture()
    const { ana, beto } = await pair(f)
    // Nina is no Dono, and Beto keeps her.
    await f.ok(personCreate({ name: 'Nina' }), {}, beto)
    const { household } = await f.ok(
      createHousehold({ name: 'Casa da Nina' }),
      {},
      ana,
    )
    f.docs.write(
      `households/${household}.md`,
      doc(f, household).replace('members: [ana]', 'members: [ana, nina]'),
    )
    await f.ok(setHouseholdLogin(household, ...LOGIN), ENV, ana)
    const device = await f.ok(signInDevice(...LOGIN), ENV)
    const browser = await f.ok(signInHousehold(...LOGIN), ENV)
    const tv = await f.ok(pairTv(household), ENV, ana)
    await f.ok(
      setHouseholdDebrid({ household, service: 'torbox', key: 'fake-key' }),
      ENV,
      ana,
    )
    await f.ok(
      addToHouseholdList({ household, film: 'tt9000301', person: 'nina' }),
      ENV,
      { owner: ana.owner, account: null },
    )
    await f.ok(tvProfiles(device.deviceToken), ENV)
    await f.ok(tvProfiles(tv.deviceToken), ENV)
    await f.ok(sharedProfiles(browser), ENV)

    await leaves(f, ana)

    expect(doc(f, household)).toContain('members: [nina]')
    expect(doc(f, household)).toContain('tt9000301')
    expect(doc(f, household)).not.toMatch(/household_login|tv_devices/u)
    await refuses(f.run(signInHousehold(...LOGIN), ENV))
    await refuses(f.run(sharedProfiles(browser), ENV))
    await refuses(f.run(tvProfiles(device.deviceToken), ENV))
    await refuses(f.run(tvProfiles(tv.deviceToken), ENV))
    expect(rows(f, 'household_access')).toEqual([])
    expect(rows(f, 'household_debrid')).toEqual([])
  },
)

test.skipIf(!onSqlite)(
  'a Casa of only the Pessoas who went goes with them, and its keys too',
  async () => {
    const f = useFixture()
    const ana = await signUp(f, 'ana', 'Ana')
    const { household } = await f.ok(
      createHousehold({ name: 'Só da Ana' }),
      {},
      ana,
    )
    await f.ok(
      setHouseholdDebrid({ household, service: 'torbox', key: 'fake-key' }),
      ENV,
      ana,
    )
    await f.ok(setHouseholdLogin(household, ...LOGIN), ENV, ana)

    await leaves(f, ana)

    expect(f.docs.exists(`households/${household}.md`)).toBe(false)
    expect(rows(f, 'household_debrid')).toEqual([])
    expect(rows(f, 'household_access')).toEqual([])
  },
)

test.skipIf(!onSqlite)(
  'a Pessoa taken out leaves her Casas, and the link that gave her dies',
  async () => {
    const f = useFixture()
    const { beto, casa } = await pair(f)
    await f.ok(personCreate({ name: 'Nina' }), {}, beto)
    await f.ok(addHouseholdMember({ ...casa, person: 'nina' }), {}, beto)
    const { token } = await f.ok(createClaimLink({ person: 'nina' }), {}, beto)

    await f.ok(personDelete({ person: 'nina' }), {}, beto)

    expect(await f.ok(readHousehold(casa), {}, beto)).toMatchObject({
      members: ['ana', 'beto'],
    })
    await f.ok(personCreate({ name: 'Nina' }), {}, beto)
    expect(await f.ok(readClaimLink(token))).toEqual({ status: 'unknown' })
  },
)

test.skipIf(!onSqlite)(
  'the Pessoa in a Casa stays when her Conta claims another',
  async () => {
    const f = useFixture()
    const { ana, beto, casa } = await pair(f)
    await f.ok(personCreate({ name: 'Nina' }), {}, beto)
    const { token } = await f.ok(createClaimLink({ person: 'nina' }), {}, beto)

    await f.ok(
      claimByLink({
        token,
        identity: { sub: 'ana', email: 'ana@example.org', name: 'Ana' },
      }),
    )

    expect(f.docs.exists('people/ana.md')).toBe(true)
    expect(doc(f, casa.household)).toMatch(/members: \[ana, beto\]/u)
    expect(ana.owner).toBe('ana')
  },
)

test.skipIf(!onSqlite)(
  'a claim by the only Dono of a Casa ends every way into it',
  async () => {
    const f = useFixture()
    const ana = await signUp(f, 'ana', 'Ana')
    const beto = await signUp(f, 'beto', 'Beto')
    await f.ok(personCreate({ name: 'Nina' }), {}, beto)
    const { token } = await f.ok(createClaimLink({ person: 'nina' }), {}, beto)
    const make = (name: string, members: string[] = []) =>
      f.ok(
        createHousehold({ name, members }),
        {},
        {
          owner: ana.owner,
          account: null,
        },
      )
    const { household } = await make('Sala')
    const shared = await make('Com o Beto', ['beto'])
    await f.ok(
      setHouseholdDebrid({ household, service: 'torbox', key: 'fake-key' }),
      ENV,
      ana,
    )
    await f.ok(setHouseholdLogin(household, ...LOGIN), ENV, ana)
    const tv = await f.ok(pairTv(household), ENV, ana)
    const kept = await f.ok(pairTv(shared.household), ENV, ana)

    await f.ok(
      claimByLink({
        token,
        identity: { sub: 'ana', email: 'ana@example.org', name: 'Ana' },
      }),
    )

    expect(doc(f, household)).toContain('members: [ana]')
    await refuses(f.run(signInHousehold(...LOGIN), ENV))
    await refuses(f.run(tvProfiles(tv.deviceToken), ENV))
    expect(rows(f, 'household_debrid')).toEqual([])
    // Beto is still a Dono of the other.
    await f.ok(tvProfiles(kept.deviceToken), ENV)
  },
)

test.skipIf(!onSqlite)(
  'taking the access of the only Dono of a Casa ends every way into it',
  async () => {
    const f = useFixture()
    const ana = await signUp(f, 'ana', 'Ana')
    const { household } = await f.ok(createHousehold({ name: 'Sala' }), {}, ana)
    await f.ok(
      setHouseholdDebrid({ household, service: 'torbox', key: 'fake-key' }),
      ENV,
      ana,
    )
    await f.ok(setHouseholdLogin(household, ...LOGIN), ENV, ana)
    const tv = await f.ok(pairTv(household), ENV, ana)

    await f.ok(revokeAccess({ person: 'ana' }), {}, { owner: 'bruno' })

    expect(doc(f, household)).toContain('members: [ana]')
    await refuses(f.run(signInHousehold(...LOGIN), ENV))
    await refuses(f.run(tvProfiles(tv.deviceToken), ENV))
    expect(rows(f, 'household_debrid')).toEqual([])
  },
)

const UNREADABLE = [
  ['without created_by', '---\nname: Outra\nmembers: [beto]\n---\n'],
  ['with a broken frontmatter', '---\nname: [\n---\n'],
] as const

test.skipIf(!onSqlite).each(UNREADABLE)(
  'a Casa of others %s stops no one from leaving or signing up',
  async (_, text) => {
    const f = useFixture()
    const { ana, beto } = await pair(f)
    await f.ok(personCreate({ name: 'Nina' }), {}, beto)
    f.docs.write('households/outra.md', text)

    await f.ok(personDelete({ person: 'nina' }), {}, beto)
    await leaves(f, ana)
    expect(f.docs.exists('people/ana.md')).toBe(false)
    expect(f.docs.read('households/outra.md')).toBe(text)
    expect((await signUp(f, 'caio', 'Caio')).owner).toBe('caio')
  },
)

test.skipIf(!onSqlite)(
  'a Casa that cannot be read and names her keeps her, and her slug',
  async () => {
    const f = useFixture()
    const { ana } = await pair(f)
    f.docs.write(
      'households/outra.md',
      '---\nname: [\nmembers: [ana, eva]\n---\n',
    )

    expect(
      await errorOf(f.run(deleteMyAccount({ confirm: 'ana' }), {}, ana)),
    ).toMatchObject({ code: 'invalid_data' })
    expect(f.docs.exists('people/ana.md')).toBe(true)
    expect((await signUp(f, 'eva', 'Eva')).owner).toBe('eva-2')
  },
)

test.skipIf(!onSqlite)(
  'a Casa that cannot be read and names her does not keep her access',
  async () => {
    const f = useFixture()
    await signUp(f, 'ana', 'Ana')
    const text = '---\nname: [\nmembers: [ana]\n---\n'
    f.docs.write('households/outra.md', text)

    await f.ok(revokeAccess({ person: 'ana' }), {}, { owner: 'bruno' })

    expect(f.docs.read('people/ana.md')).not.toContain('owner: true')
    expect(f.docs.read('people/ana.md')).not.toContain('email:')
    expect(f.docs.read('households/outra.md')).toBe(text)
  },
)

test.skipIf(!onSqlite)(
  'the remotes a TV remembers go with who brought them',
  async () => {
    const f = useFixture()
    const { ana, beto, casa } = await pair(f)
    const { id, deviceToken } = await f.ok(
      pairTv(casa.household, true),
      ENV,
      beto,
    )
    const path = `households/${casa.household}.md`
    const remote = (letter: string, person: string) =>
      `browser-${letter.repeat(16)}: {person: ${person}, added_on: '2026-11-20'}`
    const before = doc(f, casa.household)
    f.docs.write(
      path,
      before.replace(
        /^( +)([^\n]*paired_on: '?2026-11-20'?)\}/mu,
        `$1$2, remotes: {${remote('a', 'ana')}, ${remote('b', 'beto')}}}`,
      ),
    )
    expect(doc(f, casa.household)).toContain('person: ana')
    await f.ok(openDevice(deviceToken, 'a'.repeat(64)), ENV)
    const installation = /installation: \w+/u.exec(doc(f, casa.household))?.[0]
    expect(installation).toBeDefined()

    await leaves(f, ana)

    // What the TV said of itself (#3204) stays with it.
    expect(doc(f, casa.household)).toContain(installation)
    expect(doc(f, casa.household)).toContain('used_on:')

    expect(doc(f, casa.household)).toContain(id)
    expect(doc(f, casa.household)).toContain('person: beto')
    expect(doc(f, casa.household)).not.toContain('person: ana')
  },
)

test('no one is called as the Pessoas excluídas of the Sessions are', async () => {
  const f = useFixture()
  const { owner } = await signUp(f, 'other', 'Pessoa Excluída')
  expect(owner).not.toMatch(/^pessoa-excluida(-\d+)?$/u)
  await refuses(f.run(personCreate({ name: 'Pessoa excluída' })))
})
