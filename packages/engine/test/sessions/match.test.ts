// The match of the Votos (#1511): everyone votes on the same N films, a
// film one Presente's não took out is replaced by the next one, and the
// first film every Presente said yes to ends the voting as tonight's film.
// A Dono among the Presentes undoes it, which opens the Votos again.

import { describe, expect, test } from 'vite-plus/test'
import {
  billboardModel,
  castVotes,
  confirmTonight,
  recommendSession,
  reopenVotes,
  sessionTonight,
  type CastVotes,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const open = async (fixture: Fixture, attendees = ['dono', 'iara']) => {
  const out = await fixture.ok(recommendSession({ attendees }))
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
  version = 1,
): Promise<CastVotes> =>
  fixture.ok(
    castVotes({
      session,
      person,
      version,
      votes: [
        ...yes.map((film) => ({ film, vote: 'yes' as const })),
        ...no.map((film) => ({ film, vote: 'no' as const })),
      ],
    }),
  )

describe('the match', () => {
  test('a não’s film is replaced by the next one, so the screen keeps its N films', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    const out = await vote(fixture, id, 'iara', [f[0]!], [f[2]!])
    expect(out.match).toBeNull()

    const redone = await fixture.ok(
      recommendSession({
        session: id,
        attendees: ['dono', 'iara'],
        keep: [out.keep.join(',')],
      }),
    )
    const now = redone.films.map((film) => film.id)
    expect(now).toHaveLength(f.length)
    expect(now).not.toContain(f[2])
    const fresh = now.filter((film) => !f.includes(film))
    expect(fresh).toHaveLength(1)
    // The kept films stay at their numbers; the new one takes the free
    // place.
    expect(now[0]).toBe(f[0])
    expect(now[2]).toBe(fresh[0])
  })

  test('the Votos close at the first film every Presente said yes to, in the screen’s order', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture, ['dono', 'iara', 'teo'])
    await vote(fixture, id, 'iara', [f[1]!, f[3]!])
    // Teo has not voted: no match yet.
    const second = await vote(fixture, id, owner, [f[3]!, f[1]!])
    expect(second.match).toBeNull()

    const third = await vote(fixture, id, 'teo', [f[3]!, f[1]!])

    expect(third.match?.film).toBe(f[1])
    expect(await fixture.ok(sessionTonight(id))).toMatchObject({
      film: f[1],
      confirmed: true,
      match: true,
    })
    const model = await fixture.ok(billboardModel({ session: id }))
    expect(model.tonight).toMatchObject({ film: f[1], match: true })
    const late = await fixture.run(
      castVotes({
        session: id,
        person: 'iara',
        version: 1,
        votes: [{ film: f[4]!, vote: 'yes' }],
      }),
    )
    expect(late.output).toMatchObject({ error: { reason: 'votes_closed' } })
  })

})

describe('the match, alone or confirmed', () => {
  test('alone, her first yes is the match', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture, ['dono'])

    const out = await vote(fixture, id, owner, [f[2]!], [f[0]!])

    expect(out.match?.film).toBe(f[2])
  })

  test('confirming the match again keeps it a match', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture, ['dono'])
    await vote(fixture, id, owner, [f[0]!])

    await fixture.ok(confirmTonight({ session: id, film: f[0]! }), undefined, {
      owner,
    })

    expect(await fixture.ok(sessionTonight(id))).toMatchObject({
      film: f[0],
      confirmed: true,
      match: true,
    })
  })

})

describe('undoing the match', () => {
  test('a Dono undoes the match: the Votos open, and that film is never a match again', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    await vote(fixture, id, 'iara', [f[1]!, f[2]!])
    await vote(fixture, id, owner, [f[1]!])

    const undone = await fixture.ok(reopenVotes({ session: id }), undefined, {
      owner,
    })

    expect(undone.film).toBe(f[1])
    expect(await fixture.ok(sessionTonight(id))).toMatchObject({
      confirmed: false,
    })
    // Her Votos again, f[1] with them: only f[2] can be the match now.
    const again = await vote(fixture, id, owner, [f[1]!, f[2]!])
    expect(again.match?.film).toBe(f[2])
  })

  test('only a Dono among the Presentes undoes it, and only a match there is', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    const before = await fixture.run(reopenVotes({ session: id }), undefined, {
      owner,
    })
    expect(before.output).toMatchObject({ error: { reason: 'votes_open' } })

    await vote(fixture, id, 'iara', [f[1]!])
    await vote(fixture, id, owner, [f[1]!])
    const guest = await fixture.run(reopenVotes({ session: id }), undefined, {
      owner: 'iara',
    })
    expect(guest.output).toMatchObject({
      error: { reason: 'not_attending' },
    })
  })
})
