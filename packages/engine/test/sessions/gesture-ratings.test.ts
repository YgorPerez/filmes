import { expect, test } from 'vite-plus/test'
import {
  importImdb,
  readSession,
  sharedResponses,
  pairwiseAnswers,
  personRate,
  personView,
  castVotesNow,
  decidePairwise,
  personRatingOf,
  type SeenReaction,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { open } from './shared-device.ts'

async function voting(fixture: ReturnType<typeof useFixture>) {
  const { session, send, ids } = await open(fixture)
  const person = 'iara'
  const film = ids[0]!
  await send(person, 'start')
  return {
    fixture,
    session,
    person,
    film,
    undo: () => send(person, 'undo', ids[1]),
    react: (reaction: SeenReaction, rated = true) =>
      fixture.ok(
        castVotesNow({
          session,
          person,
          shared: 'answer',
          deck: [film],
          votes: [],
          seen: [{ film, reaction, ...(rated && { rated }) }],
        }),
      ),
    finish: async () => {
      await send(person, 'answer', ids[1], 'yes')
      await send(person, 'pass', ids[2])
    },
    decide: (record: boolean) =>
      fixture.ok(decidePairwise({ session, person, record })),
    rating: () => fixture.ok(personRatingOf({ person, film })),
  }
}

test.each([
  ['love', 9],
  ['like', 7],
  ['dislike', 4],
  ['hate', 2],
] as const)(
  '%s waits for approval before recording %i',
  async (reaction, rating) => {
    const v = await voting(useFixture())
    await v.react(reaction)
    await v.finish()
    expect(await v.rating()).toBeNull()
    await v.decide(true)
    expect(await v.rating()).toMatchObject({ rating })
  },
)

test('approval keeps a manual rating entered after the gesture', async () => {
  const v = await voting(useFixture())
  await v.react('love')
  await v.finish()
  await v.fixture.ok(
    personRate({ person: v.person, ratings: [{ film: v.film, rating: 8 }] }),
  )
  const prior = await v.rating()
  expect(prior?.rating).toBe(8)
  await v.decide(true)
  expect(await v.rating()).toEqual(prior)
})

test('an imported 10 survives Gostei', async () => {
  const v = await voting(useFixture())
  await v.fixture.ok(
    importImdb({
      person: v.person,
      original: 'ratings.csv',
      content: new TextEncoder().encode(
        'Const,Your Rating,Date Rated,Title,Title Type\n' +
          v.film +
          ',10,2025-03-08,Movie,Movie\n',
      ),
      author: { name: 'Dono', email: 'dono@example.org' },
    }),
  )
  const prior = await v.rating()
  expect(prior?.rating).toBe(10)
  await v.react('like')
  await v.finish()
  await v.decide(true)
  expect(await v.rating()).toEqual(prior)
})

test('undo and discard leave the profile untouched', async () => {
  const v = await voting(useFixture())
  const before = await v.fixture.ok(personView(v.person))
  await v.react('hate')
  await v.undo()
  await v.react('like')
  await v.finish()
  await v.decide(false)
  expect(await v.fixture.ok(personView(v.person))).toEqual(before)
})

test('only the final answer of the owner turn creates a rating, once', async () => {
  const v = await voting(useFixture())
  await v.react('hate')
  await v.undo()
  expect(await v.rating()).toBeNull()
  const { shared } = await v.react('love')
  expect(await v.rating()).toBeNull()
  const { fixture, person } = v
  const [first, second, third] = shared!.films
  const request = { person, session: v.session }
  await fixture.ok(
    castVotesNow({
      ...request,
      shared: 'answer',
      votes: [{ film: second!, vote: 'yes' }],
      deck: [second!],
    }),
    undefined,
    { owner: person },
  )
  const pass = castVotesNow({
    ...request,
    shared: 'pass',
    votes: [],
    deck: [third!],
  })
  await fixture.ok(pass, undefined, { owner: person })
  expect(
    (await fixture.run(pass, undefined, { owner: person })).exitCode,
  ).not.toBe(0)
  expect(await v.rating()).toMatchObject({ rating: 9 })
  expect(
    (await fixture.ok(personView(person))).seen.filter((s) => s.film === first),
  ).toHaveLength(1)
})

test('approving a legacy two-way reaction creates no rating', async () => {
  const fixture = useFixture()
  const { session, ids } = await open(fixture)
  const person = 'iara'
  const film = ids[0]!
  await fixture.ok(
    castVotesNow({
      session,
      person,
      votes: [],
      seen: [{ film, reaction: 'like' }],
    }),
  )
  await fixture.ok(decidePairwise({ session, person, record: true }))
  expect(await fixture.ok(personRatingOf({ person, film }))).toBeNull()
})

test.each(['like', 'dislike'] as const)(
  'legacy shared %s carries no rating through approval',
  async (reaction) => {
    const v = await voting(useFixture())
    await v.react(reaction, false)
    await v.finish()
    await v.decide(true)
    expect(await v.rating()).toBeNull()
  },
)

test.each([null, 8])(
  'a private rewatch survives retries and approval with prior rating %s',
  async (prior) => {
    const fixture = useFixture()
    const { session, ids } = await open(fixture)
    const person = 'iara'
    const film = ids[0]!
    if (prior)
      await fixture.ok(
        personRate({ person, ratings: [{ film, rating: prior }] }),
      )
    const rating = () => fixture.ok(personRatingOf({ person, film }))
    const before = await rating()
    const send = () =>
      fixture.ok(
        castVotesNow({
          session,
          person,
          votes: [{ film, vote: 'yes' }],
          seen: [{ film, reaction: 'love', rated: true }],
          rewatch: [film],
        }),
      )
    await send()
    await send()
    expect(await rating()).toEqual(before)
    const { frontmatter } = await fixture.ok(readSession(session))
    expect(sharedResponses(frontmatter)).toEqual({})
    expect(frontmatter.get('votes')).toHaveLength(1)
    expect((await fixture.ok(pairwiseAnswers(session)))[0]?.seen).toHaveLength(
      1,
    )
    await fixture.ok(decidePairwise({ session, person, record: true }))
    expect(await rating()).toMatchObject(before ?? { rating: 9 })
  },
)
