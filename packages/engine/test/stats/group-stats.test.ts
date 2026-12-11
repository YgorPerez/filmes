// Group stats (#612, map #586): over the Sessions (not deleted) whose
// Presentes include every Pessoa asked, what the group did together: how
// many Sessions, the Filmes escolhidos, who Puxou a escolha, the films
// most Trocado and the Climas and Restrições asked most.

import { expect, test } from 'vite-plus/test'
import {
  answerBillboard,
  castVotes,
  deleteSession,
  groupStats,
  parseYaml,
  recommendSession,
  recordFeedback,
  stringifyYaml,
  type SessionRecommendation,
  type YamlValue,
} from '../../src/index.ts'
import { doc, useFixture, type Fixture } from '../fixture.ts'

const AS_BRUNO = { owner: 'bruno' }

const open = (
  fixture: Fixture,
  attendees: string[],
  extra: { moods?: string[]; maxDuration?: number } = {},
): Promise<SessionRecommendation> =>
  fixture.ok(recommendSession({ attendees, ...extra }), undefined, AS_BRUNO)

/** Gives `person`'s first Voto in `session` the Ordem a submission of
 * before #1529 opened with: no Voto carries one any more. */
const legacyRanking = (
  fixture: Fixture,
  session: string,
  person: string,
  ranking: ReadonlyArray<string>,
) => {
  const file = doc('sessions', `${session}.md`)
  const text = fixture.docs.read(file)
  const end = text.indexOf('\n---', 4)
  const front = parseYaml(text.slice(4, end)) as Map<string, YamlValue>
  const votes = front.get('votes') as ReadonlyArray<Map<string, YamlValue>>
  const first = votes.find((vote) => vote.get('person') === person)!
  first.set('replaces', true)
  first.set('ranking', [...ranking])
  fixture.docs.write(
    file,
    `---\n${stringifyYaml(front).trimEnd()}${text.slice(end)}`,
  )
}

/** The film of `session` that `person` likes more than everyone else does,
 * by the utilities the Recomendação gave. */
const favouriteOf = (session: SessionRecommendation, person: string) => {
  const film = session.films.find((f) => {
    const mine = f.utility[person]
    return (
      typeof mine === 'number' &&
      Object.entries(f.utility).every(
        ([other, theirs]) => other === person || (theirs ?? -1) < mine,
      )
    )
  })
  if (film === undefined) throw new Error(`no film favours ${person}`)
  return film.id
}

/** Two Sessions of Bruno and Iara (one with Teo) told, one deleted, and
 * one of Bruno and Teo alone. */
const history = async (fixture: Fixture) => {
  const first = await open(fixture, ['bruno', 'iara'], { moods: ['leve'] })
  const second = await open(fixture, ['bruno', 'iara', 'teo'], {
    moods: ['leve'],
    maxDuration: 120,
  })
  const f = first.films.map((film) => film.id)
  const pulled = favouriteOf(second, 'bruno')
  const swapped = second.films
    .map((film) => film.id)
    .find((id) => id !== pulled && id !== f[3] && id !== f[0] && f.includes(id))
  if (swapped === undefined) throw new Error('no film in both Sessions')
  // 1: Iara's Ordem, of before #1529, puts the chosen film first; she says
  // no to another.
  await fixture.ok(
    castVotes({
      session: first.session.id,
      person: 'iara',
      version: 1,
      votes: [
        { film: f[3]!, vote: 'yes' },
        { film: f[0]!, vote: 'yes' },
        { film: swapped, vote: 'no' },
      ],
    }),
  )
  legacyRanking(fixture, first.session.id, 'iara', [f[3]!, f[0]!])
  await fixture.ok(
    recommendSession({
      session: first.session.id,
      attendees: ['bruno', 'iara'],
      keep: [[f[3]!, f[0]!].join(',')],
    }),
    undefined,
    AS_BRUNO,
  )
  await fixture.ok(
    recordFeedback({
      session: first.session.id,
      film: f[3]!,
      ratings: ['bruno=4', 'iara=4.5'],
    }),
    undefined,
    AS_BRUNO,
  )
  // 2: no Ordem, so the highest utility pulls; Teo says no to the same film.
  await fixture.ok(
    castVotes({
      session: second.session.id,
      person: 'teo',
      version: 1,
      votes: [{ film: swapped, vote: 'no' }],
    }),
  )
  await fixture.ok(
    recordFeedback({ session: second.session.id, film: pulled }),
    undefined,
    AS_BRUNO,
  )
  // 3: deleted, it is out.
  const third = await open(fixture, ['bruno', 'iara'])
  await fixture.ok(
    deleteSession({ session: third.session.id }),
    undefined,
    AS_BRUNO,
  )
  // 4: Iara is not there.
  await open(fixture, ['bruno', 'teo'])
  return { first, second, chosen: [f[3]!, pulled], swapped }
}

// groupStats:
test('counts the Sessions every Pessoa asked was in, and the films chosen', async () => {
  const fixture = useFixture()
  const { first, second, chosen } = await history(fixture)

  const stats = await fixture.ok(
    groupStats({ people: ['bruno', 'iara'] }),
    undefined,
    AS_BRUNO,
  )

  expect(stats.sessions).toBe(2)
  expect(stats.withFeedback).toBe(2)
  expect(stats.versionsPerSession).toBe(1.5)
  expect(
    stats.chosen.map(({ session, film, reactions }) => ({
      session,
      film,
      reactions,
    })),
  ).toEqual([
    { session: second.session.id, film: chosen[1], reactions: [] },
    {
      session: first.session.id,
      film: chosen[0],
      reactions: [
        { person: 'bruno', rating: 8, reaction: null },
        { person: 'iara', rating: 9, reaction: null },
      ],
    },
  ])
})

test('Puxou a escolha: an Ordem with the chosen film first, else the highest utility', async () => {
  const fixture = useFixture()
  const { first, second } = await history(fixture)

  const stats = await fixture.ok(
    groupStats({ people: ['iara', 'bruno'] }),
    undefined,
    AS_BRUNO,
  )

  expect(
    Object.fromEntries(stats.chosen.map((c) => [c.session, c.pickedBy])),
  ).toEqual({ [first.session.id]: ['iara'], [second.session.id]: ['bruno'] })
  expect(stats.pickedBy).toEqual([
    { name: 'bruno', count: 1 },
    { name: 'iara', count: 1 },
  ])
})

test('the films most Trocado, with whom, and the Climas and Restrições asked', async () => {
  const fixture = useFixture()
  const { swapped } = await history(fixture)

  const stats = await fixture.ok(
    groupStats({ people: ['bruno', 'iara'] }),
    undefined,
    AS_BRUNO,
  )

  expect(stats.mostSwapped[0]).toMatchObject({
    film: swapped,
    count: 2,
    by: [
      { name: 'iara', count: 1 },
      { name: 'teo', count: 1 },
    ],
  })
  expect(stats.moods).toEqual([{ name: 'leve', count: 2 }])
  expect(stats.constraints).toEqual([{ name: 'até 2h', count: 1 }])
})

test('a Já vi of the Cartaz is no Trocado, its own trocar: já vi either (#969)', async () => {
  const fixture = useFixture()
  const session = await open(fixture, ['bruno', 'iara', 'teo'])
  const id = session.session.id
  const [, seen, swapped] = session.films.map((film) => film.id)
  await fixture.ok(
    answerBillboard({
      session: id,
      text: `#cartaz ${id} v1
2 ${seen!} · já vi: iara=7 · trocar: já vi
3 ${swapped!} · trocar
`,
    }),
    undefined,
    AS_BRUNO,
  )

  const stats = await fixture.ok(
    groupStats({ people: ['bruno', 'iara', 'teo'] }),
    undefined,
    AS_BRUNO,
  )

  expect(stats.mostSwapped).toEqual([
    expect.objectContaining({
      film: swapped,
      count: 1,
      by: [{ name: 'bruno', count: 1 }],
    }),
  ])
})

test('a Pessoa who is not a Dono sees only the Sessions she was in', async () => {
  const fixture = useFixture()
  await history(fixture)

  const asTeo = await fixture.ok(groupStats({ people: ['bruno'] }), undefined, {
    owner: 'teo',
  })
  const asVera = await fixture.ok(
    groupStats({ people: ['bruno'] }),
    undefined,
    { owner: 'vera' },
  )

  expect(asTeo.sessions).toBe(2)
  expect(asVera.sessions).toBe(3)
})

test('a year keeps only its Sessions', async () => {
  const fixture = useFixture()
  await history(fixture)

  const of = (year: number) =>
    fixture.ok(
      groupStats({ people: ['bruno', 'iara'], period: { year } }),
      undefined,
      AS_BRUNO,
    )

  expect((await of(2026)).sessions).toBe(2)
  expect((await of(2025)).sessions).toBe(0)
})
