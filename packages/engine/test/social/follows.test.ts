// Seguir (#597, map #459): a Pessoa with her own Conta follows a public
// Perfil, one way and with no approval, and stops. Who follows whom is read
// through the visibility rule: a closed Perfil drops out of every list and
// count, except for her.

import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, test } from 'vite-plus/test'
import {
  follow,
  followers,
  following,
  personCreate,
  publicProfile,
  rebuild,
  reloadData,
  setProfilePublic,
  signIn,
  unfollow,
  type RunOptions,
} from '../../src/index.ts'
import { FIXTURE_TODAY, useFixture, type Fixture } from '../fixture.ts'

const AUTHOR = { name: 'Teste', email: 'teste@example.org' }

/** A new Conta and her own Pessoa. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: result.account, owner: result.login.person }
  return { person: result.login.person, as }
}

/** `ok`, or the error's code. */
const codeOf = async (outcome: ReturnType<Fixture['run']>) => {
  const done = await outcome
  return done.exitCode === 0 ? 'ok' : done.output.error.code
}

/** The handles of a page of followers or following. */
const handles = (page: { people: readonly { handle: string }[] }) =>
  page.people.map((p) => p.handle)

/** users.sqlite as the fixture's engine finds it: beside the database on
 * the git store. */
const users = (fixture: Fixture) =>
  fixture.vars['FILMES_USERS_DB'] ?? join(fixture.root, 'filmes-users.sqlite')

/** The rows of the derived `follows` table. */
const followRows = (database: string) => {
  const db = new DatabaseSync(database, { readOnly: true })
  try {
    return db
      .prepare(
        'SELECT follower, followed, since FROM follows ORDER BY follower, followed',
      )
      .all()
      .map((row) => ({ ...row }))
  } finally {
    db.close()
  }
}

describe('follow and unfollow', () => {
  test('a follow round-trips: it is listed both ways, counted, and undone', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await signUp(fixture, 'beto', 'Beto')

    const followed = await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
    const again = await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)

    expect(followed).toEqual({ handle: 'beto', following: true, new: true })
    expect(again.new).toBe(false)
    expect(fixture.docs.read('follows/ana.md')).toContain('beto')
    expect(
      await fixture.ok(followers({ handle: 'beto', viewer: null })),
    ).toEqual({
      handle: 'beto',
      page: 1,
      total: 1,
      more: false,
      people: [{ handle: 'ana', name: 'Ana', since: FIXTURE_TODAY }],
    })
    expect(
      handles(await fixture.ok(following({ handle: 'ana', viewer: 'beto' }))),
    ).toEqual(['beto'])
    expect(
      (await fixture.ok(publicProfile({ handle: 'beto', viewer: null })))
        .counts,
    ).toMatchObject({ followers: 1, following: 0 })
    expect(
      (await fixture.ok(publicProfile({ handle: 'ana', viewer: null }))).counts,
    ).toMatchObject({ followers: 0, following: 1 })

    const undone = await fixture.ok(unfollow({ handle: 'beto' }), {}, ana.as)
    const twice = await fixture.ok(unfollow({ handle: 'beto' }), {}, ana.as)

    expect(undone).toEqual({ handle: 'beto', following: false, new: true })
    expect(twice.new).toBe(false)
    expect(
      (await fixture.ok(followers({ handle: 'beto', viewer: null }))).total,
    ).toBe(0)
    expect(
      (await fixture.ok(publicProfile({ handle: 'ana', viewer: null }))).counts,
    ).toMatchObject({ followers: 0, following: 0 })
    expect(followRows(fixture.database)).toEqual([])
  })

  test('the derived table follows each write', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await signUp(fixture, 'beto', 'Beto')
    await signUp(fixture, 'carla', 'Carla')

    await fixture.ok(follow({ handle: 'carla' }), {}, ana.as)
    await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)

    expect(followRows(fixture.database)).toEqual([
      { follower: 'ana', followed: 'beto', since: FIXTURE_TODAY },
      { follower: 'ana', followed: 'carla', since: FIXTURE_TODAY },
    ])
    // Newest first; on the same day, by handle.
    expect(
      handles(await fixture.ok(following({ handle: 'ana', viewer: 'ana' }))),
    ).toEqual(['beto', 'carla'])
  })

  test('a closed, unclaimed, kid’s or unknown Perfil cannot be followed', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    await fixture.ok(
      setProfilePublic({ person: 'beto', public: false }),
      {},
      beto.as,
    )
    await fixture.ok(personCreate({ name: 'Lia', author: AUTHOR }), {}, ana.as)

    // Bruno is a Pessoa of the fixture with no Conta; Lia is Ana's kid.
    for (const handle of ['beto', 'bruno', 'lia', 'ninguem', '../beto'])
      expect(await codeOf(fixture.run(follow({ handle }), {}, ana.as))).toBe(
        'not_found',
      )
    expect(fixture.docs.exists('follows/ana.md')).toBe(false)
  })

  test('following yourself, or with no Conta, is invalid usage', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')

    expect(
      await fixture.run(follow({ handle: 'ana' }), {}, ana.as),
    ).toMatchObject({
      exitCode: 2,
      output: { error: { code: 'invalid_usage', reason: 'self_follow' } },
    })
    for (const op of [follow({ handle: 'ana' }), unfollow({ handle: 'ana' })])
      expect(await fixture.run(op)).toMatchObject({
        exitCode: 2,
        output: { error: { code: 'invalid_usage', reason: 'no_account' } },
      })
  })

  test('a Perfil closed after the follow drops out of the lists and counts, except for her', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    await signUp(fixture, 'carla', 'Carla')
    await fixture.ok(follow({ handle: 'carla' }), {}, ana.as)
    await fixture.ok(follow({ handle: 'carla' }), {}, beto.as)
    await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)

    await fixture.ok(
      setProfilePublic({ person: 'beto', public: false }),
      {},
      beto.as,
    )

    expect(
      handles(await fixture.ok(followers({ handle: 'carla', viewer: null }))),
    ).toEqual(['ana'])
    expect(
      handles(await fixture.ok(followers({ handle: 'carla', viewer: 'beto' }))),
    ).toEqual(['ana', 'beto'])
    expect(
      handles(await fixture.ok(following({ handle: 'ana', viewer: null }))),
    ).toEqual(['carla'])
    expect(
      (await fixture.ok(publicProfile({ handle: 'carla', viewer: 'carla' })))
        .counts.followers,
    ).toBe(1)
    // Her own lists, though her Perfil is closed to the others.
    expect(
      handles(await fixture.ok(following({ handle: 'beto', viewer: 'beto' }))),
    ).toEqual(['carla'])
    expect(
      await codeOf(fixture.run(followers({ handle: 'beto', viewer: 'ana' }))),
    ).toBe('not_found')
    expect(
      await codeOf(fixture.run(following({ handle: 'bruno', viewer: null }))),
    ).toBe('not_found')
    // He sees himself in her list; the others do not.
    expect(
      handles(await fixture.ok(following({ handle: 'ana', viewer: 'beto' }))),
    ).toEqual(['beto', 'carla'])
    // She stops following him though he is closed now.
    expect(
      (await fixture.ok(unfollow({ handle: 'beto' }), {}, ana.as)).new,
    ).toBe(true)
    expect(
      (await fixture.ok(unfollow({ handle: 'ninguem' }), {}, ana.as)).new,
    ).toBe(false)
  })

  test('a list comes in pages; a page that is not a positive integer is invalid', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await signUp(fixture, 'beto', 'Beto')
    await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)

    const second = await fixture.ok(
      followers({ handle: 'beto', viewer: null, page: 2 }),
    )

    expect(second).toMatchObject({ page: 2, total: 1, more: false, people: [] })
    for (const page of [0, 1.5])
      expect(
        await codeOf(
          fixture.run(following({ handle: 'ana', viewer: null, page })),
        ),
      ).toBe('invalid_usage')
  })

  test('a follow written with no database is loaded by the reload and a rebuild', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await signUp(fixture, 'beto', 'Beto')
    // With no database, only her document is written.
    await fixture.ok(
      follow({ handle: 'beto' }),
      {
        FILMES_BANCO: join(fixture.root, 'none.sqlite'),
        FILMES_USERS_DB: users(fixture),
      },
      ana.as,
    )
    expect(followRows(fixture.database)).toEqual([])

    await fixture.ok(reloadData)
    const fresh = join(fixture.root, 'fresh.sqlite')
    await fixture.ok(rebuild, { FILMES_BANCO: fresh })

    const row = { follower: 'ana', followed: 'beto', since: FIXTURE_TODAY }
    expect(followRows(fixture.database)).toEqual([row])
    expect(followRows(fresh)).toEqual([row])
  })

  test('a follows file with no list follows nobody; a bad one is invalid data', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await signUp(fixture, 'beto', 'Beto')
    fixture.docs.write('follows/ana.md', '---\nnote: nada\n---\n')

    const followed = await fixture.ok(
      follow({ handle: 'beto', author: AUTHOR }),
      {},
      ana.as,
    )

    expect(followed.new).toBe(true)
    for (const text of [
      'following: beto',
      '- beto',
      'following: [beto]',
      'following: [{person: beto}]',
      "following: [{person: beto, since: 'ontem'}]",
    ]) {
      fixture.docs.write('follows/ana.md', `---\n${text}\n---\n`)
      expect(await codeOf(fixture.run(reloadData))).toBe('invalid_data')
    }
  })
})
