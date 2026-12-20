import { expect, test } from 'vite-plus/test'
import {
  castVotesNow,
  pairwiseAnswers,
  confirmTonight,
  sessionTonight,
  billboardModel,
  personCreate,
  personView,
  decidePairwise,
  REWATCH_TEXT,
  personRate,
  personRatingOf,
  personVeto,
  votingReport,
  readSession,
  sharedResponses,
  sharedTurnOf,
  recommendSession,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'

import { fiveAttendees, open } from './shared-device.ts'
test('only the accepted prefix survivors reach the next attendee, in order', async () => {
  const { send, ids } = await open(useFixture())
  expect(
    (await send('iara', 'start')).shared?.films.slice(0, ids.length),
  ).toEqual(ids)
  await send('iara', 'answer', ids[0], 'yes')
  await send('iara', 'answer', ids[1], 'no')
  await send('iara', 'answer', ids[2], 'yes')
  const next = await send('iara', 'pass', ids[3])
  expect(next.shared).toMatchObject({
    person: 'bruno',
    handoff: true,
    films: [ids[0], ids[2]],
  })
  await send('bruno', 'begin', ids[0])
  await send('bruno', 'answer', ids[0], 'no')
  expect((await send('bruno', 'answer', ids[2], 'yes')).shared).toMatchObject({
    person: 'teo',
    handoff: true,
    films: [ids[2]],
  })
  await send('teo', 'begin', ids[2])
  expect((await send('teo', 'answer', ids[2], 'yes')).match?.film).toBe(ids[2])
})

test('undo restores the pending card and losing the only survivor stops before Teo', async () => {
  const { send, ids } = await open(useFixture())
  await send('bruno', 'start')
  await send('bruno', 'answer', ids[0], 'no')
  expect((await send('bruno', 'undo', ids[1])).shared).toMatchObject({
    at: 0,
    canPass: false,
  })
  await send('bruno', 'answer', ids[0], 'yes')
  await send('bruno', 'pass', ids[1])
  await send('iara', 'begin', ids[0])
  const lost = await send('iara', 'answer', ids[0], 'no')
  expect(lost.match).toBeNull()
  expect(lost.shared).toMatchObject({
    person: 'iara',
    films: [],
    handoff: false,
  })
  expect(lost.turnDone).toBe(true)
})

test('no acceptance ends the first turn without dealing a batch', async () => {
  const { send } = await open(useFixture())
  const ids = (await send('bruno', 'start')).shared!.films
  for (const id of ids.slice(0, -1)) await send('bruno', 'answer', id, 'no')
  const lost = await send('bruno', 'answer', ids.at(-1), 'no')
  expect(lost.shared).toMatchObject({
    person: 'bruno',
    films: [],
    handoff: false,
  })
  expect(lost.turnDone).toBe(true)
})

test.each(['like', 'dislike', 'love', 'hate'] as const)(
  'a %s reaction removes the film without accepting it or allowing a stale answer',
  async (reaction) => {
    const fixture = useFixture()
    const { send, ids, session } = await open(fixture)
    await send('iara', 'start')
    const request = { person: 'iara', session, deck: [ids[0]!], votes: [] }
    expect(
      (await fixture.run(castVotesNow({ ...request, shared: 'pass' })))
        .exitCode,
    ).not.toBe(0)
    await fixture.ok(
      castVotesNow({
        ...request,
        shared: 'answer',
        seen: [{ film: ids[0]!, reaction }],
      }),
    )
    expect(
      (
        await fixture.run(
          castVotesNow({
            ...request,
            shared: 'answer',
            votes: [{ film: ids[0]!, vote: 'yes' }],
          }),
        )
      ).exitCode,
    ).not.toBe(0)
    await send('iara', 'answer', ids[1], 'yes')
    const next = await send('iara', 'pass', ids[2])
    expect(await fixture.ok(pairwiseAnswers(session))).toMatchObject([
      { person: 'iara', seen: [{ film: { id: ids[0] }, reaction }] },
    ])
    expect(next.shared?.films).toEqual([ids[1]])
    expect(next.dropped).toContainEqual(expect.objectContaining({ id: ids[0] }))
  },
)

test('the first pair can accept an extra without enlarging the billboard', async () => {
  const fixture = useFixture()
  const { send, ids, session } = await open(fixture, ['bruno', 'iara'])
  const first = (await send('bruno', 'start')).shared!
  expect(first.films).toHaveLength(8)
  expect(first.films.slice(0, 5)).toEqual(ids)
  expect(first.goal).toBe(3)
  for (const id of ids) await send('bruno', 'answer', id, 'no')
  const extra = first.films[5]!
  await send('bruno', 'answer', extra, 'yes')
  await send('bruno', 'pass', first.films[6])
  await send('iara', 'begin', extra)
  expect((await send('iara', 'answer', extra, 'yes')).match?.film).toBe(extra)
  expect((await fixture.ok(sessionTonight(session)))?.film).toBe(extra)
  await fixture.ok(confirmTonight({ session, film: extra }), undefined, {
    owner: 'bruno',
  })
  expect((await fixture.ok(billboardModel({ session }))).films).toHaveLength(5)
})

test.each([
  [6, 6],
  [9, 8],
])('a group of %i gets up to twenty distinct choices', async (count, goal) => {
  const fixture = useFixture()
  const attendees = ['bruno', 'iara']
  for (let i = 2; i < count; i++)
    attendees.push(
      (await fixture.ok(personCreate({ name: 'Pessoa ' + i }))).person,
    )
  const { send, ids } = await open(fixture, attendees)
  const first = (await send('bruno', 'start')).shared!
  expect(first.goal).toBe(goal)
  expect(first.films.slice(0, 5)).toEqual(ids)
  expect(first.films).toHaveLength(20)
  expect(new Set(first.films).size).toBe(20)
  for (const id of first.films.slice(0, goal))
    await send('bruno', 'answer', id, 'yes')
  expect(
    (await send('bruno', 'answer', first.films[goal], 'yes')).shared?.accepted,
  ).toBe(goal + 1)
})

test('a short deck respects duration and a veto even beyond the requested place', async () => {
  const fixture = useFixture()
  await fixture.ok(
    personVeto({ person: 'iara', target: 'tt9001106', text: 'Não quero' }),
  )
  const { session } = await fixture.ok(
    recommendSession({
      attendees: await fiveAttendees(fixture),
      count: 1,
      maxDuration: 88,
    }),
  )
  const start = await fixture.ok(
    castVotesNow({
      session: session.id,
      person: 'bruno',
      shared: 'start',
      votes: [],
    }),
  )
  expect(start.shared?.films).toEqual(['tt9001103'])
  const film = 'tt9001103'
  await fixture.ok(
    castVotesNow({
      session: session.id,
      person: 'bruno',
      shared: 'answer',
      deck: [film],
      votes: [{ film, vote: 'no' }],
    }),
  )
  const paused = await fixture.ok(votingReport)
  expect(paused).toMatchObject({
    starts: 1,
    exhausted: 1,
    exhaustionByTurn: { 1: 1 },
    matches: 0,
    explicitRetries: 0,
    automaticRepeats: 0,
  })
  const retry = {
    session: session.id,
    person: 'iara',
    shared: 'retry' as const,
    votes: [],
  }
  expect((await fixture.ok(castVotesNow(retry))).shared).toMatchObject({
    films: [],
    handoff: false,
    retry: [],
  })
  expect((await fixture.run(castVotesNow(retry))).exitCode).not.toBe(0)
  expect(await fixture.ok(votingReport)).toEqual(paused)
})
test('a truncated deck preserves the rest of a large billboard on handoff', async () => {
  const { send, ids } = await open(useFixture(), ['bruno', 'iara'], 10)
  expect((await send('bruno', 'start')).shared?.films).toEqual(ids.slice(0, 8))
  await send('bruno', 'answer', ids[0], 'no')
  await send('bruno', 'answer', ids[1], 'yes')
  expect((await send('bruno', 'pass', ids[2])).keep).toEqual(ids.slice(1))
})
test.each(['want', 'willing'] as const)(
  'a shared %s survives undo, early handoff and the match',
  async (response) => {
    const fixture = useFixture()
    const { send, session, ids } = await open(fixture, ['bruno', 'iara'])
    const [film, next] = ids
    await send('bruno', 'start')
    await send(
      'bruno',
      'answer',
      film,
      'yes',
      response === 'want' ? 'willing' : 'want',
    )
    await send('bruno', 'undo', next)
    await send('bruno', 'answer', film, 'yes', response)
    await send('bruno', 'pass', next)
    const names = async () =>
      sharedResponses((await fixture.ok(readSession(session))).frontmatter)[
        film!
      ]
    expect(await names()).toEqual({ bruno: response })
    await send('iara', 'begin', film)
    expect(
      (await send('iara', 'answer', film, 'yes', 'willing')).match?.film,
    ).toBe(film)
    expect(await names()).toEqual({ bruno: response, iara: 'willing' })
  },
)

test('a paused pass waits for Teo to retry with unreviewed films first and fresh extras', async () => {
  const fixture = useFixture()
  const { send, session } = await open(fixture)
  const first = (await send('bruno', 'start')).shared!.films
  await send('bruno', 'answer', first[0], 'yes', 'want')
  await send('bruno', 'answer', first[1], 'no')
  await send('bruno', 'pass', first[2])
  await send('iara', 'begin', first[0])
  await send('iara', 'answer', first[0], 'no')
  const read = async () => (await fixture.ok(readSession(session))).frontmatter
  expect(sharedTurnOf(await read())).toMatchObject({
    films: [],
    retry: ['teo'],
  })
  expect(
    (
      await fixture.run(
        castVotesNow({ session, person: 'bruno', shared: 'retry', votes: [] }),
      )
    ).exitCode,
  ).not.toBe(0)
  const next = (await send('teo', 'retry')).shared!
  expect(next).toMatchObject({
    person: 'teo',
    at: 0,
    accepted: 0,
    handoff: false,
  })
  expect(next.films.slice(0, 9)).toEqual(first.slice(2))
  expect(new Set(next.films)).toHaveLength(11)
  for (const id of first.slice(0, 2)) expect(next.films).not.toContain(id)
  expect(sharedResponses(await read())).toEqual({})
})

test('finish the last turn, resume ranked matches and choose the least enthusiastic one', async () => {
  const fixture = useFixture()
  const { send, session, ids } = await open(fixture, ['bruno', 'iara'])
  const resume = async () =>
    sharedTurnOf((await fixture.ok(readSession(session))).frontmatter)
  await send('bruno', 'start')
  for (const film of ids.slice(0, 3))
    await send('bruno', 'answer', film, 'yes', 'willing')
  await send('bruno', 'pass', ids[3])
  await send('iara', 'begin', ids[0])
  expect(
    (await send('iara', 'answer', ids[0], 'yes', 'willing')).match,
  ).toBeNull()
  expect(await resume()).toMatchObject({ person: 'iara', at: 1 })
  expect(
    (
      await fixture.run(confirmTonight({ session, film: ids[0]! }), undefined, {
        owner: 'bruno',
      })
    ).exitCode,
  ).not.toBe(0)
  await send('iara', 'answer', ids[1], 'yes', 'want')
  expect((await send('iara', 'answer', ids[2], 'yes', 'want')).match).toBeNull()
  expect(await resume()).toMatchObject({
    choosing: true,
    films: [ids[1], ids[2], ids[0]],
  })
  const choose = (film: string) => confirmTonight({ session, film })
  const owner = { owner: 'bruno' }
  expect(
    (await fixture.run(choose(ids[3]!), undefined, owner)).exitCode,
  ).not.toBe(0)
  expect(
    (await fixture.run(choose(ids[0]!), undefined, { owner: 'vera' })).exitCode,
  ).not.toBe(0)
  await fixture.ok(choose(ids[0]!), undefined, owner)
  expect(await fixture.ok(sessionTonight(session))).toMatchObject({
    film: ids[0],
    confirmed: true,
  })
  expect(await resume()).toBeUndefined()
})

test('a retry ranks multiple matches and lets the group choose an extra', async () => {
  const fixture = useFixture()
  const { send, session, ids } = await open(fixture, ['bruno', 'iara'], 1)
  const first = (await send('bruno', 'start')).shared!.films
  for (const film of first) await send('bruno', 'answer', film, 'no')
  const [a, b, c] = (await send('iara', 'retry')).shared!.films
  expect(ids).not.toContain(a)
  await send('iara', 'answer', a, 'yes', 'willing')
  await send('iara', 'answer', b, 'yes', 'want')
  await send('iara', 'pass', c)
  await send('bruno', 'begin', a)
  await send('bruno', 'answer', a, 'yes', 'willing')
  await send('bruno', 'answer', b, 'yes', 'willing')
  const { frontmatter } = await fixture.ok(readSession(session))
  expect(sharedTurnOf(frontmatter)).toMatchObject({
    choosing: true,
    films: [b, a],
  })
  expect(sharedResponses(frontmatter)[b!]).toEqual({
    iara: 'want',
    bruno: 'willing',
  })
  await fixture.ok(confirmTonight({ session, film: a! }), undefined, {
    owner: 'bruno',
  })
  expect((await fixture.ok(sessionTonight(session)))?.film).toBe(a)
})

test('only a finished shared turn allows a manual choice', async () => {
  const fixture = useFixture()
  const { send, session, ids } = await open(fixture)
  const choose = confirmTonight({ session, film: ids[1]! })
  const owner = { owner: 'bruno' }
  await send('bruno', 'start')
  expect((await fixture.run(choose, undefined, owner)).exitCode).not.toBe(0)
  await send('bruno', 'answer', ids[0], 'yes')
  await send('bruno', 'pass', ids[1])
  await send('iara', 'begin', ids[0])
  await send('iara', 'answer', ids[0], 'no')
  expect((await fixture.run(choose, undefined, owner)).exitCode).not.toBe(0)
  await send('bruno', undefined, ids[1], 'yes')
  await fixture.ok(choose, undefined, owner)
})

test('a stale rewatch selection cannot cancel Nunca mais', async () => {
  const fixture = useFixture()
  const { send, session, ids } = await open(fixture)
  const film = ids[0]!
  await send('bruno', 'start')
  await fixture.ok(
    castVotesNow({
      session,
      person: 'bruno',
      shared: 'answer',
      deck: [film],
      votes: [],
      rewatch: [film],
      never: [film],
    }),
  )
  await send('bruno', 'answer', ids[1], 'yes')
  expect((await send('bruno', 'pass', ids[2])).vetoes).toContainEqual(
    expect.objectContaining({ person: 'bruno', film }),
  )
})

test.each([
  ['want', 8],
  ['willing', 8],
  ['want', null],
] as const)(
  'a loved film can match with %s after undo (prior rating %s)',
  async (response, prior) => {
    const fixture = useFixture()
    const { send, session, ids } = await open(fixture, ['bruno', 'iara'])
    const film = ids[0]!
    if (prior)
      await fixture.ok(
        personRate({ person: 'iara', ratings: [{ film, rating: prior }] }),
      )
    const rating = async () =>
      (await fixture.ok(personRatingOf({ person: 'iara', film })))?.rating ??
      null
    expect(await rating()).toBe(prior)
    await send('iara', 'start')
    const answer = () =>
      fixture.ok(
        castVotesNow({
          session,
          person: 'iara',
          shared: 'answer',
          deck: [film],
          votes: [{ film, vote: 'yes', response }],
          seen: [{ film, reaction: 'love', rated: true }],
          rewatch: [film],
        }),
      )
    expect((await answer()).shared?.accepted).toBe(1)
    expect((await send('iara', 'undo', ids[1])).shared).toMatchObject({
      at: 0,
      accepted: 0,
    })
    expect(await fixture.ok(pairwiseAnswers(session))).toEqual([])
    await answer()
    expect((await send('iara', 'pass', ids[1])).shared?.films).toEqual([film])
    expect(await fixture.ok(pairwiseAnswers(session))).toMatchObject([
      { person: 'iara', seen: [{ film: { id: film }, reaction: 'love' }] },
    ])
    await send('bruno', 'begin', film)
    expect(
      (await send('bruno', 'answer', film, 'yes', 'want')).match?.film,
    ).toBe(film)
    expect(
      sharedResponses((await fixture.ok(readSession(session))).frontmatter)[
        film
      ],
    ).toEqual({ iara: response, bruno: 'want' })
    expect(await rating()).toBe(prior)
    await fixture.ok(decidePairwise({ session, person: 'iara', record: true }))
    const statements = (await fixture.ok(personView('iara'))).stated.filter(
      (s) => s.target === film,
    )
    expect(statements.map((s) => s.text)).toEqual(
      expect.arrayContaining([REWATCH_TEXT, 'vi e gostei muito']),
    )
    expect(await rating()).toBe(prior ?? 9)
    expect(statements.map((s) => s.reaction)).not.toContain('love')
  },
)

test('a previous 10 does not turn like into a rewatch', async () => {
  const fixture = useFixture()
  const { send, session, ids } = await open(fixture, ['bruno', 'iara'])
  const film = ids[0]!
  await fixture.ok(
    personRate({ person: 'iara', ratings: [{ film, rating: 10 }] }),
  )
  await send('iara', 'start')
  await fixture.ok(
    castVotesNow({
      session,
      person: 'iara',
      shared: 'answer',
      deck: [film],
      votes: [{ film, vote: 'yes', response: 'want' }],
      seen: [{ film, reaction: 'like', rated: true }],
      rewatch: [film],
    }),
  )
  await send('iara', 'answer', ids[1], 'yes')
  expect((await send('iara', 'pass', ids[2])).shared?.films).toEqual([ids[1]])
  await fixture.ok(decidePairwise({ session, person: 'iara', record: true }))
  expect(
    await fixture.ok(personRatingOf({ person: 'iara', film })),
  ).toMatchObject({ rating: 10 })
})
