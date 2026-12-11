// Each não saved at once, and its Desfazer (#1586): a single não is her
// Trocado and redoes the Session; `undoNo` takes it back, and the film is
// back for the next version.

import { describe, expect, test } from 'vite-plus/test'
import {
  castVotes,
  latestVotes,
  nextDeck,
  parseYaml,
  readSession,
  recommendSession,
  undoNo,
  yamlToJson,
  type SessionRecommendation,
} from '../../src/index.ts'
import { doc, useFixture, type Fixture } from '../fixture.ts'

const open = async (fixture: Fixture) => {
  const out = await fixture.ok(
    recommendSession({ attendees: ['dono', 'iara'] }),
  )
  return { id: out.session.id, f: out.films.map((film) => film.id) }
}

const front = (fixture: Fixture, id: string) => {
  const text = fixture.docs.read(doc('sessions', `${id}.md`))
  return yamlToJson(
    parseYaml(text.slice(4, text.indexOf('\n---', 4))),
  ) as Record<string, any>
}

const no = (fixture: Fixture, id: string, person: string, film: string) =>
  fixture.ok(
    castVotes({
      session: id,
      person,
      version: 1,
      votes: [{ film, vote: 'no' }],
    }),
  )

const redo = async (
  fixture: Fixture,
  session: string,
  keep: readonly string[],
  bringBack: readonly string[] = [],
) =>
  JSON.parse(
    JSON.stringify(
      await fixture.ok(
        recommendSession({
          session,
          attendees: ['dono', 'iara'],
          keep: [keep.join(',')],
          ...(bringBack.length > 0 && { bringBack: [...bringBack] }),
        }),
      ),
    ),
  ) as SessionRecommendation

const ids = (out: SessionRecommendation) => out.films.map((film) => film.id)

describe('a single não (#1586)', () => {
  test('is her Trocado at once, and the next version goes on without it', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)

    const cast = await no(fixture, id, 'iara', f[1]!)

    expect(cast.regenerate).toBe(true)
    expect(cast.turnDone).toBe(false)
    expect(front(fixture, id).swapped).toEqual([f[1]])
    const next = await redo(fixture, id, cast.keep)
    expect(ids(next)).not.toContain(f[1])
    expect(ids(next)).toHaveLength(f.length)
  })
})

describe('undoNo (#1586)', () => {
  test('before the redo: the Trocado goes, and the film stays on the screen', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    await no(fixture, id, 'iara', f[1]!)

    const out = await fixture.ok(
      undoNo({ session: id, person: 'iara', film: f[1]! }),
    )

    expect(out.regenerate).toBe(false)
    expect(out.bringBack).toEqual([])
    expect(out.replacements).toEqual([])
    expect(out.keep).toEqual(f)
    expect(front(fixture, id).swapped ?? []).toEqual([])
    const { frontmatter } = await fixture.ok(readSession(id))
    expect(latestVotes(frontmatter, 'iara').has(f[1]!)).toBe(false)
    // She is dealt it again.
    expect(nextDeck(frontmatter, 'iara').map((film) => film.id)).toContain(
      f[1],
    )
  })

  test('after the redo: the Trocado goes, and the next version brings the film back', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    const cast = await no(fixture, id, 'iara', f[1]!)
    const second = await redo(fixture, id, cast.keep)

    const out = await fixture.ok(
      undoNo({ session: id, person: 'iara', film: f[1]! }),
    )

    expect(out.currentVersion).toBe(2)
    expect(out.regenerate).toBe(true)
    expect(out.bringBack).toEqual([f[1]])
    expect(out.keep).toEqual(ids(second))
    // The film the redo put in its place.
    expect(out.replacements).toEqual(ids(second).filter((x) => !f.includes(x)))
    expect(out.replacements).toHaveLength(1)
    const stored = front(fixture, id)
    expect(stored.versions[0].swapped ?? []).toEqual([])
    expect(stored.versions[0].votes ?? []).toEqual([])
    const third = await redo(fixture, id, out.keep, out.bringBack)
    expect(ids(third)).toEqual([...ids(second), f[1]])
  })

  test('another Presente’s não still takes the film out', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    const other = (front(fixture, id).attendees as string[]).find(
      (p) => p !== 'iara',
    )!
    await no(fixture, id, 'iara', f[1]!)
    await no(fixture, id, other, f[1]!)

    const out = await fixture.ok(
      undoNo({ session: id, person: 'iara', film: f[1]! }),
    )

    expect(out.regenerate).toBe(false)
    expect(out.keep).not.toContain(f[1])
    expect(front(fixture, id).swapped).toEqual([f[1]])
  })

  test('only a não is taken back', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    await fixture.ok(
      castVotes({
        session: id,
        person: 'iara',
        version: 1,
        votes: [{ film: f[0]!, vote: 'yes' }],
      }),
    )

    const refused = await fixture.run(
      undoNo({ session: id, person: 'iara', film: f[0]! }),
    )

    expect(refused.exitCode).not.toBe(0)
    expect(refused.output).toMatchObject({
      error: { code: 'invalid_usage', reason: 'not_a_no' },
    })
  })
})
