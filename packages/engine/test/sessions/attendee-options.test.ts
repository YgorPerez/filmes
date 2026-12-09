// Quem vai assistir (#1156, map #1151): the one read Nova Sessão offers
// the Presentes from. The Casas of the Dono with their members, the Casa
// of her last Session, and the rest to pick: whom she follows and the
// Pessoas without a Conta she keeps. Nobody she cannot see is named, and a
// Session takes a Presente from the same set.

import { expect, test } from 'vite-plus/test'
import {
  attendeeOptions,
  block,
  createHousehold,
  follow,
  personCreate,
  recommendSession,
  setProfilePublic,
} from '../../src/index.ts'
import { AUTHOR, signUp } from '../data/accounts.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const slugs = (people: readonly { person: string }[]) =>
  people.map((p) => p.person)

/** `ok`, or the error's code. */
const codeOf = async (outcome: ReturnType<Fixture['run']>) => {
  const done = await outcome
  return done.exitCode === 0 ? 'ok' : done.output.error.code
}

/** Ana keeps Caio and follows Beto; Dora has a Conta Ana does not follow. */
const circle = async (fixture: Fixture) => {
  const ana = await signUp(fixture, 'ana', 'Ana')
  await fixture.ok(personCreate({ name: 'Caio', author: AUTHOR }), {}, ana.as)
  const beto = await signUp(fixture, 'beto', 'Beto')
  const dora = await signUp(fixture, 'dora', 'Dora')
  await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
  return { ana, beto, dora }
}

test('without a Casa: herself, whom she follows and the Pessoas she keeps', async () => {
  const fixture = useFixture()
  const { ana } = await circle(fixture)

  const options = await fixture.ok(attendeeOptions, {}, ana.as)

  expect(options).toEqual({
    owner: { person: 'ana', name: 'Ana' },
    lastHousehold: null,
    households: [],
    others: [
      { person: 'beto', name: 'Beto', account: true },
      { person: 'caio', name: 'Caio', account: false },
    ],
  })
})

test('a closed Perfil and a Bloqueio leave the list', async () => {
  const fixture = useFixture()
  const { ana, beto, dora } = await circle(fixture)
  await fixture.ok(follow({ handle: 'dora' }), {}, ana.as)

  await fixture.ok(
    setProfilePublic({ person: 'beto', public: false, author: AUTHOR }),
    {},
    beto.as,
  )
  expect(slugs((await fixture.ok(attendeeOptions, {}, ana.as)).others)).toEqual(
    ['caio', 'dora'],
  )

  await fixture.ok(block({ handle: 'ana', author: AUTHOR }), {}, dora.as)
  expect(slugs((await fixture.ok(attendeeOptions, {}, ana.as)).others)).toEqual(
    ['caio'],
  )
})

test('her Casas come with their members, and the last one used', async () => {
  const fixture = useFixture()
  const { ana } = await circle(fixture)
  const sala = await fixture.ok(
    createHousehold({ name: 'Sala', members: ['caio'] }),
    {},
    ana.as,
  )
  const atico = await fixture.ok(createHousehold({ name: 'Ático' }), {}, ana.as)

  const before = await fixture.ok(attendeeOptions, {}, ana.as)
  expect(before.lastHousehold).toBeNull()
  expect(before.households).toEqual([
    {
      household: atico.household,
      name: 'Ático',
      members: [{ person: 'ana', name: 'Ana' }],
    },
    {
      household: sala.household,
      name: 'Sala',
      members: [
        { person: 'ana', name: 'Ana' },
        { person: 'caio', name: 'Caio' },
      ],
    },
  ])

  await fixture.ok(
    recommendSession({ attendees: [], household: sala.household }),
    {},
    ana.as,
  )
  expect((await fixture.ok(attendeeOptions, {}, ana.as)).lastHousehold).toBe(
    sala.household,
  )
})

test('a Session takes whom she follows, and nobody she cannot see', async () => {
  const fixture = useFixture()
  const { ana } = await circle(fixture)

  expect(
    await codeOf(
      fixture.run(recommendSession({ attendees: ['ana', 'beto'] }), {}, ana.as),
    ),
  ).toBe('ok')
  expect(
    await codeOf(
      fixture.run(recommendSession({ attendees: ['ana', 'dora'] }), {}, ana.as),
    ),
  ).toBe('unknown_person')
})

test('a member of her Casa with a Conta of her own is a Presente', async () => {
  const fixture = useFixture()
  const { ana } = await circle(fixture)
  // A Casa from before the Contas split: Dora, whom Ana neither keeps nor
  // follows, is in it.
  const casa = await fixture.ok(createHousehold({ name: 'Casa' }), {}, ana.as)
  fixture.docs.write(
    `households/${casa.household}.md`,
    fixture.docs
      .read(`households/${casa.household}.md`)
      .replace(/^members:.*(\n\s*- .*)*/m, 'members: [ana, dora]'),
  )

  const options = await fixture.ok(attendeeOptions, {}, ana.as)
  expect(slugs(options.households[0]?.members ?? [])).toEqual(['ana', 'dora'])
  expect(slugs(options.others)).not.toContain('dora')
  expect(
    await codeOf(
      fixture.run(recommendSession({ attendees: ['ana', 'dora'] }), {}, ana.as),
    ),
  ).toBe('ok')
})

test('a Dono with no Conta sees the fixture as before', async () => {
  const fixture = useFixture()

  const options = await fixture.ok(attendeeOptions, {}, { owner: 'bruno' })

  expect(options.owner).toEqual({ person: 'bruno', name: 'Bruno' })
  expect(options.households.map((h) => h.household)).toEqual(['casa-do-bruno'])
  expect(slugs(options.households[0]?.members ?? [])).toEqual([
    'bruno',
    'iara',
    'teo',
  ])
  expect(slugs(options.others)).toEqual(['iara', 'quim', 'rosa', 'teo', 'vera'])
})
