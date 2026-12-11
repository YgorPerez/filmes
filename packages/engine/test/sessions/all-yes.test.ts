// Todos toparam (#647): a film every Presente sent a yes to, that no one
// swapped or saw. The first one is the match (#1511), which closes the
// Votos at once; so they show once a Dono undid the match.

import { describe, expect, test } from 'vite-plus/test'
import {
  billboardModel,
  castVotes,
  confirmTonight,
  recommendSession,
  reopenVotes,
  sessionTonight,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const open = async (fixture: Fixture, attendees = ['dono', 'iara']) => {
  const out = await fixture.ok(recommendSession({ attendees }))
  const model = await fixture.ok(billboardModel({ session: out.session.id }))
  return {
    id: out.session.id,
    f: out.films.map((film) => film.id),
    owner: model.attendees.find((p) => p.slug !== 'iara')!.slug,
  }
}

const vote = (
  fixture: Fixture,
  session: string,
  person: string,
  yes: ReadonlyArray<string>,
  no: ReadonlyArray<string> = [],
) =>
  fixture.ok(
    castVotes({
      session,
      person,
      version: 1,
      votes: [
        ...yes.map((film) => ({ film, vote: 'yes' as const })),
        ...no.map((film) => ({ film, vote: 'no' as const })),
      ],
    }),
  )

const reopen = (fixture: Fixture, session: string, owner: string) =>
  fixture.ok(reopenVotes({ session }), undefined, { owner })

const allYes = async (fixture: Fixture, id: string) =>
  (await fixture.ok(sessionTonight(id)))?.allYes

describe('Todos toparam', () => {
  test('both Presentes sent a yes to a film: it is in allYes', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    await vote(fixture, id, 'iara', [f[2]!])
    expect(await allYes(fixture, id)).toEqual([])

    await vote(fixture, id, owner, [f[1]!, f[2]!])
    // The match closed the Votos: none shows.
    expect(await allYes(fixture, id)).toEqual([])

    await reopen(fixture, id, owner)

    expect(await allYes(fixture, id)).toEqual([f[2]])
    const model = await fixture.ok(billboardModel({ session: id }))
    expect(model.tonight?.allYes).toEqual([f[2]])
  })

  test('one swaps it: it leaves, and the next one everyone said yes to is the match', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    await vote(fixture, id, 'iara', [f[2]!, f[3]!])
    await vote(fixture, id, owner, [f[2]!, f[3]!])
    await reopen(fixture, id, owner)
    expect(await allYes(fixture, id)).toEqual([f[2], f[3]])

    const out = await vote(fixture, id, 'iara', [f[3]!], [f[2]!])

    expect(out.match?.film).toBe(f[3])
    expect(await allYes(fixture, id)).toEqual([])
  })

  test('several: in the group order', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    await vote(fixture, id, 'iara', [f[3]!, f[1]!])
    await vote(fixture, id, owner, [f[3]!, f[1]!])
    await reopen(fixture, id, owner)

    expect(await allYes(fixture, id)).toEqual([f[1], f[3]])
  })

  test('a Presente who has not sent her Votos holds it back', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture, ['dono', 'iara', 'teo'])
    await vote(fixture, id, 'iara', [f[1]!])
    await vote(fixture, id, owner, [f[1]!])

    expect(await allYes(fixture, id)).toEqual([])
  })

})

describe('Todos toparam, confirmed', () => {
  test('confirmed: the Votos closed, none shows', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    await vote(fixture, id, 'iara', [f[1]!])
    await vote(fixture, id, owner, [f[1]!])
    await reopen(fixture, id, owner)

    await fixture.ok(confirmTonight({ session: id, film: f[1]! }), undefined, {
      owner,
    })

    expect(await allYes(fixture, id)).toEqual([])
  })
})
