// Seguir da Casa (#1153, map #1151): joining a Casa makes the new member
// and every other member with her own Conta follow each other both ways, in
// the Casa's commit. Leaving does not unfollow, a Bloqueio wins, and a
// Pessoa without a Conta follows nobody and is followed by nobody.

import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vite-plus/test'
import {
  addHouseholdMember,
  block,
  createHousehold,
  follow,
  removeHouseholdMember,
  signIn,
  type RunOptions,
} from '../../src/index.ts'
import { FIXTURE_TODAY, useFixture, type Fixture } from '../fixture.ts'

const EARLIER = '2026-11-10'

/** Bruno, a Dono of the fixture with no Conta: he follows nobody and is
 * followed by nobody. */
const AS_BRUNO = { owner: 'bruno' }

/** A new Conta and her own Pessoa. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: result.account, owner: result.login.person }
  return as
}

/** The rows of the derived `follows` table, as `follower>followed since`. */
const followRows = (fixture: Fixture) => {
  const db = new DatabaseSync(fixture.database, { readOnly: true })
  try {
    return db
      .prepare(
        'SELECT follower, followed, since FROM follows ORDER BY follower, followed',
      )
      .all()
      .map(
        (row) =>
          `${String(row['follower'])}>${String(row['followed'])} ${String(row['since'])}`,
      )
  } finally {
    db.close()
  }
}

test('a member put in a Casa and each member with a Conta follow each other', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await signUp(fixture, 'beto', 'Beto')
  await signUp(fixture, 'carla', 'Carla')
  // Ana followed Carla before: that follow keeps its day.
  await fixture.ok(follow({ handle: 'carla' }), { FILMES_HOJE: EARLIER }, ana)
  // Teo is a Pessoa of the fixture with no Conta, as Bruno.
  await fixture.ok(
    createHousehold({ name: 'Casa da Ana', members: ['ana', 'beto', 'teo'] }),
    {},
    AS_BRUNO,
  )

  expect(followRows(fixture)).toEqual([
    `ana>beto ${FIXTURE_TODAY}`,
    `ana>carla ${EARLIER}`,
    `beto>ana ${FIXTURE_TODAY}`,
  ])

  const changes = fixture.trackChanges()
  await fixture.ok(
    addHouseholdMember({ household: 'casa-da-ana', person: 'carla' }),
    {},
    AS_BRUNO,
  )

  // One commit: the Casa and the follows together.
  expect(changes()).toHaveLength(1)
  expect(followRows(fixture)).toEqual([
    `ana>beto ${FIXTURE_TODAY}`,
    `ana>carla ${EARLIER}`,
    `beto>ana ${FIXTURE_TODAY}`,
    `beto>carla ${FIXTURE_TODAY}`,
    `carla>ana ${FIXTURE_TODAY}`,
    `carla>beto ${FIXTURE_TODAY}`,
  ])
  for (const slug of ['teo', 'bruno'])
    expect(fixture.docs.exists(`follows/${slug}.md`)).toBe(false)
})

test('adding a member twice changes nothing, and leaving keeps the follows', async () => {
  const fixture = useFixture()
  await signUp(fixture, 'ana', 'Ana')
  await signUp(fixture, 'beto', 'Beto')
  await fixture.ok(
    createHousehold({ name: 'Casa da Ana', members: ['ana'] }),
    {},
    AS_BRUNO,
  )
  await fixture.ok(
    addHouseholdMember({ household: 'casa-da-ana', person: 'beto' }),
    {},
    AS_BRUNO,
  )
  const both = [`ana>beto ${FIXTURE_TODAY}`, `beto>ana ${FIXTURE_TODAY}`]
  expect(followRows(fixture)).toEqual(both)
  const anaFile = fixture.docs.read('follows/ana.md')

  await fixture.ok(
    addHouseholdMember({ household: 'casa-da-ana', person: 'beto' }),
    { FILMES_HOJE: '2026-11-25' },
    AS_BRUNO,
  )
  expect(fixture.docs.read('follows/ana.md')).toBe(anaFile)
  expect(followRows(fixture)).toEqual(both)

  await fixture.ok(
    removeHouseholdMember({ household: 'casa-da-ana', person: 'beto' }),
    {},
    AS_BRUNO,
  )
  expect(followRows(fixture)).toEqual(both)
})

test('a Bloqueio either way wins: that pair does not follow', async () => {
  const fixture = useFixture()
  await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  await signUp(fixture, 'carla', 'Carla')
  await fixture.ok(block({ handle: 'carla' }), {}, beto)

  await fixture.ok(
    createHousehold({
      name: 'Casa da Ana',
      members: ['ana', 'beto', 'carla'],
    }),
    {},
    AS_BRUNO,
  )

  expect(followRows(fixture)).toEqual([
    `ana>beto ${FIXTURE_TODAY}`,
    `ana>carla ${FIXTURE_TODAY}`,
    `beto>ana ${FIXTURE_TODAY}`,
    `carla>ana ${FIXTURE_TODAY}`,
  ])
})
