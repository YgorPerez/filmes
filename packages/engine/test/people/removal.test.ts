import { DatabaseSync } from 'node:sqlite'
import { expect, onTestFinished, test } from 'vite-plus/test'
import {
  claimByLink,
  computePredictions,
  createClaimLink,
  createHousehold,
  deleteHousehold,
  deleteMyAccount,
  makeEngine,
  personCreate,
  personDelete,
  readClaimLink,
  readHouseholdDebrid,
  setHouseholdDebrid,
} from '../../src/index.ts'
import {
  engineUsersDb,
  onSqlite,
  useFixture,
  type Fixture,
} from '../fixture.ts'
import { signUp } from '../households/support.ts'

// A Pessoa, a Conta or a Casa goes whole or stays whole (#3205): documents
// and rows in one transaction, and nothing left under a slug for the next.

const ENV = { FILMES_DEBRID_CHAVE: 'fake-encryption-key-for-tests' }

const users = <A>(f: Fixture, step: (db: DatabaseSync) => A) => {
  const db = new DatabaseSync(engineUsersDb(f))
  try {
    return step(db)
  } finally {
    db.close()
  }
}
/** users.sqlite refuses to lose a row of `table` while `run` runs. */
async function stopped(f: Fixture, table: string, run: () => Promise<unknown>) {
  users(f, (db) =>
    db.exec(
      `CREATE TRIGGER stop BEFORE DELETE ON ${table} BEGIN SELECT RAISE(ABORT, 'stop'); END`,
    ),
  )
  const outcome = await run().then(
    (done) => done,
    () => ({ exitCode: 1 }),
  )
  users(f, (db) => db.exec('DROP TRIGGER stop'))
  expect(outcome).not.toMatchObject({ exitCode: 0 })
}
const count = (f: Fixture, table: string) =>
  users(f, (db) => db.prepare(`SELECT * FROM ${table}`).all().length)

const withKey = async (f: Fixture) => {
  const ana = await signUp(f, 'ana', 'Ana')
  const { household } = await f.ok(createHousehold({ name: 'Sala' }), {}, ana)
  await f.ok(
    setHouseholdDebrid({ household, service: 'torbox', key: 'fake-key' }),
    ENV,
    ana,
  )
  return { ana, household, path: `households/${household}.md` }
}

/** Ana's Conta, with a link to the Pessoa Nina a keeper made. */
const withLink = async (f: Fixture) => {
  const ana = await signUp(f, 'ana', 'Ana')
  const beto = await signUp(f, 'beto', 'Beto')
  await f.ok(personCreate({ name: 'Nina' }), {}, beto)
  const { token } = await f.ok(createClaimLink({ person: 'nina' }), {}, beto)
  const claim = () =>
    f.run(
      claimByLink({
        token,
        identity: { sub: 'ana', email: 'ana@example.org', name: 'Ana' },
      }),
    )
  return { ana, beto, token, claim }
}

test.skipIf(!onSqlite)('a Casa whose rows cannot go stays whole', async () => {
  const f = useFixture()
  const { ana, household, path } = await withKey(f)
  const before = f.docs.read(path)
  const remove = () => f.run(deleteHousehold({ household }), {}, ana)

  await stopped(f, 'household_debrid', remove)
  expect(f.docs.read(path)).toBe(before)

  expect(await remove()).toMatchObject({ exitCode: 0 })
  expect(f.docs.exists(path)).toBe(false)
  expect(count(f, 'household_debrid')).toBe(0)
})

test.skipIf(!onSqlite)(
  'a Pessoa whose rows cannot go stays whole',
  async () => {
    const f = useFixture()
    const { beto } = await withLink(f)
    const remove = () => f.run(personDelete({ person: 'nina' }), {}, beto)

    await stopped(f, 'claim_links', remove)
    expect(f.docs.exists('people/nina.md')).toBe(true)

    expect(await remove()).toMatchObject({ exitCode: 0 })
    expect(count(f, 'claim_links')).toBe(0)
  },
)

test.skipIf(!onSqlite)('a Conta whose rows cannot go stays whole', async () => {
  const f = useFixture()
  const { ana, path } = await withKey(f)
  const remove = () => f.run(deleteMyAccount({ confirm: 'ana' }), {}, ana)

  await stopped(f, 'accounts', remove)
  expect(f.docs.exists('people/ana.md')).toBe(true)
  expect(f.docs.exists(path)).toBe(true)
  expect(count(f, 'household_debrid')).toBe(1)

  expect(await remove()).toMatchObject({ exitCode: 0 })
  expect(count(f, 'household_debrid')).toBe(0)
})

test.skipIf(!onSqlite)(
  'a claim that cannot take the old Pessoa out changes nothing',
  async () => {
    const f = useFixture()
    const { beto, token, claim } = await withLink(f)
    // A link to the old Pessoa from before her Conta: a row that must go.
    users(f, (db) =>
      db.exec(
        "INSERT INTO claim_links VALUES ('old', 'ana', NULL, '2026-01-01', '2026-01-08', NULL, NULL)",
      ),
    )

    await stopped(f, 'claim_links', claim)
    expect(f.docs.exists('people/ana.md')).toBe(true)
    expect(await f.ok(readClaimLink(token), {}, beto)).toMatchObject({
      status: 'valid',
    })

    expect(await claim()).toMatchObject({
      output: { kind: 'account', login: { person: 'nina' } },
    })
    expect(f.docs.exists('people/ana.md')).toBe(false)
  },
)

test.skipIf(!onSqlite)(
  'the Notas previstas of a Pessoa go with her',
  async () => {
    const f = useFixture()
    const { beto } = await withLink(f)
    await f.ok(computePredictions({ person: 'nina' }), {}, { account: null })
    const predicted = () => {
      const db = new DatabaseSync(
        f.database.replace(/\.sqlite$/, '-cache.sqlite'),
      )
      try {
        return db.prepare('SELECT person FROM predicted_sets').all()
      } finally {
        db.close()
      }
    }
    expect(predicted()).toHaveLength(1)

    await f.ok(personDelete({ person: 'nina' }), {}, beto)
    expect(predicted()).toEqual([])
  },
)

test.skipIf(!onSqlite)('a removal says which Casas ended with it', async () => {
  const f = useFixture()
  const { ana, household } = await withKey(f)
  const done = await f.ok(deleteMyAccount({ confirm: 'ana' }), {}, ana)
  expect(done.households).toEqual([household])
})

test.skipIf(!onSqlite)(
  'a new Casa takes no key an earlier one of its slug left',
  async () => {
    const f = useFixture()
    const { ana, household, path } = await withKey(f)
    f.docs.remove(path)

    const next = await f.ok(createHousehold({ name: 'Sala' }), {}, ana)
    expect(next.household).toBe(household)
    expect(await f.ok(readHouseholdDebrid({ household }), ENV, ana)).toEqual([])
  },
)

test.each([
  ['its Dono', 'owner: zeca\nattendees: [bruno]'],
  [
    'a Presente of an earlier version',
    'owner: bruno\nattendees: [bruno]\nversions:\n- attendees: [bruno, zeca]',
  ],
])('a Pessoa a Session names as %s stays', async (_, front) => {
  const f = useFixture()
  await f.ok(personCreate({ name: 'Zeca' }))
  f.docs.write(
    'sessions/2026-11-01-sala.md',
    `---\ndate: 2026-11-01\n${front}\nrule: {name: default}\nrecommendation: []\n---\n`,
  )

  expect(await f.run(personDelete({ person: 'zeca' }))).toMatchObject({
    output: { error: { reason: 'in_session' } },
  })
  expect(f.docs.exists('people/zeca.md')).toBe(true)
})

const flag = (status: string) =>
  `---\nreporter: caio\ntarget: 'profile:ana'\nowner: ana\nreason: other\n'on': '2026-11-01'\nstatus: ${status}\n---\nx\n`

test.skipIf(!onSqlite).each([
  [
    'a public comment',
    'comments/diary/2026-11-01-1/2026-11-02-1.md',
    "---\nauthor: ana\nwritten: '2026-11-02'\n---\nx\n",
  ],
  [
    'a Curtida',
    'hearts/ana.md',
    "---\nhearts:\n- {target: 'diary:2026-11-01-1', since: '2026-11-02'}\n---\n",
  ],
  [
    'whom she follows',
    'follows/ana.md',
    "---\nfollowing:\n- {person: caio, since: '2026-11-02'}\n---\n",
  ],
  [
    'a Bloqueio',
    'blocks/ana.md',
    "---\nblocks:\n- {person: caio, since: '2026-11-02'}\n---\n",
  ],
  ['a Programa', 'programs/ana.json', '[]'],
  ['an open Denúncia about her', 'moderation/flags/000001.md', flag('open')],
  [
    'an Oculto of her Perfil',
    'moderation/hidden.md',
    "---\nhidden:\n- {target: 'profile:ana', by: bruno, 'on': '2026-11-02', reason: x}\n---\n",
  ],
])('%s keeps the old Pessoa of a claim', async (_, path, text) => {
  const f = useFixture()
  const { claim } = await withLink(f)
  f.docs.write(path, text)

  expect(await claim()).toMatchObject({ output: { kind: 'account' } })
  expect(f.docs.exists('people/ana.md')).toBe(true)
  expect(f.docs.exists(path)).toBe(true)
})

/** A line more in the frontmatter of her file. */
const addToFile = (f: Fixture, slug: string, more: string) => {
  const path = `people/${slug}.md`
  f.docs.write(
    path,
    f.docs.read(path).replace('\nvetoes:', `\n${more}\nvetoes:`),
  )
}

test.skipIf(!onSqlite).each([
  [
    'a Lista do Finder',
    'watchlist:\n- {film: tt9000301, label: Um filme, date: 2026-11-02, added_by: ana}',
  ],
  ['a rating prompt answered', 'playback_ratings: {tt9000301: 1}'],
  [
    'where she stopped a film',
    'playback_positions:\n- {film: tt9000301, household: sala, position: 60, revision: 1}',
  ],
  ['a Session she hid', "hidden_sessions: ['2026-11-01-sala']"],
])('%s in her file keeps the old Pessoa of a claim', async (_, more) => {
  const f = useFixture()
  const { claim } = await withLink(f)
  addToFile(f, 'ana', more)
  const before = f.docs.read('people/ana.md')
  expect(before).toContain(more)

  expect(await claim()).toMatchObject({ output: { kind: 'account' } })
  expect(f.docs.read('people/ana.md')).toContain(more.split(':')[0])
  // Kept, and no longer Dono.
  expect(f.docs.read('people/ana.md')).not.toContain('owner: true')
})

test.skipIf(!onSqlite).each([
  ['a field this version does not know', 'future_key: [a, b]'],
  [
    'an entry this version cannot use',
    'playback_positions:\n- {film: tt9000301, position: 60, revision: 1}',
  ],
])('%s in her file keeps the old Pessoa of a claim', async (_, more) => {
  const f = useFixture()
  const { claim } = await withLink(f)
  addToFile(f, 'ana', more)
  expect(f.docs.read('people/ana.md')).toContain(more)

  expect(await claim()).toMatchObject({ output: { kind: 'account' } })
  expect(f.docs.exists('people/ana.md')).toBe(true)
})

test.skipIf(!onSqlite)(
  'an old Pessoa whose file cannot be read stops the claim',
  async () => {
    const f = useFixture()
    const { claim } = await withLink(f)
    addToFile(f, 'ana', 'watchlist: [x]')
    const before = f.docs.read('people/ana.md')

    expect(await claim()).toMatchObject({
      output: { error: { code: 'invalid_data' } },
    })
    expect(f.docs.read('people/ana.md')).toBe(before)
    expect(f.docs.read('people/nina.md')).not.toContain('owner: true')
    expect(
      users(f, (db) =>
        db
          .prepare(
            'SELECT count(*) AS n FROM claim_links WHERE used_on IS NULL',
          )
          .get(),
      ),
    ).toEqual({ n: 1 })
  },
)

test.skipIf(!onSqlite)(
  'words of her own in the body keep the old Pessoa of a claim, empty titles do not',
  async () => {
    const f = useFixture()
    const { claim } = await withLink(f)
    f.docs.write(
      'people/ana.md',
      `${f.docs.read('people/ana.md')}\n## Notas soltas\n\nGosta de sala vazia.\n`,
    )
    await claim()
    expect(f.docs.read('people/ana.md')).toContain('Gosta de sala vazia.')

    const g = useFixture()
    const other = await withLink(g)
    g.docs.write(
      'people/ana.md',
      `${g.docs.read('people/ana.md')}\n## Declarados\n`,
    )
    await other.claim()
    expect(g.docs.exists('people/ana.md')).toBe(false)
  },
)

test.skipIf(!onSqlite)(
  'the old Pessoa of a claim stays when another Conta keeps her',
  async () => {
    const f = useFixture()
    const { beto, claim } = await withLink(f)
    users(f, (db) =>
      db
        .prepare("INSERT INTO person_access VALUES ('ana', ?, 'keeper')")
        .run(beto.account),
    )

    expect(await claim()).toMatchObject({ output: { kind: 'account' } })
    expect(f.docs.exists('people/ana.md')).toBe(true)
  },
)

test.skipIf(!onSqlite)(
  'two claims of one Conta at once give her one Pessoa',
  async () => {
    const f = useFixture()
    const { beto, token } = await withLink(f)
    await f.ok(personCreate({ name: 'Rita' }), {}, beto)
    const other = await f.ok(createClaimLink({ person: 'rita' }), {}, beto)
    const engine = makeEngine(f.vars)
    onTestFinished(() => engine.dispose())
    const identity = { sub: 'ana', email: 'ana@example.org', name: 'Ana' }

    const done = await Promise.all(
      [token, other.token].map((one) =>
        engine.run(claimByLink({ token: one, identity })),
      ),
    )

    const kinds = done.map((d) => (d.exitCode === 0 ? d.output : null))
    expect(kinds).toContainEqual(expect.objectContaining({ kind: 'account' }))
    expect(kinds).toContainEqual({ kind: 'refused', reason: 'changed' })
    const owners = ['nina', 'rita'].filter((slug) =>
      f.docs.read(`people/${slug}.md`).includes('owner: true'),
    )
    expect(owners).toHaveLength(1)
  },
)

test.skipIf(!onSqlite)(
  'a Denúncia already dismissed does not keep her',
  async () => {
    const f = useFixture()
    const { claim } = await withLink(f)
    f.docs.write('moderation/flags/000001.md', flag('dismissed'))

    await claim()
    expect(f.docs.exists('people/ana.md')).toBe(false)
  },
)
