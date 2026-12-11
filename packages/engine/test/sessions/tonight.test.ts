// Hoje é este (#398): once every Presente has voted, the Cartaz suggests the
// first film of the group order with its Motivo; before that, only a Dono
// who asks sees it (`waiting`), from the Votos so far or, with none, the
// current order. A Dono among the Presentes confirms it, which records it
// in the Session and closes the Votos.

import { describe, expect, test } from 'vite-plus/test'
import {
  billboardModel,
  castVotes,
  confirmTonight,
  listSessions,
  recommendSession,
  sessionTonight,
  type CastVotes,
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

const vote = (
  fixture: Fixture,
  session: string,
  person: string,
  order: ReadonlyArray<string>,
  no: ReadonlyArray<string> = [],
): Promise<CastVotes> =>
  fixture.ok(
    castVotes({
      session,
      person,
      version: 1,
      votes: [
        ...order.map((film) => ({ film, vote: 'yes' as const })),
        ...no.map((film) => ({ film, vote: 'no' as const })),
      ],
    }),
  )

const redo = (fixture: Fixture, session: string, keep: readonly string[]) =>
  fixture.ok(
    recommendSession({
      session,
      attendees: ['dono', 'iara'],
      keep: [keep.join(',')],
    }),
  )

describe('Hoje é este', () => {
  test('before any Voto, the suggestion is the current order’s first film', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)

    const model = await fixture.ok(billboardModel({ session: id }))
    expect(await fixture.ok(sessionTonight(id))).toEqual({
      film: f[0],
      title: model.films[0]!.title,
      confirmed: false,
      waiting: [owner, 'iara'],
      allYes: [],
    })
    expect(model.tonight).toMatchObject({
      film: f[0],
      confirmed: false,
      waiting: [owner, 'iara'],
    })
  })

  test('with Votos so far, the film with the most yes waits for the others; a tie by the screen (#1529)', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)

    await vote(fixture, id, 'iara', [f[2]!, f[0]!])

    expect(await fixture.ok(sessionTonight(id))).toEqual({
      film: f[0],
      title: expect.any(String),
      confirmed: false,
      waiting: [owner],
      allYes: [],
    })
  })

  test('a film nobody voted yes to is never the suggestion (#1075)', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    // The first film of the screen has no Voto.
    await vote(fixture, id, 'iara', [f[2]!])

    expect((await fixture.ok(sessionTonight(id)))?.film).toBe(f[2])
  })

  test('a film everyone said yes to is the match: tonight’s film, confirmed by the Votos (#1511)', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    await vote(fixture, id, 'iara', [f[3]!, f[1]!])
    const out = await vote(fixture, id, owner, [f[2]!, f[3]!])

    // f[2] and f[1] have one yes each, f[0] none: f[3] has everyone's.
    expect(out.match?.film).toBe(f[3])
    expect(await fixture.ok(sessionTonight(id))).toMatchObject({
      film: f[3],
      confirmed: true,
      match: true,
      allYes: [],
    })
  })

  test('with Votos and no yes left on the screen, there is no suggestion', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    await vote(fixture, id, 'iara', [], [f[0]!])

    expect(await fixture.ok(sessionTonight(id))).toBeNull()
  })

  test('once everyone voted, the film with the most yes, with its Motivo', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    const [a, b, c, d, e] = f as [string, string, string, string, string]
    await vote(fixture, id, 'iara', [c, a, b, d])
    // A shared yes would be the match (#1511): the Dono only swaps e.
    const out = await vote(fixture, id, owner, [], [e])
    await redo(fixture, id, out.keep)

    // No Ordem moves the films (#1529): a, b, c and d tie, and a is first.
    const model = await fixture.ok(billboardModel({ session: id }))
    const section = model.sections.find((s) => s.films.includes(a))!
    expect(model.films[0]!.id).toBe(a)
    expect(model.tonight).toEqual({
      film: a,
      title: model.films[0]!.title,
      reason: section.kind === 'other' ? null : section.title,
      confirmed: false,
      waiting: [],
      allYes: [],
    })
  })

  test('off the films shown, it keeps the screen’s title and has no Motivo', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    await vote(fixture, id, 'iara', f.slice(0, 4))
    await vote(fixture, id, owner, [], [f[4]!])
    const { title } = (await fixture.ok(sessionTonight(id)))!

    const model = await fixture.ok(
      billboardModel({ session: id, shown: [f[1]!] }),
    )
    expect(model.tonight).toEqual({
      film: f[0],
      title,
      reason: null,
      confirmed: false,
      waiting: [],
      allYes: [],
    })
  })

  test('the Motivo names only whoever looks', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    await vote(fixture, id, 'iara', f)
    await vote(fixture, id, owner, f)

    const iaras = await fixture.ok(
      billboardModel({ session: id, viewers: ['iara'] }),
      undefined,
      { owner: 'iara' },
    )
    const everyones = await fixture.ok(billboardModel({ session: id }))
    // Iara's own sheet says why she would like it, never that the Dono does.
    expect(everyones.tonight?.reason).toBe(
      'Porque você e Iara gostam de Rui Tavares',
    )
    expect(iaras.tonight).toMatchObject({
      film: everyones.tonight?.film,
      reason: 'Porque você gosta de Rui Tavares',
    })
  })

  test('a Dono among the Presentes confirms it, and the Votos close', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    await vote(fixture, id, 'iara', f)

    const confirmed = await fixture.ok(
      confirmTonight({ session: id, film: f[1]! }),
      undefined,
      { owner },
    )

    expect(confirmed).toMatchObject({ film: f[1], session: { id } })
    expect(await fixture.ok(sessionTonight(id))).toMatchObject({
      film: f[1],
      confirmed: true,
      waiting: [owner],
    })
    const { sessions } = await fixture.ok(listSessions)
    expect(sessions.find((s) => s.id === id)).toMatchObject({
      open: true,
      tonight: f[1],
    })
    const refused = await fixture.run(
      castVotes({
        session: id,
        person: owner,
        version: 1,
        votes: [{ film: f[0]!, vote: 'yes' }],
      }),
    )
    expect(refused.output).toMatchObject({
      error: { code: 'closed_session', reason: 'votes_closed' },
    })
  })

  test('a redo keeps the confirmed film', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    await vote(fixture, id, 'iara', f)
    await fixture.ok(confirmTonight({ session: id, film: f[2]! }), undefined, {
      owner,
    })

    await redo(fixture, id, f.slice(1))

    expect(await fixture.ok(sessionTonight(id))).toMatchObject({
      film: f[2],
      confirmed: true,
    })
  })

  test('only a Dono among the Presentes confirms', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)

    for (const owner of ['iara', undefined]) {
      const refused = await fixture.run(
        confirmTonight({ session: id, film: f[0]! }),
        undefined,
        owner === undefined ? {} : { owner },
      )
      expect(refused.output).toMatchObject({
        error: { code: 'invalid_usage', reason: 'not_attending' },
      })
    }
    expect(await fixture.ok(sessionTonight(id))).toMatchObject({
      confirmed: false,
    })
  })

  test('a film a no took out cannot be confirmed', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await open(fixture)
    await vote(fixture, id, 'iara', [f[1]!], [f[0]!])

    const refused = await fixture.run(
      confirmTonight({ session: id, film: f[0]! }),
      undefined,
      { owner },
    )

    expect(refused.output).toMatchObject({ error: { code: 'invalid_usage' } })
    expect(await fixture.ok(sessionTonight(id))).toMatchObject({
      film: f[1],
      confirmed: false,
    })
  })
})
