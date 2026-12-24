import { describe, expect, onTestFinished, test } from 'vite-plus/test'
import {
  editReceipt,
  saveEditReceipt,
  accountAccess,
  accountLogin,
  grantAccess,
  makeEngine,
  personRename,
  personCreate,
  personDelete,
  readVisiblePeople,
  readPeople,
  revokeAccess,
  signIn,
  readPerson,
  personKeepers,
  personView,
  removeKeeper,
  type RunOptions,
  setProfilePin,
  claimByLink,
  claimLinkState,
  createClaimLink,
  readClaimLink,
  revokeClaimLinks,
  parseYaml,
  personReport,
  recommendSession,
  recordFeedback,
  resolvePerson,
  yamlToJson,
  ownerByEmail,
  personByEmail,
  personByLoginSlug,
  exportRatings,
  joinSession,
  listNamedSessions,
  listSessions,
  personSessions,
  readSession,
  accountDeletion,
  billboard,
  block,
  castVotes,
  computePredictions,
  dismissFlag,
  flag,
  follow,
  followers,
  hide,
  listCreate,
  profileHide,
  importTrakt,
  deleteMyAccount,
  reloadData,
} from '../../src/index.ts'
import { useFixture, type Fixture, doc, onSqlite, ROOT } from '../fixture.ts'
import { signedUp } from '../consent.ts'
import { writeFileSync, copyFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { watch } from '../social/watch.ts'
import { zipOf } from '../imports/zip.ts'

describe('accounts', () => {
  const google = (sub: string, email: string, name: string | null = null) => ({
    sub,
    email,
    name,
  })

  const account = async (
    fixture: Fixture,
    identity: ReturnType<typeof google>,
  ) => {
    const result = await fixture.ok(signIn(identity))
    if (result.kind !== 'account') throw new Error(`no account: ${result.kind}`)
    return result
  }

  const AS_BRUNO = { owner: 'bruno' }

  const codeOf = async (outcome: ReturnType<Fixture['run']>) => {
    const done = await outcome
    return done.exitCode === 0 ? 'ok' : done.output.error.code
  }

  describe('sign-up', () => {
    test('without a name from Google, the Pessoa is named by the e-mail', async () => {
      const fixture = useFixture()

      const created = await account(fixture, google('g-1', 'lia.m@example.org'))

      expect(created.login).toMatchObject({ person: 'lia-m', name: 'Lia M' })
    })
  })

  describe('the Donos of before sign-up', () => {
    test('a Dono links to her Pessoa and keeps every Pessoa of the moment', async () => {
      const fixture = useFixture()
      const people = (await fixture.ok(readPeople)).map((p) => p.slug)

      const vera = await account(
        fixture,
        google('g-vera', 'vera@example.org', 'Vera Lúcia'),
      )

      expect(vera).toMatchObject({
        created: false,
        login: { person: 'vera', name: 'Vera', email: 'vera@example.org' },
      })
      expect(fixture.docs.exists('people/vera-lucia.md')).toBe(false)
      const access = await fixture.ok(accountAccess(vera.account))
      expect(access).toContainEqual({ person: 'vera', role: 'self' })
      expect(
        access.filter((a) => a.role === 'keeper').map((a) => a.person),
      ).toEqual(people.filter((p) => p !== 'vera').sort())
    })
  })

  describe('two first logins of one Google account at once', () => {
    test.each([
      ['a Dono of before sign-up', 'vera@example.org'],
      ['a new sign-up', 'lia@example.org'],
    ])('%s gets the same account in both', async (_, email) => {
      // One engine, as the app has: login.e2e.ts logs Bruno in from the
      // desktop and the phone at once, and one came back `reivindicar`.
      const fixture = useFixture()
      const engine = makeEngine(fixture.vars)
      onTestFinished(() => engine.dispose())
      const identity = google(`g-${email}`, email)

      const login = async () => {
        const outcome = await engine.run(signIn(identity))
        if (outcome.exitCode !== 0 || outcome.output.kind !== 'account')
          throw new Error(`no account: ${JSON.stringify(outcome)}`)
        return outcome.output
      }

      const [one, two] = await Promise.all([login(), login()])

      expect(two.account).toBe(one.account)
      expect(two.login).toEqual(one.login)
    })
  })

  describe('the account of a login', () => {
    test('is no one when her Pessoa stops being Dono, or for an unknown id', async () => {
      const fixture = useFixture()
      const vera = await account(fixture, google('g-vera', 'vera@example.org'))

      await fixture.ok(revokeAccess({ person: 'vera' }), {}, { owner: 'bruno' })

      expect(await fixture.ok(accountLogin(vera.account))).toBeNull()
      expect(await fixture.ok(accountLogin('nobody'))).toBeNull()
    })
  })

  test('a warm engine sees a rename and a revocation by another engine', async () => {
    const fixture = useFixture()
    const vera = await fixture.ok(
      signedUp(google('g-vera', 'vera@example.org')),
    )
    if (vera.kind !== 'account') throw new Error(`no account: ${vera.kind}`)
    const engine = makeEngine(fixture.vars)
    onTestFinished(() => engine.dispose())
    const login = () => engine.run(accountLogin(vera.account))
    expect(await login()).toMatchObject({ output: { name: 'Vera' } })
    expect(await login()).toMatchObject({ output: { name: 'Vera' } })
    await fixture.ok(personRename({ person: 'vera', name: 'Vera Luz' }))
    expect(await login()).toMatchObject({ output: { name: 'Vera Luz' } })
    await fixture.ok(revokeAccess({ person: 'vera' }), {}, { owner: 'bruno' })
    expect(await login()).toEqual({ exitCode: 0, output: null })
  })

  test('a warm account gains a new keeper role and loses it before slug reuse', async () => {
    const fixture = useFixture()
    const nina = await account(
      fixture,
      google('g-nina', 'n@example.org', 'Nina'),
    )
    const as = { account: nina.account, owner: 'nina' }
    const engine = makeEngine(fixture.vars)
    onTestFinished(() => engine.dispose())
    const sees = async () => {
      const result = await engine.run(readVisiblePeople, as)
      if (result.exitCode !== 0) throw new Error(result.output.error.message)
      return result.output.map((person) => person.slug)
    }
    expect(await sees()).toEqual(['nina'])
    expect(
      (await engine.run(personCreate({ name: 'Teste' }), as)).exitCode,
    ).toBe(0)
    expect(await sees()).toEqual(['nina', 'teste'])
    expect(
      (await engine.run(personDelete({ person: 'teste' }), as)).exitCode,
    ).toBe(0)
    await fixture.ok(personCreate({ name: 'Teste' }))
    expect(await sees()).toEqual(['nina'])
  })

  // Access

  // A Pessoa's access (#166): an admin gives an existing Pessoa the Google
  // e-mail that makes her a Dono, and takes it away; her taste stays.

  const file = (slug: string) => doc('people', `${slug}.md`)

  describe('giving access', () => {
    test.each([
      ['', 'email_required'],
      ['quim@x', 'invalid_email'],
      ['Vera@example.org', 'email_taken'],
    ])('refuses %j: %s', async (email, reason) => {
      const fixture = useFixture()
      const outcome = await fixture.run(
        grantAccess({ person: 'quim', email }),
        {},
        AS_BRUNO,
      )
      expect(outcome).toMatchObject({
        exitCode: 2,
        output: { error: { code: 'invalid_usage', reason } },
      })
      const quim = await fixture.ok(readPerson(file('quim')))
      expect(quim.owner).toBe(false)
      expect(quim.email).toBeNull()
    })
  })

  describe('taking access away', () => {
    test('changes nothing on a Pessoa without access', async () => {
      const fixture = useFixture()
      const before = fixture.docs.read(file('quim'))
      const result = await fixture.ok(
        revokeAccess({ person: 'quim' }),
        {},
        AS_BRUNO,
      )
      expect(result).toEqual({ person: 'quim', new: false })
      expect(fixture.docs.read(file('quim'))).toBe(before)
    })
  })

  // Claim

  // Claiming by e-mail (#518, map #458): a Pessoa no Conta is yet, with the
  // e-mail a new Google login verified, becomes that Conta's own Pessoa
  // (`self`), Dono of herself, with her taste; who kept her stays a keeper
  // until she takes one away.

  const as = (signed: { account: string; login: { person: string } }) =>
    ({ account: signed.account, owner: signed.login.person }) as RunOptions

  describe('claim by e-mail at sign-up', () => {
    test('a Pessoa a Conta already is is never claimed again', async () => {
      const fixture = useFixture()
      const iara = await account(fixture, google('g-iara', 'iara@example.org'))
      // A claim cut between users.sqlite and her file: the Conta is hers, the
      // file not yet Dono.
      fixture.docs.write(
        'people/iara.md',
        fixture.docs.read('people/iara.md').replace('owner: true\n', ''),
      )

      expect(
        await fixture.ok(signIn(google('g-other', 'iara@example.org', 'Iara'))),
      ).toEqual({ kind: 'claim' })
      expect(fixture.docs.exists('people/iara-2.md')).toBe(false)
      // Her own next login finishes it.
      expect(
        await account(fixture, google('g-iara', 'iara@example.org')),
      ).toMatchObject({
        account: iara.account,
        login: { person: 'iara' },
      })
      expect(fixture.docs.read('people/iara.md')).toMatch(/^owner: true$/m)
    })
  })

  describe('keepers after a claim', () => {
    test('stay after the claim, and she sees them', async () => {
      const fixture = useFixture()
      const bruno = await account(
        fixture,
        google('g-bruno', 'bruno@example.org'),
      )
      const iara = await account(fixture, google('g-iara', 'iara@example.org'))

      expect(await codeOf(fixture.run(personView('iara'), {}, as(bruno)))).toBe(
        'ok',
      )
      expect(await fixture.ok(personKeepers('iara'), {}, as(iara))).toEqual([
        { person: 'bruno', name: 'Bruno' },
      ])
    })
  })

  describe('keeper access', () => {
    test('removing one takes away that Conta’s access', async () => {
      const fixture = useFixture()
      const bruno = await account(
        fixture,
        google('g-bruno', 'bruno@example.org'),
      )
      const iara = await account(fixture, google('g-iara', 'iara@example.org'))

      expect(
        await fixture.ok(
          removeKeeper({ person: 'iara', keeper: 'bruno' }),
          {},
          as(iara),
        ),
      ).toEqual({ removed: true })

      expect(await fixture.ok(personKeepers('iara'), {}, as(iara))).toEqual([])
      expect(await codeOf(fixture.run(personView('iara'), {}, as(bruno)))).toBe(
        'unknown_person',
      )
      expect(
        await fixture.ok(
          removeKeeper({ person: 'iara', keeper: 'bruno' }),
          {},
          as(iara),
        ),
      ).toEqual({ removed: false })
    })
  })

  // Claim link

  // The Link de reivindicação (#521, map #458): a keeper hands a Pessoa with
  // no Conta over to her own Google account. One use, 7 days, revocable; the
  // account that opens it becomes `self` of her, and the keepers stay.

  /** Vera's Conta, keeper of every Pessoa of the fixture. */
  const asVera = async (fixture: Fixture): Promise<RunOptions> => {
    const vera = await fixture.ok(signIn(google('g-vera', 'vera@example.org')))
    if (vera.kind !== 'account') throw new Error('no account')
    return { account: vera.account, owner: 'vera' }
  }

  /** A Link de reivindicação for Teo, made by Vera. */
  const teoLink = async (fixture: Fixture) => {
    const as = await asVera(fixture)
    const made = await fixture.ok(createClaimLink({ person: 'teo' }), {}, as)
    return { as, token: made.token }
  }

  describe('Link de reivindicação', () => {
    test('the keeper loses PIN control when the Pessoa claims a Conta', async () => {
      const fixture = useFixture()
      const { as, token } = await teoLink(fixture)
      await fixture.ok(setProfilePin('teo', '1256'), {}, as)
      const claimed = await fixture.ok(
        claimByLink({ token, identity: google('g-teo', 'teo@example.org') }),
      )
      if (claimed.kind !== 'account') throw new Error('no account')
      expect(
        (await fixture.run(setProfilePin('teo', null), {}, as)).exitCode,
      ).not.toBe(0)
      await fixture.ok(
        setProfilePin('teo', null),
        {},
        { owner: 'teo', account: claimed.account },
      )
    })

    test('a revoked link, or one a newer link replaced, refuses', async () => {
      const fixture = useFixture()
      const { as, token } = await teoLink(fixture)
      const newer = await fixture.ok(createClaimLink({ person: 'teo' }), {}, as)

      expect(await fixture.ok(readClaimLink(token))).toEqual({
        status: 'revoked',
      })
      expect(await fixture.ok(claimLinkState('teo'), {}, as)).toEqual({
        claimable: true,
        live: { expiresOn: '2026-11-27' },
      })
      expect(
        await fixture.ok(revokeClaimLinks({ person: 'teo' }), {}, as),
      ).toEqual({ person: 'teo', revoked: 1 })
      expect(
        await fixture.ok(
          claimByLink({
            token: newer.token,
            identity: google('g-teo', 'teo@example.org'),
          }),
        ),
      ).toEqual({ kind: 'refused', reason: 'revoked' })
      expect(await fixture.ok(claimLinkState('teo'), {}, as)).toEqual({
        claimable: true,
        live: null,
      })
      expect(await fixture.ok(readClaimLink('nonsense'))).toEqual({
        status: 'unknown',
      })
    })

    test('a new account whose e-mail another Pessoa has is refused', async () => {
      const fixture = useFixture()
      const { token } = await teoLink(fixture)

      expect(
        await fixture.ok(
          claimByLink({ token, identity: google('g-i', 'iara@example.org') }),
        ),
      ).toEqual({
        kind: 'refused',
        reason: 'email_taken',
      })
    })
  })

  // Owners

  // Several Donos (#131). The fixture has two: Bruno and Vera, each with her
  // own email. The logged-in one (`engine.run(op, { owner })`) is "dono",
  // "Você" on the Cartaz, the Dono who opens a Session and speaks for herself
  // in its Feedback, and signs the commit. With no login (a script, the
  // tests), the first Dono by slug, Bruno.

  const VERA = { owner: 'vera' }

  const front = (fixture: Fixture, id: string) => {
    const text = fixture.docs.read(doc('sessions', `${id}.md`))
    return yamlToJson(parseYaml(text.slice(4, text.indexOf('\n---', 4)))) as {
      owner: string
      feedback: { reactions: { person: string; relayed?: boolean }[] }
    }
  }

  describe('two Donos', () => {
    test('"dono" is the logged-in Dono, else the first by slug', async () => {
      const fixture = useFixture()

      expect((await fixture.ok(resolvePerson('dono'))).slug).toBe('bruno')
      expect((await fixture.ok(resolvePerson('Dono'), {}, VERA)).slug).toBe(
        'vera',
      )
    })

    test('who records the Feedback speaks for herself', async () => {
      const fixture = useFixture()
      const { session, films } = await fixture.ok(
        recommendSession({ attendees: ['dono', 'vera'] }),
      )
      expect(front(fixture, session.id).owner).toBe('bruno')

      const result = await fixture.ok(
        recordFeedback({
          session: session.id,
          film: films[0]!.id,
          ratings: ['dono=4,5', 'bruno=4'],
          comments: ['vera=lindo'],
        }),
        {},
        VERA,
      )

      expect(front(fixture, session.id).owner).toBe('vera')
      expect(front(fixture, session.id).feedback.reactions).toEqual([
        expect.objectContaining({ person: 'bruno', relayed: true }),
        expect.not.objectContaining({ relayed: true }),
      ])
      expect(result.withoutReaction).toEqual([])
    })

    test('a Relato about another Dono, never about the logged-in one', async () => {
      const fixture = useFixture()
      const report = (person: string) =>
        fixture.run(personReport({ person, text: 'curte drama' }), {}, VERA)

      expect((await report('bruno')).exitCode).toBe(0)
      expect(await report('dono')).toEqual({
        exitCode: 2,
        output: {
          error: {
            code: 'invalid_usage',
            message: 'o Dono falando do próprio gosto é Declarado, não Relato',
          },
        },
      })
    })
  })

  // Logins

  // Who may log in (#464): the app asks the engine which Pessoa has an
  // e-mail, and whether she is Dono, instead of reading filmes-dados itself.
  // The fixture has two Donos (Bruno, Vera) and Iara, with an e-mail and no
  // access.

  const writePeople = (fixture: Fixture, files: Record<string, string>) => {
    for (const [name, text] of Object.entries(files))
      writeFileSync(join(fixture.data, 'people', name), text)
  }

  describe('the login directory', () => {
    test('follows access given and taken away', async () => {
      const fixture = useFixture()

      await fixture.ok(
        grantAccess({ person: 'iara', email: 'iara@example.org' }),
        {},
        AS_BRUNO,
      )
      expect((await fixture.ok(ownerByEmail('iara@example.org')))?.person).toBe(
        'iara',
      )
      await fixture.ok(revokeAccess({ person: 'vera' }), {}, AS_BRUNO)
      expect(await fixture.ok(ownerByEmail('vera@example.org'))).toBeNull()
    })

    test('lets no one in by an e-mail two Pessoas share', async () => {
      const fixture = useFixture()
      writePeople(fixture, {
        'a.md': '---\nname: A\nemail: same@example.org\n---\n',
        'b.md': '---\nname: B\nemail: same@example.org\n---\n',
      })

      expect(await fixture.ok(personByEmail('same@example.org'))).toBeNull()
      expect(await fixture.ok(personByLoginSlug('a'))).toBeNull()
    })
  })

  // Isolation

  // Account isolation (#516, map #458): a Conta sees only the Pessoas it has
  // Acesso to (`self`, `keeper`) and the Sessions of their Donos or with her
  // among the Presentes; anything else is not there for it. The edge names the
  // Conta (`account`) or the logged-in Pessoa (`owner`, as the MCP does); the
  // Session link names neither and sees its Session.

  const AUTHOR = { name: 'Teste', email: 'teste@example.org' }

  /** A new Conta and her own Pessoa. */
  const signUp = async (fixture: Fixture, sub: string, name: string) => {
    const result = await fixture.ok(
      signIn({ sub, email: `${sub}@example.org`, name }),
    )
    if (result.kind !== 'account') throw new Error('no account')
    return { account: result.account, person: result.login.person }
  }

  /** Ana's Conta, a Pessoa she created and a Session of the two. */
  const anaWithSession = async (fixture: Fixture) => {
    const ana = await signUp(fixture, 'ana', 'Ana')
    const as: RunOptions = { account: ana.account, owner: ana.person }
    await fixture.ok(personCreate({ name: 'Caio', author: AUTHOR }), {}, as)
    const opened = await fixture.ok(
      recommendSession({ attendees: ['ana', 'caio'], count: 3 }),
      {},
      as,
    )
    return { ana, as, session: opened.session.id }
  }

  describe('account isolation', () => {
    test('another Conta lists nothing of hers and finds none of it', async () => {
      const fixture = useFixture()
      const { session } = await anaWithSession(fixture)
      const beto = await signUp(fixture, 'beto', 'Beto')
      const as: RunOptions = { account: beto.account, owner: beto.person }
      const run: Fixture['run'] = (effect) => fixture.run(effect, {}, as)

      expect(
        (await fixture.ok(readVisiblePeople, {}, as)).map((p) => p.slug),
      ).toEqual(['beto'])
      expect((await fixture.ok(listSessions, {}, as)).sessions).toEqual([])
      expect((await fixture.ok(listNamedSessions, {}, as)).sessions).toEqual([])
      for (const person of ['ana', 'caio', 'Caio', 'bruno'])
        expect(await codeOf(run(personView(person)))).toBe('unknown_person')
      expect(await codeOf(run(readSession(session)))).toBe('unknown_session')
      expect(await codeOf(run(exportRatings('caio', 'imdb')))).toBe(
        'unknown_person',
      )
      // Nor can she bring them to a Session of her own.
      expect(
        await codeOf(
          run(recommendSession({ attendees: ['beto', 'caio'], count: 3 })),
        ),
      ).toBe('unknown_person')
    })

    test('her own Conta sees the Pessoa she created and their Session', async () => {
      const fixture = useFixture()
      const { as, session } = await anaWithSession(fixture)

      expect(
        (await fixture.ok(readVisiblePeople, {}, as)).map((p) => p.slug),
      ).toEqual(['ana', 'caio'])
      expect(
        (await fixture.ok(listSessions, {}, as)).sessions.map((s) => s.id),
      ).toEqual([session])
      expect(
        (await fixture.ok(personSessions('caio'), {}, as)).recent.map(
          (s) => s.id,
        ),
      ).toEqual([session])
      expect(
        await codeOf(fixture.run(exportRatings('caio', 'imdb'), {}, as)),
      ).toBe('ok')
    })

    test('a guest of the Session link is kept by the Session Dono’s Conta', async () => {
      const fixture = useFixture()
      const { ana, as, session } = await anaWithSession(fixture)

      // No one is logged in on the link.
      const joined = await fixture.ok(joinSession({ session, name: 'Marina' }))

      expect(await fixture.ok(accountAccess(ana.account))).toContainEqual({
        person: joined.person,
        role: 'keeper',
      })
      expect(await codeOf(fixture.run(personView('marina'), {}, as))).toBe('ok')
    })
  })
})

describe('delete account', () => {
  const AUTHOR = { name: 'Teste', email: 'teste@example.org' }

  const signUp = async (fixture: Fixture, sub: string, name: string) => {
    const result = await fixture.ok(
      signIn({ sub, email: `${sub}@example.org`, name }),
    )
    if (result.kind !== 'account') throw new Error('no account')
    return { account: result.account, person: result.login.person }
  }

  const traktZip = () =>
    zipOf(
      ['ratings-movies.json', 'watched-history-1.json'].map(
        (name) =>
          [
            `trakt-export/${name}`,
            readFileSync(join(ROOT, 'tests/fixture/trakt', name)),
          ] as const,
      ),
    )

  const codeOf = async (outcome: ReturnType<Fixture['run']>) => {
    const done = await outcome
    return done.exitCode === 0 ? 'ok' : done.output.error.code
  }

  /** Ana with Caio, whom only she keeps, and a Session of the two; Beto
   * with a told Session where Ana was, with her Nota, comment and Voto. */
  const world = async (fixture: Fixture) => {
    const ana = await signUp(fixture, 'ana', 'Ana')
    const as: RunOptions = { account: ana.account }
    await fixture.ok(personCreate({ name: 'Caio', author: AUTHOR }), {}, as)
    const own = await fixture.ok(
      recommendSession({ attendees: ['ana', 'caio'], count: 3 }),
      {},
      as,
    )
    const beto = await signUp(fixture, 'beto', 'Beto')
    // Beto's Session with Ana, as a Dono of before sign-up would name her.
    const shared = await fixture.ok(
      recommendSession({ attendees: ['beto', 'ana'], count: 3 }),
      {},
      { owner: 'beto', account: null },
    )
    const id = shared.session.id
    const films = shared.films.map((f) => f.id)
    await fixture.ok(
      castVotes({
        session: id,
        person: 'ana',
        version: 1,
        votes: [{ film: films[0]!, vote: 'yes' }],
      }),
    )
    await fixture.ok(
      recordFeedback({
        session: id,
        film: films[0]!,
        ratings: ['beto=4', 'ana=5'],
        comments: ['ana=Ana adorou a trilha', 'beto=bom'],
      }),
      {},
      { owner: 'beto', account: null },
    )
    return { ana, as, beto, own: own.session.id, shared: id }
  }

  const frontOf = (text: string) =>
    yamlToJson(parseYaml(text.slice(4, text.indexOf('\n---', 4)))) as Record<
      string,
      any
    >

  const rows = (database: string, sql: string, ...params: string[]) => {
    const db = new DatabaseSync(database, { readOnly: true })
    try {
      return db.prepare(sql).all(...params)
    } finally {
      db.close()
    }
  }

  /** Every row of the derived database about one of the Pessoas. */
  const derivedRowsOf = (database: string, slugs: readonly string[]) => {
    const tables = rows(
      database,
      "SELECT m.name AS t FROM sqlite_master m, pragma_table_info(m.name) c WHERE m.type = 'table' AND c.name = 'pessoa'",
    ).map((r) => String(r['t']))
    const marks = slugs.map(() => '?').join(', ')
    return [
      ...tables.flatMap((t) =>
        rows(
          database,
          `SELECT * FROM ${t} WHERE pessoa IN (${marks})`,
          ...slugs,
        ),
      ),
      ...rows(
        database,
        `SELECT * FROM pessoas WHERE slug IN (${marks})`,
        ...slugs,
      ),
    ]
  }

  test.skipIf(!onSqlite)(
    'revoking access erases personal edit receipts with the account',
    async () => {
      const fixture = useFixture()
      const { as } = await world(fixture)
      const key = { person: 'ana', email: 'ana@example.org', operation: 'one' }
      const receipt = { payload: 'digest', destination: 'answer' }
      expect(await fixture.ok(saveEditReceipt(key, receipt), {}, as)).toBe(true)
      expect(await fixture.ok(editReceipt(key), {}, as)).toEqual(receipt)
      await fixture.ok(deleteMyAccount({ confirm: 'ana' }), {}, as)
      expect(await fixture.ok(editReceipt(key))).toBeNull()
    },
  )

  // deleteMyAccount:
  test.skipIf(!onSqlite)('says what goes before she confirms', async () => {
    const fixture = useFixture()
    const { as } = await world(fixture)

    expect(await fixture.ok(accountDeletion, {}, as)).toEqual({
      handle: 'ana',
      people: ['Caio'],
      backupsUntil: '2026-12-20',
    })
  })

  test.skipIf(!onSqlite)(
    'nothing of hers is readable after, and Beto’s Session shows "Pessoa excluída"',
    async () => {
      const fixture = useFixture()
      const { as, own, shared } = await world(fixture)
      await fixture.ok(
        importTrakt({
          person: 'ana',
          original: 'trakt.zip',
          content: traktZip(),
          author: AUTHOR,
        }),
        {},
        as,
      )
      expect(fixture.docs.exists('imports/ana')).toBe(true)

      const result = await fixture.ok(
        deleteMyAccount({ confirm: 'ana' }),
        {},
        as,
      )

      expect(result).toEqual({
        people: ['ana', 'caio'],
        erasedSessions: [own],
        anonymisedSessions: [shared],
        households: [],
        backupsUntil: '2026-12-20',
      })
      const all: RunOptions = { account: null }
      for (const person of ['ana', 'caio'])
        expect(await codeOf(fixture.run(personView(person), {}, all))).toBe(
          'unknown_person',
        )
      expect(fixture.docs.exists('people/ana.md')).toBe(false)
      expect(fixture.docs.exists('imports/ana')).toBe(false)
      expect(await codeOf(fixture.run(readSession(own), {}, all))).toBe(
        'unknown_session',
      )
      expect(fixture.docs.exists(doc('sessions', `${own}.md`))).toBe(false)

      // Beto's Session opens, with her as "Pessoa excluída", and without her
      // Nota, comment and Voto.
      const betoAs: RunOptions = {
        account: (await signUp(fixture, 'beto', 'Beto')).account,
      }
      const board = await fixture.ok(billboard({ session: shared }), {}, betoAs)
      expect(board.billboard.attendees.map((p) => p.name)).toEqual([
        'Beto',
        'Pessoa excluída',
      ])
      const text = fixture.docs.read(doc('sessions', `${shared}.md`))
      expect(text).not.toMatch(/\bana\b|\bAna\b/u)
      const front = frontOf(text)
      expect(front.attendees).toEqual(['beto', 'pessoa-excluida'])
      expect(
        front.feedback.reactions.map((r: { person: string }) => r.person),
      ).toEqual(['beto'])
      expect(JSON.stringify(front)).not.toContain('"vote":')
    },
  )

  test.skipIf(!onSqlite)(
    'the derived database keeps no row of them',
    async () => {
      const fixture = useFixture()
      const { as } = await world(fixture)

      await fixture.ok(deleteMyAccount({ confirm: 'ana' }), {}, as)

      expect(derivedRowsOf(fixture.database, ['ana', 'caio'])).toEqual([])
    },
  )

  test.skipIf(!onSqlite)(
    'the start-up reload drops a Pessoa and a Session the store no longer has',
    async () => {
      const fixture = useFixture()
      const { as, own } = await world(fixture)
      // A database built before the deletion (a `db:publish` of an older
      // filmes-dados) comes back on the next deploy.
      const before = join(fixture.root, 'before.sqlite')
      copyFileSync(fixture.database, before)
      await fixture.ok(deleteMyAccount({ confirm: 'ana' }), {}, as)
      copyFileSync(before, fixture.database)
      expect(derivedRowsOf(fixture.database, ['ana', 'caio'])).not.toEqual([])

      await fixture.ok(reloadData)

      expect(derivedRowsOf(fixture.database, ['ana', 'caio'])).toEqual([])
      expect(
        rows(fixture.database, 'SELECT * FROM sessoes WHERE id = ?', own),
      ).toEqual([])
    },
  )

  test.skipIf(!onSqlite)(
    'logging in again with her Google makes a new, empty Conta',
    async () => {
      const fixture = useFixture()
      const { ana, as } = await world(fixture)
      await fixture.ok(deleteMyAccount({ confirm: 'ana' }), {}, as)

      const again = await fixture.ok(
        signIn({ sub: 'ana', email: 'ana@example.org', name: 'Ana' }),
      )

      expect(again.kind).toBe('account')
      if (again.kind !== 'account') return
      expect(again.created).toBe(true)
      expect(again.account).not.toBe(ana.account)
      const view = await fixture.ok(
        personView('ana'),
        {},
        { account: again.account },
      )
      expect(view.vetoes).toEqual([])
    },
  )

  test.skipIf(!onSqlite)(
    'a Pessoa another Conta also keeps stays, and so do Beto’s',
    async () => {
      const fixture = useFixture()
      const { as, beto } = await world(fixture)
      // Beto keeps Caio too.
      const users = new DatabaseSync(fixture.usersDb)
      users
        .prepare("INSERT INTO person_access VALUES ('caio', ?, 'keeper')")
        .run(beto.account)
      users.close()

      const result = await fixture.ok(
        deleteMyAccount({ confirm: 'ana' }),
        {},
        as,
      )

      expect(result.people).toEqual(['ana'])
      expect(fixture.docs.exists('people/caio.md')).toBe(true)
      expect(fixture.docs.exists('people/beto.md')).toBe(true)
    },
  )

  test.skipIf(!onSqlite)(
    'two of them in one told Session are two Pessoas excluídas',
    async () => {
      const fixture = useFixture()
      const { as } = await world(fixture)
      const shared = await fixture.ok(
        recommendSession({ attendees: ['beto', 'ana', 'caio'], count: 3 }),
        {},
        { owner: 'beto', account: null },
      )
      const id = shared.session.id
      await fixture.ok(
        recordFeedback({
          session: id,
          film: shared.films[0]!.id,
          ratings: ['beto=4', 'caio=3'],
        }),
        {},
        { owner: 'beto', account: null },
      )

      await fixture.ok(deleteMyAccount({ confirm: 'ana' }), {}, as)

      const front = frontOf(fixture.docs.read(doc('sessions', `${id}.md`)))
      expect(front.attendees).toEqual([
        'beto',
        'pessoa-excluida',
        'pessoa-excluida-2',
      ])
      expect(
        front.feedback.reactions.map((r: { person: string }) => r.person),
      ).toEqual(['beto'])
    },
  )

  test.skipIf(!onSqlite)(
    'her Histórico, Listas, Seguir, Bloqueios and Denúncias go, and others’ stop naming her',
    async () => {
      const fixture = useFixture()
      /** A Conta, logged in; an admin with `admin: true` in her file. */
      const user = async (sub: string, name: string, isAdmin = false) => {
        const { account, person } = await signUp(fixture, sub, name)
        if (isAdmin) {
          const path = `people/${person}.md`
          fixture.docs.write(
            path,
            fixture.docs.read(path).replace(/^---\n/u, '---\nadmin: true\n'),
          )
        }
        return { account, owner: person } satisfies RunOptions
      }
      const ana = await user('ana', 'Ana', true)
      const beto = await user('beto', 'Beto')
      const carla = await user('carla', 'Carla')
      const dani = await user('dani', 'Dani', true)
      await fixture.ok(
        watch(ana.owner, {
          film: 'tt9000101',
          watched: null,
          text: 'Ana chorou',
        }),
        {},
        ana,
      )
      const list = await fixture.ok(
        listCreate({ title: 'Da Ana', items: [{ film: 'tt9000102' }] }),
        {},
        ana,
      )
      await fixture.ok(follow({ handle: 'beto' }), {}, ana)
      await fixture.ok(follow({ handle: 'ana' }), {}, beto)
      // 000001, hers; Carla then blocks her.
      await fixture.ok(
        flag({ target: 'profile:carla', reason: 'spam' }),
        {},
        ana,
      )
      await fixture.ok(block({ handle: 'ana' }), {}, carla)
      // 000002, Carla's on Beto, which Ana dismisses as admin; she hides Beto.
      await fixture.ok(
        flag({ target: 'profile:beto', reason: 'spam' }),
        {},
        carla,
      )
      await fixture.ok(dismissFlag({ id: '000002' }), {}, ana)
      await fixture.ok(
        hide({ target: 'profile:beto', reason: 'teste' }),
        {},
        ana,
      )
      // 000003, Beto's on her, which Dani resolves by hiding her Perfil.
      await fixture.ok(
        flag({
          target: 'profile:ana',
          reason: 'harassment',
          text: 'Ana me ofendeu',
        }),
        {},
        beto,
      )
      await fixture.ok(
        profileHide({ handle: 'ana', reason: 'ofensas' }),
        {},
        dani,
      )

      await fixture.ok(deleteMyAccount({ confirm: 'ana' }), {}, ana)

      for (const path of [
        'lists/ana',
        'follows/ana.md',
        'blocks/ana.md',
        'moderation/flags/000001.md',
        'moderation/flags/000003.md',
      ])
        expect({ path, exists: fixture.docs.exists(path) }).toEqual({
          path,
          exists: false,
        })
      expect(fixture.docs.read('follows/beto.md')).not.toMatch(/\bana\b/u)
      expect(fixture.docs.read('blocks/carla.md')).not.toMatch(/\bana\b/u)
      const kept = fixture.docs.read('moderation/flags/000002.md')
      expect(kept).toContain('resolved_by: pessoa-excluida')
      expect(kept).not.toMatch(/\bana\b/u)
      const hidden = fixture.docs.read('moderation/hidden.md')
      expect(hidden).not.toContain('profile:ana')
      expect(hidden).toContain('profile:beto')
      expect(hidden).toContain('by: pessoa-excluida')
      expect(
        (await fixture.ok(followers({ handle: 'beto', viewer: 'beto' }))).total,
      ).toBe(0)
      expect([
        ...rows(
          fixture.database,
          'SELECT * FROM watch_notes WHERE person = ?',
          'ana',
        ),
        ...rows(
          fixture.database,
          'SELECT * FROM follows WHERE follower = ? OR followed = ?',
          'ana',
          'ana',
        ),
        ...rows(
          fixture.database,
          'SELECT * FROM film_lists WHERE owner = ?',
          'ana',
        ),
        ...rows(
          fixture.database,
          'SELECT * FROM film_list_items WHERE list = ?',
          list.id,
        ),
      ]).toEqual([])
    },
  )

  test.skipIf(!onSqlite)(
    'another Pessoa’s file that names her says "Pessoa excluída"',
    async () => {
      const fixture = useFixture()
      const { as } = await world(fixture)
      const file = 'people/beto.md'
      fixture.docs.write(
        file,
        `${fixture.docs.read(file).trimEnd()}\n\n## Relatos\n\n- 2026-11-20 · descrição do Dono · genérico · "a Ana diz que ele ama terror"\n`,
      )

      await fixture.ok(deleteMyAccount({ confirm: 'ana' }), {}, as)

      const text = fixture.docs.read(file)
      expect(text).toContain('"a Pessoa excluída diz que ele ama terror"')
      expect(text).not.toContain('Ana')
    },
  )

  test.skipIf(!onSqlite)(
    'a Dono of before sign-up leaves the Pessoas of before while another Dono is there',
    async () => {
      const fixture = useFixture()
      const bruno = await fixture.ok(
        signIn({ sub: 'bruno', email: 'bruno@example.org', name: 'Bruno' }),
      )
      if (bruno.kind !== 'account') throw new Error('no account')
      const as: RunOptions = { account: bruno.account }

      expect((await fixture.ok(accountDeletion, {}, as)).people).toEqual([])
      const result = await fixture.ok(
        deleteMyAccount({ confirm: 'bruno' }),
        {},
        as,
      )

      expect(result.people).toEqual(['bruno'])
      expect(fixture.docs.exists('people/bruno.md')).toBe(false)
      for (const slug of ['iara', 'teo', 'vera'])
        expect(fixture.docs.exists(`people/${slug}.md`)).toBe(true)
    },
  )

  test.skipIf(!onSqlite)(
    'her stored Notas previstas and those of the Pessoas she keeps go, Beto’s stay',
    async () => {
      const fixture = useFixture()
      const { as } = await world(fixture)
      for (const person of ['ana', 'caio', 'beto'])
        await fixture.ok(computePredictions({ person }), {}, { account: null })
      const cache = fixture.database.replace(/\.sqlite$/, '-cache.sqlite')
      const people = () =>
        rows(
          cache,
          'SELECT person FROM predicted_sets UNION SELECT person FROM predicted_films ORDER BY person',
        ).map((r) => String(r['person']))
      expect(people()).toEqual(['ana', 'beto', 'caio'])

      await fixture.ok(deleteMyAccount({ confirm: 'ana' }), {}, as)

      expect(people()).toEqual(['beto'])
    },
  )

  test.skipIf(!onSqlite)('the wrong handle deletes nothing', async () => {
    const fixture = useFixture()
    const { as } = await world(fixture)

    const outcome = await fixture.run(
      deleteMyAccount({ confirm: 'Ana ' }),
      {},
      as,
    )

    expect(outcome.output).toMatchObject({
      error: { code: 'invalid_usage', reason: 'wrong_handle' },
    })
    expect(fixture.docs.exists('people/ana.md')).toBe(true)
  })

  test.skipIf(!onSqlite)('a run without a Conta deletes nothing', async () => {
    const fixture = useFixture()
    await world(fixture)

    expect(await codeOf(fixture.run(deleteMyAccount({ confirm: 'ana' })))).toBe(
      'invalid_usage',
    )
  })
})
