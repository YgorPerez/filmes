// The Retrospectiva of a Casa or a group (#625, map #586): their year
// together, over a Casa's own Sessions (`household:`) or the Sessions
// every Pessoa asked was in. Bruno and Quim have the Casa do Vôlei, where
// Bruno hated the first night and both liked the second, the Casa da
// Praia, and one night without a Casa.

import { expect, test } from 'vite-plus/test'
import {
  createHousehold,
  groupYearInReview,
  groupYearsInReview,
  householdHistory,
  recommendSession,
  recordFeedback,
  type FeedbackRequest,
  type RecommendSessionRequest,
  type Vars,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const AS_BRUNO = { owner: 'bruno' }
const DECEMBER: Vars = { FILMES_HOJE: '2026-12-02' }

const told = async (
  fixture: Fixture,
  request: RecommendSessionRequest,
  reaction: Omit<FeedbackRequest, 'session' | 'film'>,
) => {
  const { session } = await fixture.ok(
    recommendSession({ count: 5, ...request }),
    undefined,
    AS_BRUNO,
  )
  await fixture.ok(
    recordFeedback({
      session: session.id,
      film: 'Pequenos Milagres',
      ...reaction,
    }),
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

const year = async (fixture: Fixture) => {
  const volei = await casa(fixture, 'Casa do Vôlei')
  const praia = await casa(fixture, 'Casa da Praia')
  const divided = await told(
    fixture,
    { attendees: [], household: volei },
    { ratings: ['bruno=1', 'quim=5'] },
  )
  await told(
    fixture,
    { attendees: [], household: praia },
    { ratings: ['bruno=5', 'quim=5'] },
  )
  const liked = await told(
    fixture,
    { attendees: [], household: volei },
    { ratings: ['bruno=4', 'quim=4'] },
  )
  const alone = await told(
    fixture,
    { attendees: ['bruno', 'quim'] },
    { ratings: ['bruno=3', 'quim=3'] },
  )
  return { volei, divided, liked, alone }
}

const review = (
  fixture: Fixture,
  request: Parameters<typeof groupYearInReview>[0],
) => fixture.ok(groupYearInReview(request), DECEMBER, AS_BRUNO)

test('a Casa’s year: its own Sessions, the most liked and the most divided film', async () => {
  const fixture = useFixture()
  const { volei, divided, liked } = await year(fixture)

  const story = await review(fixture, { household: volei, year: 2026 })

  expect(story).toMatchObject({
    household: { slug: volei, name: 'Casa do Vôlei' },
    people: ['bruno', 'quim'],
    year: 2026,
    sessions: 2,
    withFeedback: 2,
  })
  expect(story.chosen.map((c) => c.session)).toEqual([liked, divided])
  // 8 and 8 of 10; 2 and 10 of 10.
  expect(story.mostLiked).toMatchObject({
    session: liked,
    liking: 0.8,
    spread: 0,
  })
  expect(story.mostDivided).toMatchObject({
    session: divided,
    liking: 0.6,
    spread: 0.8,
  })
  expect(story.bets.map((b) => b.person)).toEqual(['bruno', 'quim'])
})

test('a Casa’s Satisfação at the end of the year reads the Casa’s window', async () => {
  const fixture = useFixture()
  const { volei, liked } = await year(fixture)

  const story = await review(fixture, { household: volei, year: 2026 })
  const history = await fixture.ok(
    householdHistory({ household: volei }),
    undefined,
    AS_BRUNO,
  )

  expect(story.satisfaction?.session).toBe(liked)
  expect(story.satisfaction?.people).toEqual(
    history.satisfaction.map(({ person, satisfaction }) => ({
      person,
      satisfaction,
    })),
  )
})

test('a group’s year: every Session they were all in, Casa or not', async () => {
  const fixture = useFixture()
  const { alone } = await year(fixture)

  const story = await review(fixture, { people: ['quim', 'bruno'], year: 2026 })

  expect(story.household).toBeNull()
  expect(story.people).toEqual(['quim', 'bruno'])
  expect(story.sessions).toBe(4)
  expect(story.satisfaction?.session).toBe(alone)
  // The Praia night: 10 and 10 of 10, the latest of a tie.
  expect(story.mostLiked).toMatchObject({ liking: 1 })
})

test('only who is in it: a group without the Dono, a Casa she is not in', async () => {
  const fixture = useFixture()
  await year(fixture)
  const vera = { owner: 'vera' }

  const group = await fixture.run(
    groupYearInReview({ people: ['quim', 'iara'], year: 2026 }),
    DECEMBER,
    AS_BRUNO,
  )
  const house = await fixture.run(
    groupYearInReview({ household: 'casa-do-volei', year: 2026 }),
    DECEMBER,
    vera,
  )
  const both = await fixture.run(
    groupYearInReview({
      household: 'casa-do-volei',
      people: ['bruno'],
      year: 2026,
    }),
    DECEMBER,
    AS_BRUNO,
  )

  expect(group.output).toMatchObject({ error: { code: 'invalid_usage' } })
  expect(house.output).toMatchObject({
    error: { code: 'unknown_household' },
  })
  expect(both.output).toMatchObject({ error: { code: 'invalid_usage' } })
})

test('the years on offer: with a Session, the current one from December 1st', async () => {
  const fixture = useFixture()
  const { volei } = await year(fixture)
  const years = (vars?: Vars) =>
    fixture.ok(groupYearsInReview({ household: volei }), vars, AS_BRUNO)

  const november = await fixture.run(
    groupYearInReview({ household: volei, year: 2026 }),
    undefined,
    AS_BRUNO,
  )

  const history = (vars?: Vars) =>
    fixture.ok(householdHistory({ household: volei }), vars, AS_BRUNO)

  expect(await years()).toEqual([])
  expect(await years(DECEMBER)).toEqual([2026])
  // The Casa's page links them.
  expect((await history()).reviewYears).toEqual([])
  expect((await history(DECEMBER)).reviewYears).toEqual([2026])
  expect(november.output).toMatchObject({ error: { code: 'invalid_usage' } })
  expect(
    await fixture.ok(
      groupYearsInReview({ people: ['bruno', 'iara'] }),
      DECEMBER,
      AS_BRUNO,
    ),
  ).toEqual([])
})
