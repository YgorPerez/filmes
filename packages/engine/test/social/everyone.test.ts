// The one-off of map #1151 (#1152): every Perfil public, everyone follows
// everyone, and one Conta's keepers trimmed. Each part counts first, writes
// only with `apply`, and finds nothing to do the second time.

import { describe, expect, test } from 'vite-plus/test'
import {
  accountAccess,
  block,
  everyoneFollows,
  follow,
  followers,
  following,
  openEveryProfile,
  personCreate,
  personKeepers,
  publicProfile,
  setProfilePublic,
  signIn,
  trimKeepers,
  type RunOptions,
} from '../../src/index.ts'
import { FIXTURE_TODAY, useFixture, type Fixture } from '../fixture.ts'

/** A Conta: a new Pessoa, or the fixture's Pessoa with that e-mail. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: result.account, owner: result.login.person }
  return { account: result.account, person: result.login.person, as }
}

const handles = (page: { people: readonly { handle: string }[] }) =>
  page.people.map((p) => p.handle)

describe('every Perfil public', () => {
  test('the dry run counts the closed Perfis and opens none', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await signUp(fixture, 'beto', 'Beto')
    await fixture.ok(
      setProfilePublic({ person: 'ana', public: false }),
      {},
      ana.as,
    )
    const changes = fixture.trackChanges()

    const counted = await fixture.ok(openEveryProfile())

    expect(counted).toEqual({ applied: false, profiles: 2, closed: 1 })
    expect(changes()).toEqual([])
    expect(fixture.docs.read('people/ana.md')).toContain('public: false')
  })

  test('the apply opens them in one commit, and a second run changes nothing', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    for (const user of [ana, beto])
      await fixture.ok(
        setProfilePublic({ person: user.person, public: false }),
        {},
        user.as,
      )
    await signUp(fixture, 'carla', 'Carla')
    const quim = fixture.docs.read('people/quim.md')
    const changes = fixture.trackChanges()

    const opened = await fixture.ok(openEveryProfile({ apply: true }))
    const again = await fixture.ok(openEveryProfile({ apply: true }))

    expect(opened).toEqual({ applied: true, profiles: 3, closed: 2 })
    expect(again).toEqual({ applied: true, profiles: 3, closed: 0 })
    expect(changes()).toHaveLength(1)
    expect(changes()[0]?.message).toBe('ops: todo Perfil público (#1152)')
    expect(fixture.docs.read('people/ana.md')).not.toContain('public')
    expect(
      (await fixture.ok(publicProfile({ handle: 'beto', viewer: null })))
        .public,
    ).toBe(true)
    // A Pessoa with no Conta of her own is not touched.
    expect(fixture.docs.read('people/quim.md')).toBe(quim)
  })
})

describe('everyone follows everyone', () => {
  test('the dry run counts the pairs and writes none', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await signUp(fixture, 'beto', 'Beto')
    await signUp(fixture, 'carla', 'Carla')
    await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
    const changes = fixture.trackChanges()

    const counted = await fixture.ok(everyoneFollows())

    expect(counted).toEqual({
      applied: false,
      profiles: 3,
      pairs: 6,
      blocked: 0,
      existing: 1,
      added: 5,
      documents: 3,
    })
    expect(changes()).toEqual([])
    expect(fixture.docs.exists('follows/beto.md')).toBe(false)
  })

  test('the apply adds what is missing in one commit, keeps a `since` and skips a Bloqueio', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await signUp(fixture, 'beto', 'Beto')
    const carla = await signUp(fixture, 'carla', 'Carla')
    await signUp(fixture, 'dani', 'Dani')
    await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
    await fixture.ok(block({ handle: 'dani' }), {}, carla.as)
    const changes = fixture.trackChanges()
    const later = { FILMES_HOJE: '2026-12-01' }

    const done = await fixture.ok(everyoneFollows({ apply: true }), later)
    const again = await fixture.ok(everyoneFollows({ apply: true }), later)

    expect(done).toEqual({
      applied: true,
      profiles: 4,
      pairs: 10,
      blocked: 2,
      existing: 1,
      added: 9,
      documents: 4,
    })
    expect(again).toMatchObject({ existing: 10, added: 0, documents: 0 })
    expect(changes()).toHaveLength(1)
    expect(changes()[0]?.message).toBe('ops: todos seguem todos (#1152)')
    // The follow she had keeps its day; the new ones are of the day it ran.
    const anaFollows = await fixture.ok(
      following({ handle: 'ana', viewer: 'ana' }),
      later,
    )
    expect(
      anaFollows.people.map(({ handle, since }) => ({ handle, since })),
    ).toEqual([
      { handle: 'carla', since: '2026-12-01' },
      { handle: 'dani', since: '2026-12-01' },
      { handle: 'beto', since: FIXTURE_TODAY },
    ])
    // The derived table has them: the lists read it.
    expect(
      handles(await fixture.ok(followers({ handle: 'beto', viewer: 'beto' }))),
    ).toEqual(['carla', 'dani', 'ana'])
    // The blocked pair follows neither way.
    expect(fixture.docs.read('follows/carla.md')).not.toContain('dani')
    expect(fixture.docs.read('follows/dani.md')).not.toContain('carla')
  })

  test('with no Conta there is nothing to follow', async () => {
    const fixture = useFixture()

    expect(await fixture.ok(everyoneFollows({ apply: true }))).toMatchObject({
      profiles: 0,
      pairs: 0,
      added: 0,
    })
  })
})

describe("trimming one Conta's keepers", () => {
  /** Bruno and Vera, Donos of before sign-up, each keep every Pessoa of
   * the fixture; Iara claims her own, and Bruno alone keeps Caio, whom he
   * creates. Iara and Teo are in the fixture's Casa do Bruno; Vera, Quim,
   * Rosa and Caio are in none. */
  const brunoKeepsAll = async (fixture: Fixture) => {
    const bruno = await signUp(fixture, 'bruno', 'Bruno')
    const vera = await signUp(fixture, 'vera', 'Vera')
    const iara = await signUp(fixture, 'iara', 'Iara')
    await fixture.ok(
      personCreate({
        name: 'Caio',
        author: { name: 'Teste', email: 'teste@example.org' },
      }),
      {},
      bruno.as,
    )
    const kept = (await fixture.ok(accountAccess(bruno.account))).filter(
      (access) => access.role === 'keeper',
    )
    return { bruno, iara, vera, kept }
  }

  test('the dry run counts and drops none', async () => {
    const fixture = useFixture()
    const { bruno, kept } = await brunoKeepsAll(fixture)

    const counted = await fixture.ok(trimKeepers({ account: 'bruno' }))

    expect(kept).toHaveLength(6)
    expect(counted).toEqual({
      applied: false,
      kept: kept.length,
      inHousehold: 2,
      onlyAccess: 1,
      dropped: 3,
    })
    expect(await fixture.ok(accountAccess(bruno.account))).toHaveLength(
      kept.length + 1,
    )
  })

  test('the apply drops only who is outside his Casas and has another Conta', async () => {
    const fixture = useFixture()
    const { bruno, iara, vera } = await brunoKeepsAll(fixture)

    const done = await fixture.ok(
      trimKeepers({ account: 'bruno', apply: true }),
    )
    const again = await fixture.ok(
      trimKeepers({ account: 'bruno', apply: true }),
    )

    expect(done).toMatchObject({ applied: true, dropped: 3 })
    expect(again).toEqual({
      applied: true,
      kept: 3,
      inHousehold: 2,
      onlyAccess: 1,
      dropped: 0,
    })
    const left = (await fixture.ok(accountAccess(bruno.account))).map(
      (access) => access.person,
    )
    // Vera has her own Conta and is in no Casa of his: he lets go. So he
    // does of Quim and Rosa, whom Vera keeps too.
    expect(await fixture.ok(personKeepers('vera'), {}, vera.as)).toEqual([])
    expect(
      (await fixture.ok(accountAccess(vera.account))).map((a) => a.person),
    ).toEqual(expect.arrayContaining(['quim', 'rosa']))
    // Iara has her own Conta too, but is in his Casa: he stays her keeper.
    expect(await fixture.ok(personKeepers('iara'), {}, iara.as)).toEqual([
      { person: 'bruno', name: 'Bruno' },
      { person: 'vera', name: 'Vera' },
    ])
    // Nobody else looks after Caio: he is not left without Acesso. Teo is
    // in the Casa.
    expect(left.toSorted()).toEqual(['bruno', 'caio', 'iara', 'teo'])
  })

  test('a slug that is no Conta is refused', async () => {
    const fixture = useFixture()
    await signUp(fixture, 'bruno', 'Bruno')

    const outcome = await fixture.run(
      trimKeepers({ account: 'rosa', apply: true }),
    )

    expect(outcome.exitCode).not.toBe(0)
    expect(outcome.output).toMatchObject({
      error: { code: 'invalid_usage', reason: 'no_account' },
    })
  })
})
