// Account isolation (#516, map #458): a Conta sees only the Pessoas it has
// Acesso to (`self`, `keeper`) and the Sessions of their Donos or with her
// among the Presentes; anything else is not there for it. The edge names the
// Conta (`account`) or the logged-in Pessoa (`owner`, as the MCP does); the
// Session link names neither and sees its Session.

import { describe, expect, test } from 'vite-plus/test'
import {
  accountAccess,
  exportRatings,
  grantAccess,
  joinSession,
  listSessions,
  personCreate,
  personSessions,
  personView,
  readPeople,
  readSession,
  readVisiblePeople,
  recommendSession,
  signIn,
  type RunOptions,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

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

/** `ok`, or the error's code. */
const codeOf = async (outcome: ReturnType<Fixture['run']>) => {
  const done = await outcome
  return done.exitCode === 0 ? 'ok' : done.output.error.code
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

  test('the logged-in Pessoa stands for her Conta, as the MCP passes her', async () => {
    const fixture = useFixture()
    const { session } = await anaWithSession(fixture)
    const beto = await signUp(fixture, 'beto', 'Beto')

    const read = await fixture.run(
      readSession(session),
      {},
      {
        owner: beto.person,
      },
    )

    expect(read.exitCode).toBe(1)
    expect(
      await codeOf(fixture.run(personView('ana'), {}, { owner: 'ana' })),
    ).toBe('ok')
  })

  test('a Presente sees the Session with her, not the Dono’s other Pessoas', async () => {
    const fixture = useFixture()
    const { ana, as, session } = await anaWithSession(fixture)
    // Ana's Session link: Beto joins as a guest, then signs up as himself
    // (the claim is #518); here he is Presente by his own new Pessoa.
    const beto = await signUp(fixture, 'beto', 'Beto')
    const withBeto = await fixture.ok(
      recommendSession({ attendees: ['ana', 'beto'], count: 3 }),
      {},
      // A Dono of before sign-up, with no Conta, names anyone.
      { owner: ana.person, account: null },
    )
    const his: RunOptions = { account: beto.account }

    const listed = (await fixture.ok(listSessions, {}, his)).sessions
    expect(listed.map((s) => s.id)).toEqual([withBeto.session.id])
    expect(
      await codeOf(fixture.run(readSession(withBeto.session.id), {}, his)),
    ).toBe('ok')
    expect(await codeOf(fixture.run(readSession(session), {}, his))).toBe(
      'unknown_session',
    )
    expect(await codeOf(fixture.run(personView('caio'), {}, his))).toBe(
      'unknown_person',
    )
    expect(await codeOf(fixture.run(personView('caio'), {}, as))).toBe('ok')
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

  test('a Dono an admin grants keeps only the Pessoas of before sign-up', async () => {
    const fixture = useFixture()
    const before = (await fixture.ok(readPeople)).map((p) => p.slug)
    const { session } = await anaWithSession(fixture)
    // Vera, a Dono of before sign-up, logs in after Ana signed up.
    const vera = await signUp(fixture, 'vera', 'Vera')
    await fixture.ok(
      grantAccess({ person: 'iara', email: 'iara@example.org' }),
      {},
      { owner: 'bruno', account: null },
    )

    const iara = await signUp(fixture, 'iara', 'Iara')
    const hers: RunOptions = { account: iara.account }

    expect(iara.person).toBe('iara')
    expect(
      (await fixture.ok(readVisiblePeople, {}, hers)).map((p) => p.slug),
    ).toEqual(before)
    expect(
      (await fixture.ok(readVisiblePeople, {}, { account: vera.account })).map(
        (p) => p.slug,
      ),
    ).toEqual(before)
    for (const person of ['ana', 'caio'])
      expect(await codeOf(fixture.run(personView(person), {}, hers))).toBe(
        'unknown_person',
      )
    expect(await codeOf(fixture.run(readSession(session), {}, hers))).toBe(
      'unknown_session',
    )
  })

  test('a Conta the edge names but users.sqlite lacks sees nothing', async () => {
    const fixture = useFixture()
    await signUp(fixture, 'ana', 'Ana')

    const people = await fixture.ok(readVisiblePeople, {}, { account: 'gone' })

    expect(people).toEqual([])
  })
})
