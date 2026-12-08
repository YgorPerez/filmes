// A Casa's stats (#626, map #586): `groupStats` with a Casa takes its
// members and the Sessions started from it, and its Satisfação reads the
// Casa's own window (#492). Bruno and Quim are in two Casas: in the Casa do
// Vôlei Bruno hated the film and Quim loved it, in the Casa da Praia the
// other way round, and a night of the two with no Casa counts in neither.

import { expect, test } from 'vite-plus/test'
import {
  createHousehold,
  signIn,
  groupStats,
  recommendSession,
  recordFeedback,
  type RecommendSessionRequest,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const AS_BRUNO = { owner: 'bruno' }

const told = async (
  fixture: Fixture,
  request: RecommendSessionRequest,
  ratings: string[],
) => {
  const { session } = await fixture.ok(
    recommendSession({ count: 5, ...request }),
    undefined,
    AS_BRUNO,
  )
  await fixture.ok(
    recordFeedback({ session: session.id, film: 'Pequenos Milagres', ratings }),
    undefined,
    AS_BRUNO,
  )
  return session.id
}

const casa = async (fixture: Fixture, name: string) =>
  (
    await fixture.ok(
      createHousehold({ name, members: ['quim'] }),
      undefined,
      AS_BRUNO,
    )
  ).household

const twoCasas = async (fixture: Fixture) => {
  const volei = await casa(fixture, 'Casa do Vôlei')
  const praia = await casa(fixture, 'Casa da Praia')
  const voleiNight = await told(fixture, { attendees: [], household: volei }, [
    'bruno=1',
    'quim=5',
  ])
  const praiaNight = await told(fixture, { attendees: [], household: praia }, [
    'bruno=5',
    'quim=1',
  ])
  const noCasa = await told(fixture, { attendees: ['bruno', 'quim'] }, [
    'bruno=3',
    'quim=3',
  ])
  return { volei, praia, voleiNight, praiaNight, noCasa }
}

const statsOf = (fixture: Fixture, household: string) =>
  fixture.ok(groupStats({ household }), undefined, AS_BRUNO)

test('two Casas sharing their Pessoas each count only their own Sessions', async () => {
  const fixture = useFixture()
  const { volei, praia, voleiNight, praiaNight } = await twoCasas(fixture)

  const inVolei = await statsOf(fixture, volei)
  const inPraia = await statsOf(fixture, praia)

  expect(inVolei.people).toEqual(['bruno', 'quim'])
  expect(inVolei.sessions).toBe(1)
  expect(inVolei.chosen.map((c) => c.session)).toEqual([voleiNight])
  expect(inVolei.chosen[0]?.reactions).toEqual([
    { person: 'bruno', rating: 2, reaction: null },
    { person: 'quim', rating: 10, reaction: null },
  ])
  expect(inPraia.chosen.map((c) => c.session)).toEqual([praiaNight])
  expect(inPraia.chosen[0]?.reactions).toEqual([
    { person: 'bruno', rating: 10, reaction: null },
    { person: 'quim', rating: 2, reaction: null },
  ])
})

test('the Satisfação series reads the Casa’s window, not every Session', async () => {
  const fixture = useFixture()
  const { volei, praia } = await twoCasas(fixture)

  const points = async (household: string) =>
    (await statsOf(fixture, household)).satisfaction.map((p) =>
      p.people.map((one) => one.satisfaction),
    )

  // The Praia night alone, though the Vôlei night came before it.
  expect(await points(praia)).toEqual([[1, 0.1111]])
  expect(await points(volei)).toEqual([[0.1111, 1]])
  // The people of the two Casas, with no Casa, read every Session.
  const anywhere = await fixture.ok(
    groupStats({ people: ['bruno', 'quim'] }),
    undefined,
    AS_BRUNO,
  )
  expect(anywhere.sessions).toBe(3)
  expect(
    anywhere.satisfaction.at(1)?.people.map((p) => p.satisfaction),
  ).toEqual([0.5556, 0.5556])
})

test('a Casa she is not in does not exist, and the Casa takes no Pessoas besides', async () => {
  const fixture = useFixture()
  const { volei } = await twoCasas(fixture)

  const outsider = await fixture.run(
    groupStats({ household: volei }),
    undefined,
    { owner: 'vera' },
  )
  const both = await fixture.run(
    groupStats({ household: volei, people: ['bruno'] }),
    undefined,
    AS_BRUNO,
  )

  expect(outsider.output).toMatchObject({
    error: { code: 'unknown_household' },
  })
  expect(both.output).toMatchObject({ error: { code: 'invalid_usage' } })
})

test('a Casa with no Session of its own has empty stats, not an error', async () => {
  const fixture = useFixture()
  const household = (
    await fixture.ok(
      createHousehold({ name: 'Casa Nova', members: ['quim', 'iara', 'teo'] }),
      undefined,
      AS_BRUNO,
    )
  ).household
  await told(fixture, { attendees: ['bruno', 'quim'] }, ['bruno=3', 'quim=3'])

  const stats = await statsOf(fixture, household)

  expect(stats.sessions).toBe(0)
  expect(stats.chosen).toEqual([])
  expect(stats.satisfaction).toEqual([])
})

test('a member whose Conta sees not every other member still reads the Casa', async () => {
  const fixture = useFixture()
  const household = (
    await fixture.ok(
      createHousehold({ name: 'Casa Nova', members: ['quim', 'iara', 'teo'] }),
      undefined,
      AS_BRUNO,
    )
  ).household
  // Iara claims her Pessoa: her Conta sees only herself, not Bruno.
  const iara = await fixture.ok(
    signIn({ sub: 'g-iara', email: 'iara@example.org', name: 'Iara' }),
  )
  if (iara.kind !== 'account') throw new Error('no account')

  const stats = await fixture.ok(groupStats({ household }), undefined, {
    account: iara.account,
    owner: iara.login.person,
  })

  expect(stats.people).toEqual(['bruno', 'quim', 'iara', 'teo'])
  expect(stats.sessions).toBe(0)
})
