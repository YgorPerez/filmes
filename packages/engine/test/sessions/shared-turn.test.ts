import { expect, test } from 'vite-plus/test'
import {
  castVotesNow,
  confirmTonight,
  sessionTonight,
  sharedTurnOf,
  billboardModel,
  personCreate,
  personVeto,
  readSession,
  sharedResponses,
  recommendSession,
  type CastVotesRequest,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'

async function open(
  fixture: ReturnType<typeof useFixture>,
  attendees = ['bruno', 'iara', 'teo'],
  count = 5,
) {
  const { session, films } = await fixture.ok(
    recommendSession({ attendees, count }),
  )
  const send = (
    person: string,
    shared: CastVotesRequest['shared'],
    film = '',
    vote?: 'yes' | 'no',
    response?: 'want' | 'willing',
  ) =>
    fixture.ok(
      castVotesNow({
        session: session.id,
        person,
        shared,
        deck: [film],
        votes: vote ? [{ film, vote, response }] : [],
      }),
    )
  return { send, session: session.id, ids: films.map((f) => f.id) }
}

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

test('a stale answer or a pass without acceptance cannot move a shared turn', async () => {
  const fixture = useFixture()
  const { send, ids, session } = await open(fixture)
  await send('bruno', 'start')
  const request = { person: 'bruno', session, deck: [ids[0]!], votes: [] }
  expect(
    (await fixture.run(castVotesNow({ ...request, shared: 'pass' }))).exitCode,
  ).not.toBe(0)
  await fixture.ok(
    castVotesNow({
      ...request,
      shared: 'answer',
      seen: [{ film: ids[0]!, reaction: 'like' }],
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
  await send('bruno', 'answer', ids[1], 'yes')
  const next = await send('bruno', 'pass', ids[2])
  expect(next.shared?.films).toEqual([ids[1]])
  expect(next.dropped).toContainEqual(expect.objectContaining({ id: ids[0] }))
})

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
      attendees: ['bruno', 'iara'],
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
