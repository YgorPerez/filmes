// Trocado recente (#522): a film the Dono swapped in another recent Session
// with one of today's Presentes sinks in the Regra's order, with a film
// line, and is never the Aposta. It is never removed.
import { describe, expect, test } from 'vite-plus/test'
import {
  answerBillboard,
  recommendSession,
  type Recommendation,
  type RecommendRequest,
  type SessionRecommendation,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { engineRecommendation } from './support.ts'

const COUNT = 30

const ranked = (fixture: Fixture, request: Partial<RecommendRequest>) =>
  engineRecommendation(fixture, {
    attendees: ['iara'],
    count: COUNT,
    ...request,
  })

const position = (out: Recommendation, id: string) =>
  out.films.findIndex((f) => f.id === id)

const linesOf = (out: Recommendation, id: string) =>
  out.films.find((f) => f.id === id)?.filmLines.map((l) => l.text) ?? []

/** A Session for `attendees` whose Cartaz marks its 2nd film with `mark`;
 * returns that film. */
const swapInSession = async (
  fixture: Fixture,
  attendees: ReadonlyArray<string>,
  mark: string,
): Promise<string> => {
  const opened = JSON.parse(
    JSON.stringify(
      await fixture.ok(
        recommendSession({ attendees: [...attendees] }),
        {},
        {
          owner: attendees[0]!,
        },
      ),
    ),
  ) as SessionRecommendation
  const film = opened.films[1]!.id
  await fixture.ok(
    answerBillboard({
      session: opened.session.id,
      text: `#cartaz ${opened.session.id} v1\n2 ${film} · ${mark}\n`,
    }),
    {},
    { owner: attendees[0]! },
  )
  return film
}

describe('Trocado recente', () => {
  test('a film Trocado in a recent Session with the same Presente sinks, with the line', async () => {
    const fixture = useFixture()
    const before = await ranked(fixture, {})
    const film = await swapInSession(fixture, ['iara'], 'trocar')
    const after = await ranked(fixture, {})

    expect(position(after, film)).toBeGreaterThan(position(before, film))
    expect(linesOf(after, film)).toContain('trocado em 1 Sessão recente')
    expect(linesOf(before, film)).not.toContain('trocado em 1 Sessão recente')
  })

  test('the swap of a Já vi (`trocar: já vi`) does not count', async () => {
    const fixture = useFixture()
    const film = await swapInSession(
      fixture,
      ['iara'],
      'já vi: iara=8 · trocar: já vi',
    )
    const after = await ranked(fixture, { count: 100 })

    expect(position(after, film)).toBeGreaterThanOrEqual(0)
    expect(
      linesOf(after, film).filter((l) => l.startsWith('trocado em')),
    ).toEqual([])
  })

  test('a Session with no Presente in common is unaffected', async () => {
    const fixture = useFixture()
    const before = await ranked(fixture, { attendees: ['bruno'] })
    await swapInSession(fixture, ['iara'], 'trocar')
    const after = await ranked(fixture, { attendees: ['bruno'] })

    expect(after.films).toEqual(before.films)
  })
})
