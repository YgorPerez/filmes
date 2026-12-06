// Surpreenda-me (#652): a Dono among the Presentes gets one film drawn from
// the open Session's current list, after the Votos, the Trocados and the Já
// vi. The draw is seeded by the Session, its version and the films already
// drawn (`after`), so the same question gives the same film and nothing is
// stored; "Outro" sends the drawn films back and never repeats one.

import { describe, expect, test } from 'vite-plus/test'
import {
  billboardModel,
  castVotes,
  confirmTonight,
  recommendSession,
  recordFeedback,
  sessionTonight,
  surpriseDraw,
  type SurpriseDraw,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const open = async (fixture: Fixture) => {
  const out = await fixture.ok(
    recommendSession({ attendees: ['dono', 'iara'] }),
  )
  const model = await fixture.ok(billboardModel({ session: out.session.id }))
  return {
    id: out.session.id,
    f: out.films.map((film) => film.id),
    owner: model.attendees.find((p) => p.slug !== 'iara')!.slug,
  }
}

const draw = (
  fixture: Fixture,
  owner: string,
  session: string,
  after: ReadonlyArray<string> = [],
): Promise<SurpriseDraw | null> =>
  fixture.ok(surpriseDraw({ session, after }), undefined, { owner })

/** Draws with "Outro" until nothing is left: the films, in draw order. */
const drawAll = async (fixture: Fixture, owner: string, session: string) => {
  const drawn: string[] = []
  for (;;) {
    const out = await draw(fixture, owner, session, drawn)
    if (out === null) return drawn
    drawn.push(out.film)
  }
}

describe('Surpreenda-me', () => {
  test('the same Session and drawn films give the same film, one of the list', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    const model = await fixture.ok(billboardModel({ session: id }))

    const first = (await draw(fixture, owner, id))!
    const again = (await draw(fixture, owner, id))!

    expect(again).toEqual(first)
    expect(f).toContain(first.film)
    expect(first.title).toBe(
      model.films.find((film) => film.id === first.film)!.title,
    )
    expect(first.left).toBe(f.length - 1)
  })

  test('“Outro” never repeats a drawn film, until the list is done', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)

    const drawn = await drawAll(fixture, owner, id)

    expect(drawn).toHaveLength(f.length)
    expect([...drawn].sort()).toEqual([...f].sort())
  })

  test('a film a no or a Já vi took out is never drawn', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    await fixture.ok(
      castVotes({
        session: id,
        person: 'iara',
        version: 1,
        votes: [{ film: f[0]!, vote: 'no' }],
        seen: [{ film: f[1]!, reaction: 'like' }],
      }),
    )

    const drawn = await drawAll(fixture, owner, id)

    expect([...drawn].sort()).toEqual(f.slice(2).sort())
  })

  test('the list’s first film comes up more often than its last', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    const [top, bottom] = [f[0]!, f.at(-1)!]
    // Each film of the middle drawn first is a different seed; weighted
    // 1/position, the first film wins about a third of them, the last
    // rarely any.
    const next = await Promise.all(
      f
        .slice(1, -1)
        .map(async (seed) => (await draw(fixture, owner, id, [seed]))!.film),
    )

    const count = (film: string) => next.filter((n) => n === film).length
    expect(count(top)).toBeGreaterThan(count(bottom))
  })

  test('accepting it is the Hoje é este confirm', async () => {
    const fixture = useFixture()
    const { id, owner } = await open(fixture)
    const { film } = (await draw(fixture, owner, id))!

    await fixture.ok(confirmTonight({ session: id, film }), undefined, {
      owner,
    })

    expect(await fixture.ok(sessionTonight(id))).toMatchObject({
      film,
      confirmed: true,
    })
  })

  test('only a Dono among the Presentes draws', async () => {
    const fixture = useFixture()
    const { id } = await open(fixture)

    for (const owner of ['iara', undefined]) {
      const refused = await fixture.run(
        surpriseDraw({ session: id, after: [] }),
        undefined,
        owner === undefined ? {} : { owner },
      )
      expect(refused.output).toMatchObject({
        error: { code: 'invalid_usage', reason: 'not_attending' },
      })
    }
  })

  test('a told Session draws nothing', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    await fixture.ok(recordFeedback({ session: id, film: f[0]! }), undefined, {
      owner,
    })

    const refused = await fixture.run(
      surpriseDraw({ session: id, after: [] }),
      undefined,
      { owner },
    )

    expect(refused.output).toMatchObject({
      error: { code: 'closed_session' },
    })
  })
})
