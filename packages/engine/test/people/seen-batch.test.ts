// Já vi em lote (#542): many Já vistos of one Pessoa in one commit, and
// the Quem já viu? list of a Session, the Candidates most likely to reach
// it for each Presente with fewer Notas than `[rating_percentile]
// min_ratings`.
import type { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  personView,
  recommend,
  recommendSession,
  recordFeedback,
  recordSeenBatch,
  seenCheck,
  type EngineServices,
  type Run,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { weightsWith } from '../recommendation/support.ts'

const IARA = { name: 'Iara', email: 'iara@example.org' }

const errorOf = async <A, E>(
  fixture: Fixture,
  effect: Effect.Effect<A, E, EngineServices | Run>,
) => {
  const outcome = await fixture.run(effect)
  if (outcome.exitCode === 0) throw new Error('expected an error')
  return outcome.output.error
}

describe('recordSeenBatch', () => {
  test('20 films in one call are 20 Já vistos in one commit, and unseen removes them', async () => {
    const fixture = useFixture()
    const changes = fixture.trackChanges()
    const before = await fixture.ok(
      recommend({ attendees: ['teo'], count: 40, unseen: true }),
    )
    const films = before.films.slice(0, 20).map((f) => f.id)
    expect(films).toHaveLength(20)

    const result = await fixture.ok(
      recordSeenBatch({
        person: 'teo',
        films: films.map((film, i) =>
          i === 0 ? { film, rating: 8 } : { film },
        ),
        author: IARA,
      }),
    )

    expect(result).toEqual({ person: 'teo', added: 20 })
    expect(changes()).toEqual([
      {
        author: 'Iara <iara@example.org>',
        message: 'pessoa visto em lote teo: 20',
      },
    ])
    const view = await fixture.ok(personView('teo'))
    const seen = view.seen.filter((s) => films.includes(s.film))
    expect(seen).toHaveLength(20)
    expect(new Set(seen.map((s) => [s.source, s.date].join('|')))).toEqual(
      new Set(['Quem já viu?|2026-11-20']),
    )
    // A Nota of 1 to 10 goes on the scale of 5; the others have none.
    expect(seen.find((s) => s.film === films[0])?.rating).toBe(4)
    expect(seen.filter((s) => s.rating === null)).toHaveLength(19)
    const after = await fixture.ok(
      recommend({ attendees: ['teo'], count: 40, unseen: true }),
    )
    expect(after.films.map((f) => f.id)).not.toContain(films[0])
    expect(
      after.films.map((f) => f.id).filter((id) => films.includes(id)),
    ).toEqual([])
  })

  test('a film already seen is not new again', async () => {
    const fixture = useFixture()
    const films = [{ film: 'tt9000601' }, { film: 'tt9000602' }]
    await fixture.ok(
      recordSeenBatch({ person: 'teo', films: films.slice(0, 1) }),
    )

    const result = await fixture.ok(recordSeenBatch({ person: 'teo', films }))

    expect(result.added).toBe(1)
  })

  test('an empty list, a film that is not tt... or a Nota off the scale refuse them all', async () => {
    const fixture = useFixture()

    expect(
      await errorOf(fixture, recordSeenBatch({ person: 'teo', films: [] })),
    ).toMatchObject({ code: 'invalid_usage' })
    expect(
      await errorOf(
        fixture,
        recordSeenBatch({
          person: 'teo',
          films: [{ film: 'tt9000601' }, { film: 'Q9000018' }],
        }),
      ),
    ).toMatchObject({ code: 'invalid_usage' })
    expect(
      await errorOf(
        fixture,
        recordSeenBatch({
          person: 'teo',
          films: [{ film: 'tt9000601', rating: 11 }],
        }),
      ),
    ).toMatchObject({ code: 'invalid_usage' })
    const view = await fixture.ok(personView('teo'))
    expect(view.seen.map((s) => s.film)).not.toContain('tt9000601')
  })
})

describe('seenCheck', () => {
  // Bruno has 11 Notas: with a minimum of 10 he has his own scale, and Teo,
  // with none, is below it.
  const own = (fixture: Fixture) =>
    weightsWith(fixture, 'min_ratings = 20', 'min_ratings = 10')

  const open = async (fixture: Fixture) =>
    fixture.ok(
      recommendSession({ attendees: ['dono', 'teo'], count: 3 }),
      own(fixture),
      { owner: 'bruno' },
    )

  test('lists the top of the Regra for each Presente below the Nota minimum', async () => {
    const fixture = useFixture()
    const opened = await open(fixture)
    const ranked = await fixture.ok(
      // As the Session asks: no film a Presente saw (#996).
      recommend({ attendees: ['dono', 'teo'], count: 30, unseen: true }),
      own(fixture),
      { owner: 'bruno' },
    )

    const check = await fixture.ok(seenCheck(opened.session.id), own(fixture))

    expect(check.session).toBe(opened.session.id)
    expect(check.people.map((p) => [p.person, p.name])).toEqual([
      ['teo', 'Teo'],
    ])
    const [teo] = check.people
    expect(teo!.films.length).toBeLessThanOrEqual(30)
    expect(teo!.films.map((f) => f.id)).toEqual(
      ranked.films.slice(0, 30).map((f) => f.id),
    )
    expect(teo!.films[0]).toMatchObject({
      id: ranked.films[0]!.id,
      title: ranked.films[0]!.title,
      year: ranked.films[0]!.year,
    })
  })

  test('leaves out what she has already seen', async () => {
    const fixture = useFixture()
    const opened = await open(fixture)
    const first = await fixture.ok(seenCheck(opened.session.id), own(fixture))
    const listed = first.people[0]!.films.map((f) => f.id)

    await fixture.ok(
      recordSeenBatch({
        person: 'teo',
        films: listed.slice(0, 2).map((film) => ({ film })),
      }),
    )
    const again = await fixture.ok(seenCheck(opened.session.id), own(fixture))

    const ids = again.people[0]!.films.map((f) => f.id)
    expect(ids).not.toContain(listed[0])
    expect(ids).not.toContain(listed[1])
    expect(ids).toContain(listed[2])
  })

  test('nobody is listed in a Session with Feedback', async () => {
    const fixture = useFixture()
    const opened = await open(fixture)
    await fixture.ok(
      recordFeedback({ session: opened.session.id, film: null }),
      {},
      { owner: 'bruno' },
    )

    const check = await fixture.ok(seenCheck(opened.session.id), own(fixture))

    expect(check.people).toEqual([])
  })
})
