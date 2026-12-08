// One Presente's Nota without the form (#579, map #457): `addReaction`
// creates the Feedback with the Session's film and only her reaction, or
// adds or replaces only hers in a told Session. Her reaction is a Nota as
// the form's is: the same Fato, Satisfação and Histórico de apostas.

import { Effect } from 'effect'
import { expect, test } from 'vite-plus/test'
import {
  addReaction,
  deleteSession,
  listSessions,
  openSessions,
  parseYaml,
  recommendSession,
  recordFeedback,
  recordedFeedback,
  Sqlite,
  yamlToJson,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const open = async (fixture: Fixture, attendees: string[]) => {
  const out = await fixture.ok(recommendSession({ attendees }))
  return { id: out.session.id, films: out.films.map((f) => f.id) }
}

const sessionText = (fixture: Fixture, id: string) =>
  fixture.docs.read(`sessions/${id}.md`)

const front = (fixture: Fixture, id: string) => {
  const text = sessionText(fixture, id)
  return yamlToJson(
    parseYaml(text.slice(4, text.indexOf('\n---', 4))),
  ) as Record<string, any>
}

const notas = (fixture: Fixture, id: string) =>
  fixture.ok(
    Effect.gen(function* () {
      const rows = yield* (yield* Sqlite).read((db) =>
        db.all(
          'SELECT pessoa, filme_id, nota FROM notas WHERE sessao = ? ORDER BY pessoa',
          id,
        ),
      )
      return rows.map((row) => Object.values(row))
    }),
  )

const code = async (fixture: Fixture, effect: ReturnType<typeof addReaction>) =>
  ((await fixture.run(effect)).output as { error: { code: string } }).error.code

// addReaction:
test('a Session with no Feedback gets one, with the film and only her Nota', async () => {
  const fixture = useFixture()
  const { id, films } = await open(fixture, ['dono', 'iara'])
  const film = films[1]!

  const out = await fixture.ok(
    addReaction({ session: id, person: 'iara', film, rating: 8 }),
  )

  expect(out).toMatchObject({ recorded: true, film })
  const after = front(fixture, id)
  expect(after.chosen).toBe(film)
  expect(after.feedback).toEqual({
    recorded_on: '2026-11-20',
    partial: true,
    reactions: [
      {
        person: 'iara',
        kind: 'rating',
        rating: 4,
        original_rating: '8/10',
      },
    ],
  })
  expect(await notas(fixture, id)).toEqual([['iara', film, 4]])
  expect(await fixture.ok(openSessions)).toEqual({ sessions: [] })
})

test('a told Session gets her Nota and keeps the rest byte for byte', async () => {
  const fixture = useFixture()
  const { id } = await open(fixture, ['dono', 'iara', 'teo'])
  await fixture.ok(
    recordFeedback({
      session: id,
      film: 'noite de estreia',
      ratings: ['dono=4', 'iara=2'],
      comments: ['iara=longo demais'],
    }),
  )
  const before = sessionText(fixture, id)
  const film = front(fixture, id).chosen as string

  await fixture.ok(
    addReaction({ session: id, person: 'teo', film, rating: 7 }),
    { FILMES_HOJE: '2026-11-23' },
  )

  const reactions = front(fixture, id).feedback.reactions
  expect(reactions).toEqual([
    { person: 'bruno', kind: 'rating', rating: 4 },
    {
      person: 'iara',
      kind: 'rating',
      rating: 2,
      relayed: true,
      comment: 'longo demais',
    },
    { person: 'teo', kind: 'rating', rating: 3.5, original_rating: '7/10' },
  ])
  // Only her lines were added: the night's date and the others stay.
  const after = sessionText(fixture, id)
  const removed = before.split('\n').filter((l) => !after.includes(l))
  expect(removed).toEqual([])
  expect(after).toContain('\n  recorded_on: 2026-11-20\n')
  expect(await notas(fixture, id)).toEqual([
    ['bruno', film, 4],
    ['iara', film, 2],
    ['teo', film, 3.5],
  ])
})

test('her new Nota replaces hers and keeps her comment', async () => {
  const fixture = useFixture()
  const { id } = await open(fixture, ['dono', 'iara'])
  await fixture.ok(
    recordFeedback({
      session: id,
      film: 'noite de estreia',
      ratings: ['dono=4', 'iara=2'],
      comments: ['iara=longo demais'],
    }),
  )
  const film = front(fixture, id).chosen as string

  await fixture.ok(
    addReaction({ session: id, person: 'iara', film, rating: 9 }),
  )

  expect(front(fixture, id).feedback.reactions).toEqual([
    { person: 'bruno', kind: 'rating', rating: 4 },
    {
      person: 'iara',
      kind: 'rating',
      rating: 4.5,
      original_rating: '9/10',
      comment: 'longo demais',
    },
  ])
  expect(await notas(fixture, id)).toEqual([
    ['bruno', film, 4],
    ['iara', film, 4.5],
  ])
})

test('a told Session refuses another film', async () => {
  const fixture = useFixture()
  const { id, films } = await open(fixture, ['dono', 'iara'])
  await fixture.ok(recordFeedback({ session: id, film: films[0]! }))

  expect(
    await code(
      fixture,
      addReaction({
        session: id,
        person: 'iara',
        film: films[1]!,
        rating: 8,
      }),
    ),
  ).toBe('invalid_usage')
})

test('a film the Session never showed is refused', async () => {
  const fixture = useFixture()
  const { id } = await open(fixture, ['dono', 'iara'])

  expect(
    await code(
      fixture,
      addReaction({
        session: id,
        person: 'iara',
        film: 'tt0000001',
        rating: 8,
      }),
    ),
  ).toBe('invalid_usage')
})

test('"não vi" records nothing', async () => {
  const fixture = useFixture()
  const { id, films } = await open(fixture, ['dono', 'iara'])
  const before = sessionText(fixture, id)

  const out = await fixture.ok(
    addReaction({
      session: id,
      person: 'iara',
      film: films[0]!,
      rating: 'not_seen',
    }),
  )

  expect(out).toMatchObject({ recorded: false })
  expect(sessionText(fixture, id)).toBe(before)
  expect(await notas(fixture, id)).toEqual([])
})

test('a deleted Session is closed, and a Pessoa not there is not found', async () => {
  const fixture = useFixture()
  const { id, films } = await open(fixture, ['dono', 'iara'])
  const film = films[0]!

  expect(
    await code(
      fixture,
      addReaction({ session: id, person: 'teo', film, rating: 8 }),
    ),
  ).toBe('not_found')
  await fixture.ok(deleteSession({ session: id }), undefined, {
    owner: 'bruno',
  })
  expect(
    await code(
      fixture,
      addReaction({ session: id, person: 'iara', film, rating: 8 }),
    ),
  ).toBe('closed_session')
})

test('the Satisfação of the next Session sees her Nota', async () => {
  const fixture = useFixture()
  const { id, films } = await open(fixture, ['dono', 'quim'])
  await fixture.ok(
    addReaction({ session: id, person: 'quim', film: films[0]!, rating: 10 }),
  )

  const out = await fixture.ok(
    recommendSession({ attendees: ['dono', 'quim'] }),
  )
  expect(out.satisfaction).toEqual({ quim: 1 })
})

// Contar como foi after Como foi (#1074): the form's Feedback merges.
test('Contar como foi after her Como foi merges, and her Nota stays', async () => {
  const fixture = useFixture()
  const { id, films } = await open(fixture, ['dono', 'iara', 'teo'])
  const film = films[0]!
  await fixture.ok(
    addReaction({ session: id, person: 'iara', film, rating: 8 }),
  )

  await fixture.ok(
    recordFeedback({
      session: id,
      film,
      ratings: ['dono=9/10', 'teo=6/10'],
      reports: ['iara=não gostou'],
      comments: ['iara=gostou do fim'],
    }),
    { FILMES_HOJE: '2026-11-21' },
  )

  const after = front(fixture, id)
  expect(after.feedback).toEqual({
    recorded_on: '2026-11-20',
    reactions: [
      { person: 'bruno', kind: 'rating', rating: 4.5, original_rating: '9/10' },
      {
        person: 'iara',
        kind: 'rating',
        rating: 4,
        original_rating: '8/10',
        comment: 'gostou do fim',
      },
      {
        person: 'teo',
        kind: 'rating',
        rating: 3,
        original_rating: '6/10',
        relayed: true,
      },
    ],
  })
  expect(await notas(fixture, id)).toEqual([
    ['bruno', film, 4.5],
    ['iara', film, 4],
    ['teo', film, 3],
  ])
})

test("the Dono's own Nota in the form replaces her Como foi", async () => {
  const fixture = useFixture()
  const { id, films } = await open(fixture, ['dono', 'iara'])
  const film = films[0]!
  await fixture.ok(
    addReaction({ session: id, person: 'bruno', film, rating: 3 }),
  )

  await fixture.ok(
    recordFeedback({ session: id, film, ratings: ['dono=7/10'] }),
  )

  expect(front(fixture, id).feedback.reactions).toEqual([
    { person: 'bruno', kind: 'rating', rating: 3.5, original_rating: '7/10' },
  ])
})

test('Contar como foi with another film leaves the Como foi Nota out', async () => {
  const fixture = useFixture()
  const { id, films } = await open(fixture, ['dono', 'iara'])
  await fixture.ok(
    addReaction({ session: id, person: 'iara', film: films[0]!, rating: 8 }),
  )

  await fixture.ok(
    recordFeedback({ session: id, film: films[1]!, ratings: ['dono=7/10'] }),
  )

  const after = front(fixture, id)
  expect(after.chosen).toBe(films[1])
  expect(
    after.feedback.reactions.map((r: { person: string }) => r.person),
  ).toEqual(['bruno'])
})

test('a Feedback the form told still refuses a second one', async () => {
  const fixture = useFixture()
  const { id, films } = await open(fixture, ['dono', 'iara'])
  await fixture.ok(recordFeedback({ session: id, film: films[0]! }))
  await fixture.ok(
    addReaction({ session: id, person: 'iara', film: films[0]!, rating: 8 }),
  )

  const out = await fixture.run(
    recordFeedback({ session: id, film: films[0]! }),
  )
  expect((out.output as { error: { code: string } }).error.code).toBe(
    'closed_session',
  )
})

test('the told Feedback says when only Como foi wrote it (#1074)', async () => {
  const fixture = useFixture()
  const { id, films } = await open(fixture, ['dono', 'iara'])
  const film = films[0]!
  await fixture.ok(
    addReaction({ session: id, person: 'iara', film, rating: 8 }),
  )

  expect(await fixture.ok(recordedFeedback(id))).toEqual({
    session: id,
    chosen: film,
    partial: true,
    reactions: [{ person: 'iara', rating: 8, report: null, comment: null }],
  })

  await fixture.ok(
    recordFeedback({ session: id, film, ratings: ['dono=7/10'] }),
  )
  expect(await fixture.ok(recordedFeedback(id))).not.toHaveProperty('partial')
})

test('the Session list says a Feedback only Como foi wrote (#1076)', async () => {
  const fixture = useFixture()
  const { id, films } = await open(fixture, ['dono', 'iara'])
  const film = films[0]!
  const listed = async () =>
    (await fixture.ok(listSessions)).sessions.find((s) => s.id === id)
  await fixture.ok(
    addReaction({ session: id, person: 'iara', film, rating: 8 }),
  )
  expect(await listed()).toMatchObject({ open: false, partial: true })

  await fixture.ok(
    recordFeedback({ session: id, film, ratings: ['dono=7/10'] }),
  )
  expect(await listed()).not.toHaveProperty('partial')
})
