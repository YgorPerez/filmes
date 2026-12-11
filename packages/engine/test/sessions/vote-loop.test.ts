// The voting loop (#1529): each Presente is dealt a turn of the list's
// size, which starts with the films the others said yes to and is filled
// with films nobody voted on, in the screen's order. Her turn ends once she
// answered every film and gave a yes; with only nãos she gets more. It
// loops until the match; with no match when the films run out, the film
// with the most yes wins. There is no Ordem.

import { describe, expect, test } from 'vite-plus/test'
import {
  billboardModel,
  castVotes,
  matchAmong,
  mostYes,
  nextDeck,
  readSession,
  recommendSession,
  sessionTonight,
  turnDone,
  turnSize,
  votingRanOut,
  type CastVotes,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const open = async (
  fixture: Fixture,
  attendees = ['dono', 'iara', 'teo'],
  count?: number,
) => {
  const out = await fixture.ok(
    recommendSession({ attendees, ...(count !== undefined && { count }) }),
  )
  const model = await fixture.ok(billboardModel({ session: out.session.id }))
  return {
    id: out.session.id,
    f: out.films.map((film) => film.id),
    owner: model.attendees.find((p) => p.slug !== 'iara' && p.slug !== 'teo')!
      .slug,
  }
}

const vote = (
  fixture: Fixture,
  session: string,
  person: string,
  yes: ReadonlyArray<string>,
  no: ReadonlyArray<string> = [],
  deck?: ReadonlyArray<string>,
): Promise<CastVotes> =>
  fixture.ok(
    castVotes({
      session,
      person,
      version: 1,
      votes: [
        ...yes.map((film) => ({ film, vote: 'yes' as const })),
        ...no.map((film) => ({ film, vote: 'no' as const })),
      ],
      ...(deck !== undefined && { deck }),
    }),
  )

const frontOf = async (fixture: Fixture, id: string) =>
  (await fixture.ok(readSession(id))).frontmatter

const ids = (deck: ReadonlyArray<{ readonly id: string }>) =>
  deck.map((film) => film.id)

describe('the voting loop', () => {
  test('a turn has the size of the list asked', async () => {
    const fixture = useFixture()
    const five = await open(fixture)
    expect(turnSize(await frontOf(fixture, five.id))).toBe(5)
    const three = await open(fixture, ['dono', 'iara'], 3)
    expect(turnSize(await frontOf(fixture, three.id))).toBe(3)
  })

  test('the first deck is the screen; the next one starts with the others’ yes', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    expect(ids(nextDeck(await frontOf(fixture, id), 'teo'))).toEqual(f)

    await vote(fixture, id, 'iara', [f[1]!, f[3]!])
    const front = await frontOf(fixture, id)
    const deck = nextDeck(front, 'teo')
    expect(ids(deck)).toEqual([f[1], f[3], f[0], f[2], f[4]])
    expect(deck.map((film) => film.yes)).toEqual([
      ['iara'],
      ['iara'],
      [],
      [],
      [],
    ])
    // Her own next round: only what she has not voted on.
    expect(ids(nextDeck(front, 'iara'))).toEqual([f[0], f[2], f[4]])
  })

  test('a não takes the film out of every deck, and the redo fills the turn', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    const out = await vote(fixture, id, 'iara', [f[1]!], [f[0]!])
    const redone = await fixture.ok(
      recommendSession({
        session: id,
        attendees: [owner, 'iara', 'teo'],
        keep: [out.keep.join(',')],
      }),
    )
    const fresh = redone.films
      .map((film) => film.id)
      .find((x) => !f.includes(x))
    const deck = ids(nextDeck(await frontOf(fixture, id), 'teo'))
    expect(deck).toHaveLength(5)
    expect(deck[0]).toBe(f[1])
    expect(deck).not.toContain(f[0])
    expect(deck).toContain(fresh)
  })
})

describe('the voting loop, the end of a turn', () => {
  test('her turn ends with every film answered and a yes; only nãos ask for more', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    const deck = f.slice(0, 2)
    const nos = await vote(fixture, id, 'iara', [], deck, deck)
    expect(nos.turnDone).toBe(false)
    const half = await vote(fixture, id, 'teo', [f[2]!], [], f.slice(2, 4))
    expect(half.turnDone).toBe(false)
    const done = await vote(fixture, id, 'teo', [f[3]!], [], f.slice(2, 4))
    expect(done.turnDone).toBe(true)

    expect(turnDone([], { votes: [] })).toBe(false)
    expect(
      turnDone([f[0]!], {
        votes: [{ film: f[0]!, vote: 'yes' }],
        seen: [f[0]!],
      }),
    ).toBe(false)
  })

  test('it loops until a film has every Presente’s yes: the match', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    expect((await vote(fixture, id, 'iara', [f[2]!])).match).toBeNull()
    expect((await vote(fixture, id, 'teo', [f[2]!])).match).toBeNull()
    expect(ids(nextDeck(await frontOf(fixture, id), owner))[0]).toBe(f[2])

    const last = await vote(fixture, id, owner, [f[2]!])
    expect(last.match?.film).toBe(f[2])
    expect(nextDeck(await frontOf(fixture, id), 'iara')).toEqual([])
  })
})

describe('the voting loop, when it ends', () => {
  test('with no match when the films run out, the most yes wins, a tie by the screen', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    await vote(fixture, id, 'iara', f)
    await vote(fixture, id, 'teo', [f[0]!, f[1]!], f.slice(2))
    const front = await frontOf(fixture, id)

    // The Dono is away from the phone: the two here ran out.
    expect(votingRanOut(front, ['iara', 'teo'])).toBe(true)
    expect(votingRanOut(front)).toBe(false)
    expect(ids(nextDeck(front, owner))).toEqual([f[0], f[1]])
    expect(mostYes(front, ['iara', 'teo'])?.id).toBe(f[0])

    const tonight = await fixture.ok(sessionTonight(id))
    expect(tonight?.film).toBe(f[0])
  })

  test('the match of the Presentes here is the first film all of them said yes to', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    await vote(fixture, id, 'iara', [f[1]!, f[3]!])
    await vote(fixture, id, 'teo', [f[3]!, f[1]!])
    const front = await frontOf(fixture, id)
    // The Dono is away: the two here agree on f[1], the first of the screen.
    expect(matchAmong(front, ['iara', 'teo'])).toBe(f[1])
    expect(matchAmong(front, ['iara', 'teo', 'dono'])).toBeUndefined()
    expect(matchAmong(front, [])).toBeUndefined()
  })

  test('the suggestion is the film with the most yes, not the first with one', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    await vote(fixture, id, 'iara', [f[0]!, f[3]!])
    await vote(fixture, id, 'teo', [f[3]!])

    expect((await fixture.ok(sessionTonight(id)))?.film).toBe(f[3])
  })
})
