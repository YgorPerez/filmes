// The Casa's own history and Satisfação (#492, map #456). In a Session
// started from a Casa, the Satisfação window counts only that Casa's
// Sessions with Feedback; with none yet, the rule of every Session (#176).
// Bruno and Quim are in two Casas: in the Casa do Vôlei, Bruno hated the
// film and Quim loved it; in the Casa da Praia, the other way round.
// Without a Casa, the two nights even out.

import { describe, expect, test } from 'vite-plus/test'
import {
  createHousehold,
  householdHistory,
  recommendSession,
  recordFeedback,
  satisfactionNow,
  type FeedbackRequest,
  type RecommendSessionRequest,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const AS_BRUNO = { owner: 'bruno' }

const recommend = async (fixture: Fixture, request: RecommendSessionRequest) =>
  fixture.ok(recommendSession({ count: 5, ...request }), undefined, AS_BRUNO)

const told = async (
  fixture: Fixture,
  request: RecommendSessionRequest,
  reaction: Omit<FeedbackRequest, 'session' | 'film'>,
) => {
  const { session } = await recommend(fixture, request)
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

/** Two Casas of Bruno and Quim, each with one told night. */
const twoCasas = async (fixture: Fixture) => {
  const volei = await casa(fixture, 'Casa do Vôlei')
  const praia = await casa(fixture, 'Casa da Praia')
  const voleiNight = await told(
    fixture,
    { attendees: [], household: volei },
    { ratings: ['bruno=1', 'quim=5'] },
  )
  const praiaNight = await told(
    fixture,
    { attendees: [], household: praia },
    { ratings: ['bruno=5', 'quim=1'] },
  )
  return { volei, praia, voleiNight, praiaNight }
}

describe('the Satisfação of a Session with a Casa', () => {
  test('reads only its Casa’s Sessions, when two Casas share the Pessoas', async () => {
    const fixture = useFixture()
    const { volei, praia } = await twoCasas(fixture)

    const inVolei = await recommend(fixture, {
      attendees: [],
      household: volei,
    })
    const inPraia = await recommend(fixture, {
      attendees: [],
      household: praia,
    })
    const anywhere = await recommend(fixture, { attendees: ['bruno', 'quim'] })

    expect(inVolei.satisfaction).toEqual({ bruno: 0.1111, quim: 1 })
    expect(inPraia.satisfaction).toEqual({ bruno: 1, quim: 0.1111 })
    // Without a Casa, both nights count, as before (#176).
    expect(anywhere.satisfaction).toEqual({ bruno: 0.5556, quim: 0.5556 })
  })

  test('a redo of the Casa’s Session keeps reading its Casa', async () => {
    const fixture = useFixture()
    const { volei } = await twoCasas(fixture)
    const { session } = await recommend(fixture, {
      attendees: [],
      household: volei,
    })

    const redone = await recommend(fixture, {
      attendees: ['bruno', 'quim'],
      session: session.id,
    })

    expect(redone.satisfaction).toEqual({ bruno: 0.1111, quim: 1 })
  })

  test('a Casa with no told Session yet falls back to every Session', async () => {
    const fixture = useFixture()
    await twoCasas(fixture)
    const nova = await casa(fixture, 'Casa Nova')

    const out = await recommend(fixture, { attendees: [], household: nova })

    expect(out.satisfaction).toEqual({ bruno: 0.5556, quim: 0.5556 })
  })

  test('the satisfaction now of a Session reads its Casa', async () => {
    const fixture = useFixture()
    const { volei } = await twoCasas(fixture)
    const { session } = await recommend(fixture, {
      attendees: [],
      household: volei,
    })
    const now = (id?: string) =>
      fixture.ok(satisfactionNow(['bruno', 'quim'], id), undefined, AS_BRUNO)

    expect((await now(session.id)).people.map((p) => p.satisfaction)).toEqual([
      0.1111, 1,
    ])
    expect((await now(session.id)).people[0]?.line).toBe(
      'Nas últimas noites, você gostou menos (deu 2 de 10 a Pequenos Milagres). A escolha puxa para o seu lado.',
    )
    expect((await now()).people.map((p) => p.satisfaction)).toEqual([
      0.5556, 0.5556,
    ])
  })
})

describe('the Casa’s history', () => {
  test('lists its Sessions, the latest first, with the film and the reactions, and each member’s Satisfação there', async () => {
    const fixture = useFixture()
    const { volei, voleiNight } = await twoCasas(fixture)
    const second = await told(
      fixture,
      { attendees: [], household: volei },
      { ratings: ['bruno=4', 'quim=4'] },
    )
    const { session: open } = await recommend(fixture, {
      attendees: [],
      household: volei,
    })

    const history = await fixture.ok(
      householdHistory({ household: volei }),
      undefined,
      AS_BRUNO,
    )

    expect(history.household).toBe(volei)
    expect(history.sessions.map((s) => s.id)).toEqual([
      open.id,
      second,
      voleiNight,
    ])
    expect(history.sessions[0]).toMatchObject({
      open: true,
      chosen: null,
      chosenTitle: null,
      reactions: [],
    })
    expect(history.sessions[2]).toEqual({
      id: voleiNight,
      date: '2026-11-20',
      open: false,
      attendees: ['bruno', 'quim'],
      chosen: 'tt9000601',
      chosenTitle: 'Pequenos Milagres',
      reactions: [
        { person: 'bruno', rating: 2, report: null, comment: null },
        { person: 'quim', rating: 10, report: null, comment: null },
      ],
    })
    // Bruno: (0,111 + 0,778) / 2; Quim: (1 + 0,778) / 2.
    expect(history.satisfaction).toEqual([
      { person: 'bruno', satisfaction: 0.4444, sessions: 2 },
      { person: 'quim', satisfaction: 0.8889, sessions: 2 },
    ])
  })

  test('a Casa with no told Session has no Satisfação, and another Dono does not see it', async () => {
    const fixture = useFixture()
    const nova = await casa(fixture, 'Casa Nova')
    await told(
      fixture,
      { attendees: ['bruno', 'quim'] },
      { ratings: ['bruno=1', 'quim=5'] },
    )

    const history = await fixture.ok(
      householdHistory({ household: nova }),
      undefined,
      AS_BRUNO,
    )

    expect(history.sessions).toEqual([])
    expect(history.satisfaction).toEqual([
      { person: 'bruno', satisfaction: null, sessions: 0 },
      { person: 'quim', satisfaction: null, sessions: 0 },
    ])
    const refused = await fixture.run(
      householdHistory({ household: nova }),
      undefined,
      { owner: 'vera' },
    )
    expect(refused.exitCode === 0 ? null : refused.output.error.code).toBe(
      'unknown_household',
    )
  })
})
