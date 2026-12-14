import { AUTHOR, signUp } from '../data/accounts.ts'
import { expect, test, describe } from 'vite-plus/test'
import {
  joinSession,
  listCreate,
  history,
  listsOf,
  personCreate,
  publicProfile,
  recommendSession,
  setProfilePublic,
  signIn,
  block,
  follow,
  followSuggestions,
  profileHide,
  searchProfiles,
  followers,
  following,
  rebuild,
  reloadData,
  unfollow,
  canSee,
  isPublic,
  type SocialItem,
  accountAccess,
  everyoneFollows,
  openEveryProfile,
  personKeepers,
  trimKeepers,
} from '../../src/index.ts'
import { watch } from './watch.ts'
import { FIXTURE_TODAY, useFixture, type Fixture } from '../fixture.ts'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const codeOf = async (outcome: ReturnType<Fixture['run']>) => {
  const done = await outcome
  return done.exitCode === 0 ? 'ok' : done.output.error.code
}

const handles = (page: { people: readonly { handle: string }[] }) =>
  page.people.map((p) => p.handle)

// Profile

// The public Perfil (#591, map #459, ADR 0012): a Pessoa with her own Conta
// (`self`) has one, public by default; a guest, a kid, a Pessoa without a
// Conta and one who turned it off answer `not_found`, as an unknown handle.
// The e-mail never comes out.

/** A new Conta and her own Pessoa. */

/** `ok`, or the error's code. */

// the public Perfil:
test('a claimed Pessoa’s Perfil is seen by anyone, without her e-mail', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')

  const outcome = await fixture.run(
    publicProfile({ handle: ana.person, viewer: null }),
  )

  expect(outcome).toEqual({
    exitCode: 0,
    output: {
      handle: 'ana',
      name: 'Ana',
      memberSince: FIXTURE_TODAY,
      public: true,
      counts: {
        lists: 0,
        watched: 0,
        history: 0,
        followers: 0,
        following: 0,
      },
      favorites: [],
    },
  })
  expect(JSON.stringify(outcome)).not.toContain('@')
})

test('another Conta sees it too, though it keeps none of her', async () => {
  const fixture = useFixture()
  await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')

  const profile = await fixture.ok(
    publicProfile({ handle: 'ana', viewer: beto.person }),
    {},
    beto.as,
  )

  expect(profile.name).toBe('Ana')
})

test('a guest, a kid, a Pessoa without a Conta and an unknown handle are not found', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  // A kid is a Pessoa her parent's Conta creates and keeps.
  await fixture.ok(personCreate({ name: 'Lia', author: AUTHOR }), {}, ana.as)
  const opened = await fixture.ok(
    recommendSession({ attendees: ['ana', 'lia'], count: 3 }),
    {},
    ana.as,
  )
  const guest = await fixture.ok(
    joinSession({ session: opened.session.id, name: 'Marina' }),
  )

  // Bruno is a Pessoa of the fixture with no Conta.
  for (const handle of ['lia', guest.person, 'bruno', 'ninguem', '../ana'])
    expect(
      await codeOf(
        fixture.run(publicProfile({ handle, viewer: 'ana' }), {}, ana.as),
      ),
    ).toBe('not_found')
})

test('turned off, it is not found by others and still seen by her', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')

  const changed = await fixture.ok(
    setProfilePublic({ person: 'ana', public: false, author: AUTHOR }),
    {},
    ana.as,
  )

  expect(changed).toEqual({ person: 'ana', public: false, new: true })
  expect(fixture.docs.read('people/ana.md')).toContain(
    '\nprofile: {public: false}\n',
  )
  // A fresh engine reads it back from the store.
  expect(
    await codeOf(fixture.run(publicProfile({ handle: 'ana', viewer: null }))),
  ).toBe('not_found')
  expect(
    (
      await fixture.ok(
        publicProfile({ handle: 'ana', viewer: 'ana' }),
        {},
        ana.as,
      )
    ).public,
  ).toBe(false)
})

test('turned on again, the file loses the switch and the Perfil is back', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await fixture.ok(
    setProfilePublic({ person: 'ana', public: false }),
    {},
    ana.as,
  )

  const again = await fixture.ok(
    setProfilePublic({ person: 'ana', public: true }),
    {},
    ana.as,
  )
  const same = await fixture.ok(
    setProfilePublic({ person: 'ana', public: true }),
    {},
    ana.as,
  )

  expect(again.new).toBe(true)
  expect(same.new).toBe(false)
  expect(fixture.docs.read('people/ana.md')).not.toContain('profile:')
  expect(
    await codeOf(fixture.run(publicProfile({ handle: 'ana', viewer: null }))),
  ).toBe('ok')
})

test('only her own Conta turns it on or off, not a keeper', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await fixture.ok(personCreate({ name: 'Lia', author: AUTHOR }), {}, ana.as)

  const outcome = await fixture.run(
    setProfilePublic({ person: 'lia', public: false }),
    {},
    ana.as,
  )

  expect(outcome).toMatchObject({
    exitCode: 2,
    output: { error: { code: 'invalid_usage', reason: 'not_self' } },
  })
})

test('a Conta whose Pessoa is gone has no Perfil', async () => {
  const fixture = useFixture()
  await signUp(fixture, 'ana', 'Ana')
  fixture.docs.remove('people/ana.md')

  expect(
    await codeOf(fixture.run(publicProfile({ handle: 'ana', viewer: 'ana' }))),
  ).toBe('not_found')
})

// "Como os outros me veem" (#1683, map #1676): her own Perfil read as one
// of her followers, a flag on the Visibilidade and never another Pessoa.
test('as a follower, she sees only what her followers see', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await fixture.ok(
    watch(ana.person, { film: 'tt9000101', watched: null }),
    {},
    ana.as,
  )
  await fixture.ok(
    watch(ana.person, { film: 'tt9000102', watched: null, private: true }),
    {},
    ana.as,
  )
  await fixture.ok(
    listCreate({ title: 'Minha', visibility: 'private' }),
    {},
    ana.as,
  )
  const asFollower = { handle: 'ana', viewer: 'ana', as: 'follower' } as const

  const own = await fixture.ok(
    publicProfile({ handle: 'ana', viewer: 'ana' }),
    {},
    ana.as,
  )
  const followed = await fixture.ok(publicProfile(asFollower), {}, ana.as)
  const watches = await fixture.ok(
    history({ person: 'ana', viewer: 'ana', as: 'follower' }),
    {},
    ana.as,
  )
  const lists = await fixture.ok(listsOf(asFollower), {}, ana.as)

  expect(own.counts).toMatchObject({ history: 2, lists: 1 })
  expect(followed.counts).toMatchObject({ history: 1, lists: 0 })
  expect(watches.items.map((w) => w.film)).toEqual(['tt9000101'])
  expect(lists.lists).toEqual([])
})

test('as a follower, her closed Perfil is not found', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await fixture.ok(
    setProfilePublic({ person: 'ana', public: false, author: AUTHOR }),
    {},
    ana.as,
  )

  expect(
    await codeOf(
      fixture.run(
        publicProfile({ handle: 'ana', viewer: 'ana', as: 'follower' }),
        {},
        ana.as,
      ),
    ),
  ).toBe('not_found')
})

// People search

// Finding Perfis to follow (#929, map #919): the search by name or handle
// and the suggestions from shared Sessões and Casas pass the Visibilidade,
// so a closed Perfil, a Bloqueio, an Oculto Perfil and a Pessoa without a
// Conta never come out, and no e-mail does.

/** A new Conta and her own Pessoa. */

const peopleSearchHandles = (list: readonly { handle: string }[]) =>
  list.map((p) => p.handle)

test('the search finds public Perfis by name or handle, accents aside, without her own', async () => {
  const fixture = useFixture()
  // The handle comes from the name: 'araujo', 'arantes'.
  const ana = await signUp(fixture, 'ana', 'Ana')
  await signUp(fixture, 'beto', 'Araújo')
  await signUp(fixture, 'carla', 'Arantes')
  await fixture.ok(follow({ handle: 'arantes' }), {}, ana.as)

  const found = await fixture.ok(
    searchProfiles({ viewer: 'ana', query: 'ARAUJO' }),
    {},
    ana.as,
  )
  const byStart = await fixture.ok(
    searchProfiles({ viewer: 'ana', query: 'ar' }),
    {},
    ana.as,
  )
  const own = await fixture.ok(
    searchProfiles({ viewer: 'ana', query: 'ana' }),
    {},
    ana.as,
  )
  const short = await fixture.ok(
    searchProfiles({ viewer: 'ana', query: 'a' }),
    {},
    ana.as,
  )

  expect(found).toEqual([
    { handle: 'araujo', name: 'Araújo', following: false },
  ])
  // "Ar" starts both; by name.
  expect(byStart).toEqual([
    { handle: 'arantes', name: 'Arantes', following: true },
    { handle: 'araujo', name: 'Araújo', following: false },
  ])
  expect(peopleSearchHandles(own)).not.toContain('ana')
  expect(short).toEqual([])
  expect(JSON.stringify([found, byStart])).not.toContain('@')
})

test('a closed Perfil, a Bloqueio, an Oculto Perfil and a Pessoa without a Conta never come out', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  // Handles from the names: 'bia-beto', 'bia-carla', 'bia-dani', 'bia-eva'.
  const beto = await signUp(fixture, 'beto', 'Bia Beto')
  const carla = await signUp(fixture, 'carla', 'Bia Carla')
  const dani = await signUp(fixture, 'dani', 'Bia Dani')
  await signUp(fixture, 'eva', 'Bia Eva')
  // A kid her Conta keeps, with no Conta of her own.
  await fixture.ok(personCreate({ name: 'Bia Lia' }), {}, ana.as)
  await fixture.ok(
    setProfilePublic({ person: beto.person, public: false }),
    {},
    beto.as,
  )
  // Carla blocks Ana: neither finds the other.
  await fixture.ok(block({ handle: 'ana' }), {}, carla.as)
  // The admin hides Eva's Perfil.
  const path = `people/${dani.person}.md`
  fixture.docs.write(
    path,
    fixture.docs.read(path).replace(/^---\n/, '---\nadmin: true\n'),
  )
  await fixture.ok(
    profileHide({ handle: 'bia-eva', reason: 'Spam' }),
    {},
    dani.as,
  )

  const seen = await fixture.ok(
    searchProfiles({ viewer: 'ana', query: 'bia' }),
    {},
    ana.as,
  )
  const byCarla = await fixture.ok(
    searchProfiles({ viewer: carla.person, query: 'ana' }),
    {},
    carla.as,
  )
  const byNobody = await fixture.ok(
    searchProfiles({ viewer: null, query: 'bia' }),
  )
  const byAdmin = await fixture.ok(
    searchProfiles({ viewer: dani.person, query: 'bia' }),
    {},
    dani.as,
  )

  expect(peopleSearchHandles(seen)).toEqual(['bia-dani'])
  expect(byCarla).toEqual([])
  // The Bloqueio is between the two only.
  expect(peopleSearchHandles(byNobody)).toEqual(['bia-carla', 'bia-dani'])
  // The admin passes the Oculto, not the closed Perfil nor the Bloqueio.
  expect(peopleSearchHandles(byAdmin)).toEqual(['bia-carla', 'bia-eva'])
})

test('the suggestions are the public Perfis she shared a Sessão or a Casa with, not followed yet', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await signUp(fixture, 'beto', 'Beto')
  const carla = await signUp(fixture, 'carla', 'Carla')
  await signUp(fixture, 'dani', 'Dani')
  await signUp(fixture, 'eva', 'Eva')
  await signUp(fixture, 'fabi', 'Fabi')
  // Two Sessões with Beto, one with Carla and Dani; Eva in none.
  for (const attendees of [
    ['ana', 'beto'],
    ['ana', 'beto', 'carla', 'dani'],
  ])
    await fixture.ok(recommendSession({ attendees, count: 3 }))
  // Fabi shares only a Casa with her.
  // Her Conta does not see Fabi's Pessoa, so the Casa is written as is.
  fixture.docs.write(
    'households/casa.md',
    `---
name: Casa
members: [ana, fabi]
created_by: ana
created_on: '2026-11-20'
---
`,
  )
  await fixture.ok(follow({ handle: 'dani' }), {}, ana.as)
  await fixture.ok(
    setProfilePublic({ person: 'carla', public: false }),
    {},
    carla.as,
  )

  const suggested = await fixture.ok(
    followSuggestions({ viewer: 'ana' }),
    {},
    ana.as,
  )

  expect(suggested).toEqual([
    { handle: 'beto', name: 'Beto', sessions: 2, household: false },
    { handle: 'fabi', name: 'Fabi', sessions: 0, household: true },
  ])
})

// Follows

// Seguir (#597, map #459): a Pessoa with her own Conta follows a public
// Perfil, one way and with no approval, and stops. Who follows whom is read
// through the visibility rule: a closed Perfil drops out of every list and
// count, except for her.

/** A new Conta and her own Pessoa. */

/** `ok`, or the error's code. */

/** The handles of a page of followers or following. */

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

// follow and unfollow:
test('a follow round-trips: it is listed both ways, counted, and undone', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await signUp(fixture, 'beto', 'Beto')

  const followed = await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
  const again = await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)

  expect(followed).toEqual({ handle: 'beto', following: true, new: true })
  expect(again.new).toBe(false)
  expect(fixture.docs.read('follows/ana.md')).toContain('beto')
  expect(await fixture.ok(followers({ handle: 'beto', viewer: null }))).toEqual(
    {
      handle: 'beto',
      page: 1,
      total: 1,
      more: false,
      people: [{ handle: 'ana', name: 'Ana', since: FIXTURE_TODAY }],
    },
  )
  expect(
    handles(await fixture.ok(following({ handle: 'ana', viewer: 'beto' }))),
  ).toEqual(['beto'])
  expect(
    (await fixture.ok(publicProfile({ handle: 'beto', viewer: null }))).counts,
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
  expect((await fixture.ok(unfollow({ handle: 'beto' }), {}, ana.as)).new).toBe(
    true,
  )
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

// Visibility

// The social visibility rule (#591, ADR 0012): `canSee(viewer, item)`, the
// one predicate every social read asks. Its author sees an item always;
// anyone else only when the author is public, the item is public and it is
// not Oculto.

const visibilitySignUp = async (
  fixture: Fixture,
  sub: string,
  name: string,
) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  return { account: result.account, owner: result.login.person }
}

const item = (over: Partial<SocialItem> = {}): SocialItem => ({
  owner: 'ana',
  visibility: 'public',
  hidden: false,
  ...over,
})

describe('canSee', () => {
  test('a public item of a public Pessoa is seen by anyone', async () => {
    const fixture = useFixture()
    await visibilitySignUp(fixture, 'ana', 'Ana')

    expect(await fixture.ok(canSee(null, item()))).toBe(true)
    expect(await fixture.ok(canSee('beto', item()))).toBe(true)
  })

  test('a private or Oculto item is seen by its author alone', async () => {
    const fixture = useFixture()
    await visibilitySignUp(fixture, 'ana', 'Ana')
    const own = [item({ visibility: 'private' }), item({ hidden: true })]

    for (const it of own) {
      expect(await fixture.ok(canSee('beto', it))).toBe(false)
      expect(await fixture.ok(canSee(null, it))).toBe(false)
      expect(await fixture.ok(canSee('ana', it))).toBe(true)
    }
  })

  test('nothing of a closed Perfil is seen by others, even what is public', async () => {
    const fixture = useFixture()
    const ana = await visibilitySignUp(fixture, 'ana', 'Ana')
    await fixture.ok(
      setProfilePublic({ person: 'ana', public: false }),
      {},
      ana,
    )

    expect(await fixture.ok(isPublic('ana'))).toBe(false)
    expect(await fixture.ok(canSee('beto', item()))).toBe(false)
    expect(await fixture.ok(canSee('ana', item()))).toBe(true)
  })

  test('a Pessoa without her own Conta is never public', async () => {
    const fixture = useFixture()
    const ana = await visibilitySignUp(fixture, 'ana', 'Ana')
    await fixture.ok(
      personCreate({
        name: 'Lia',
        author: { name: 'Ana', email: 'a@x.org' },
      }),
      {},
      ana,
    )

    expect(await fixture.ok(isPublic('ana'))).toBe(true)
    for (const person of ['lia', 'bruno', 'ninguem'])
      expect(await fixture.ok(isPublic(person))).toBe(false)
    expect(await fixture.ok(canSee(null, item({ owner: 'lia' })))).toBe(false)
  })

  test('before any Conta exists, no one is public', async () => {
    const fixture = useFixture()

    expect(await fixture.ok(isPublic('bruno'))).toBe(false)
  })
})

// Everyone

// The one-off of map #1151 (#1152): every Perfil public, everyone follows
// everyone, and one Conta's keepers trimmed. Each part counts first, writes
// only with `apply`, and finds nothing to do the second time.

/** A Conta: a new Pessoa, or the fixture's Pessoa with that e-mail. */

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
