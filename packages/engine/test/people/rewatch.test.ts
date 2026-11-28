// Já vi, mas reveria (#401): on the Cartaz and in the swipe's film sheet, a
// Presente says she saw the film and would watch it again. It records a Já
// visto with no Nota plus the Declarado "já vi, mas reveria", which takes
// the Já visto's weight off that film and adds nothing in favour: the film
// stays on the list, also with "Só filmes que ninguém viu", and is no
// failure in the Histórico de apostas.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  answerBillboard,
  billboardText,
  castVotes,
  decidePairwise,
  pairwiseAnswers,
  parseYaml,
  personView,
  recommend,
  recommendSession,
  REWATCH_TEXT,
  yamlToJson,
  type BillboardReply,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const front = (fixture: Fixture, id: string) => {
  const text = readFileSync(join(fixture.data, 'sessions', `${id}.md`), 'utf8')
  return yamlToJson(
    parseYaml(text.slice(4, text.indexOf('\n---', 4))),
  ) as Record<string, any>
}

const open = async (fixture: Fixture) => {
  const out = await fixture.ok(
    recommendSession({ attendees: ['dono', 'iara'] }),
  )
  return { id: out.session.id, f: out.films.map((film) => film.id) }
}

const answer = async (fixture: Fixture, session: string, text: string) =>
  JSON.parse(
    JSON.stringify(await fixture.ok(answerBillboard({ session, text }))),
  ) as BillboardReply

const fromSession = (id: string) => (item: { source: string }) =>
  item.source.includes(id)

/** The Dono's Evidence lines on `film` in a Recomendação of every film. */
const brunoOn = async (fixture: Fixture, film: string, unseen = false) => {
  const out = await fixture.ok(
    recommend({ attendees: ['dono'], count: 500, unseen }),
  )
  const found = out.films.find((f) => f.id === film)
  return found && (found.evidence['bruno'] ?? []).map((e) => e.text)
}

describe('já vi, mas reveria', () => {
  test('on the Cartaz it records the Já visto and the Declarado, and the film stays', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    const film = f[1]!
    const before = await brunoOn(fixture, film)

    const reply = await answer(
      fixture,
      id,
      `#cartaz ${id} v1\n2 ${film} · reveria: dono\n`,
    )

    expect(reply.rewatch).toEqual([
      expect.objectContaining({ person: 'bruno', film, new: true }),
    ])
    expect(reply.seen).toEqual([])
    expect(reply.dropped).toEqual([])
    expect(reply.regenerate).toBe(false)
    expect(reply.keep).toEqual(f)
    // No Nota: nothing for the Histórico de apostas.
    expect(front(fixture, id).bet_marks).toBeUndefined()

    const bruno = await fixture.ok(personView('bruno'))
    expect(bruno.seen.filter(fromSession(id))).toEqual([
      expect.objectContaining({ film, rating: null }),
    ])
    expect(bruno.stated.filter(fromSession(id))).toEqual([
      expect.objectContaining({
        target: film,
        text: REWATCH_TEXT,
        reaction: null,
        specific: true,
      }),
    ])

    // The Já visto weighs nothing against it and the Declarado nothing in
    // favour: her Evidence on the film is what it was. The film passes "Só
    // filmes que ninguém viu".
    expect(await brunoOn(fixture, film)).toEqual(before)
    expect(await brunoOn(fixture, film, true)).toBeDefined()
    // The Session's redo keeps it among what may stay.
    const redone = await fixture.ok(
      recommendSession({ session: id, attendees: ['dono', 'iara'], keep: f }),
    )
    expect(redone.films.map((x) => x.id)).toEqual(f)
    expect(redone.dropped).toEqual([])

    // Pasting again adds nothing.
    const again = await answer(
      fixture,
      id,
      `#cartaz ${id} v1\n2 ${film} · reveria: dono\n`,
    )
    expect(again.rewatch).toEqual([
      expect.objectContaining({ person: 'bruno', film, new: false }),
    ])
    expect(await fixture.ok(personView('bruno'))).toEqual(bruno)
  })

  test('a Já vi on the Cartaz still weighs against and takes the film out', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)

    const reply = await answer(
      fixture,
      id,
      `#cartaz ${id} v1\n2 ${f[1]} · já vi: dono\n`,
    )

    expect(reply.dropped).toEqual([
      expect.objectContaining({ id: f[1], cause: 'seen' }),
    ])
    expect(await brunoOn(fixture, f[1]!)).toContain('já viu')
    expect(await brunoOn(fixture, f[1]!, true)).toBeUndefined()
  })

  test('one Pessoa in the Já vi and the reveria of a film is invalid', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)

    const outcome = await fixture.run(
      answerBillboard({
        session: id,
        text: `#cartaz ${id} v1\n2 ${f[1]} · já vi: dono · reveria: dono, iara\n`,
      }),
    )

    expect(outcome.exitCode).toBe(2)
    expect(outcome.output).toEqual({
      error: {
        code: 'invalid_usage',
        message: `bruno está no Já vi e no reveria do filme 2 ${f[1]}`,
      },
    })
  })

  test('in the film sheet a guest’s reveria waits for the Dono, and her Voto still counts', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    const before = await fixture.ok(personView('iara'))

    const out = await fixture.ok(
      castVotes({
        session: id,
        person: 'iara',
        version: 1,
        votes: [{ film: f[2]!, vote: 'yes' }],
        rewatch: [f[2]!],
      }),
    )

    expect(out.dropped).toEqual([])
    expect(out.keep).toEqual(f)
    expect(await fixture.ok(personView('iara'))).toEqual(before)
    expect(
      front(fixture, id).votes.map((v: { film: string }) => v.film),
    ).toEqual([f[2]])
    expect(await fixture.ok(pairwiseAnswers(id))).toEqual([
      expect.objectContaining({
        person: 'iara',
        seen: [
          { film: expect.objectContaining({ id: f[2] }), reaction: 'rewatch' },
        ],
      }),
    ])

    await fixture.ok(
      decidePairwise({ session: id, person: 'iara', record: true }),
    )
    const iara = await fixture.ok(personView('iara'))
    expect(iara.seen.filter(fromSession(id))).toEqual([
      expect.objectContaining({ film: f[2], rating: null }),
    ])
    expect(iara.stated.filter(fromSession(id))).toEqual([
      expect.objectContaining({ target: f[2], text: REWATCH_TEXT }),
    ])
    const redone = await fixture.ok(
      recommendSession({ session: id, attendees: ['dono', 'iara'] }),
    )
    expect(redone.films.map((x) => x.id)).toContain(f[2])
  })

  test('the Dono’s reveria lands in her file at once; a vi on the same film wins', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    const owner = String(front(fixture, id).owner)

    const out = await fixture.ok(
      castVotes({
        session: id,
        person: owner,
        version: 1,
        votes: [],
        seen: [{ film: f[0]!, reaction: 'like' }],
        rewatch: [f[0]!, f[3]!],
      }),
    )

    expect(out.dropped).toEqual([
      expect.objectContaining({ id: f[0], cause: 'seen' }),
    ])
    const bruno = await fixture.ok(personView(owner))
    expect(
      bruno.stated.filter(fromSession(id)).map((s) => [s.target, s.text]),
    ).toEqual([
      [f[0], 'vi e gostei'],
      [f[3], REWATCH_TEXT],
    ])
    expect(await fixture.ok(pairwiseAnswers(id))).toEqual([])
  })
})

describe('the Cartaz text of a reveria', () => {
  const film = (rewatch: string[], seen: string[] = []) => ({
    position: 1,
    id: 'tt9000104',
    seen,
    rewatch,
    swap: false,
    stars: 0,
    comment: '',
  })
  const text = (attendees: string[], ...films: ReturnType<typeof film>[]) =>
    billboardText({
      session: 's',
      version: 2,
      attendees,
      addition: '',
      films,
    })

  test('names each Presente in order, or todos', () => {
    expect(text(['dono', 'iara'], film(['iara']))).toBe(
      '#cartaz s v2\n1 tt9000104 · reveria: iara\n',
    )
    expect(text(['dono', 'iara'], film(['iara', 'dono']))).toBe(
      '#cartaz s v2\n1 tt9000104 · reveria: todos\n',
    )
    expect(text(['dono'], film(['dono']))).toBe(
      '#cartaz s v2\n1 tt9000104 · reveria: dono\n',
    )
  })

  test('a Pessoa in the Já vi is left out of it', () => {
    expect(text(['dono', 'iara'], film(['dono', 'iara'], ['dono']))).toBe(
      '#cartaz s v2\n1 tt9000104 · já vi: dono · reveria: iara\n',
    )
  })
})
