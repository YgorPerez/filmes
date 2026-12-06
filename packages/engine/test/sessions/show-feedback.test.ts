// A Sessão of Séries de TV starts a show together (#523): its Feedback
// marks the episodes watched that night for every Presente, with the
// Sessão as their Fonte, from the episode after the furthest one all of
// them share up to the one they stopped at. The reaction stays the
// Sessão's (Satisfação, Histórico de apostas) and becomes the rating of
// that last episode, never a Nota of the show.

import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  feedbackEpisodes,
  markEpisodes,
  progress,
  recommendSession,
  recordedFeedback,
  recordFeedback,
  Sqlite,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

// Vila Serena: T1E1 tt9050711, T1E2 tt9050712, T2E1 tt9050713,
// T2E2 tt9050714, T3E1 tt9050715, special T0E1 tt9050716.
const VILA = 'tt9050701'

const open = async (fixture: Fixture, attendees: string[]) =>
  (await fixture.ok(recommendSession({ attendees, count: 2, kind: 'show' })))
    .session.id

const nextOf = async (fixture: Fixture, person: string) =>
  (await fixture.ok(progress({ person }))).shows.find((s) => s.show === VILA)
    ?.next.code

const rows = (fixture: Fixture, sql: string, ...params: string[]) =>
  fixture.ok(
    Effect.flatMap(Sqlite, (sqlite) =>
      sqlite.read((db) => db.all(sql, ...params)),
    ),
  )

describe('the Feedback of a Sessão of Séries de TV', () => {
  test('marks the episodes up to the one they stopped at for every Presente', async () => {
    const fixture = useFixture()
    const id = await open(fixture, ['dono', 'iara'])

    const out = await fixture.ok(
      recordFeedback({ session: id, film: VILA, upTo: 'tt9050712' }),
    )

    expect(out.episodes?.map((e) => e.code)).toEqual(['T1E1', 'T1E2'])
    expect(await nextOf(fixture, 'bruno')).toBe('T2E1')
    expect(await nextOf(fixture, 'iara')).toBe('T2E1')
    const sources = await rows(
      fixture,
      'SELECT DISTINCT fonte FROM episodios_vistos WHERE serie_id = ?',
      VILA,
    )
    expect(sources).toEqual([{ fonte: `Sessão ${id}` }])
  })

  test('starts after the furthest episode all Presentes share', async () => {
    const fixture = useFixture()
    for (const [person, upTo] of [
      ['bruno', 'tt9050713'],
      ['iara', 'tt9050711'],
    ] as const)
      await fixture.ok(markEpisodes({ person, show: VILA, upTo }))
    const id = await open(fixture, ['dono', 'iara'])

    const before = await fixture.ok(
      feedbackEpisodes({ session: id, shows: [VILA] }),
    )
    const out = await fixture.ok(recordFeedback({ session: id, film: VILA }))

    expect(before.shows[VILA]?.start).toBe('tt9050712')
    expect(before.shows[VILA]?.episodes.map((e) => e.code)).toEqual([
      'T1E1',
      'T1E2',
      'T2E1',
      'T2E2',
      'T3E1',
    ])
    expect(out.episodes?.map((e) => e.code)).toEqual(['T1E2'])
    expect(await nextOf(fixture, 'iara')).toBe('T2E1')
    expect(await nextOf(fixture, 'bruno')).toBe('T2E2')
  })

  test('the reaction rates the last episode, and is no Nota of the show', async () => {
    const fixture = useFixture()
    const id = await open(fixture, ['dono', 'iara'])

    await fixture.ok(
      recordFeedback({
        session: id,
        film: VILA,
        upTo: 'tt9050712',
        ratings: ['dono=4,5', 'iara=8/10'],
      }),
    )

    expect(
      await rows(
        fixture,
        'SELECT pessoa, episodio_id, nota FROM episodios_vistos WHERE serie_id = ? AND nota IS NOT NULL ORDER BY pessoa',
        VILA,
      ),
    ).toEqual([
      { pessoa: 'bruno', episodio_id: 'tt9050712', nota: 9 },
      { pessoa: 'iara', episodio_id: 'tt9050712', nota: 8 },
    ])
    expect(
      await rows(fixture, 'SELECT * FROM notas WHERE filme_id = ?', VILA),
    ).toEqual([])
    expect(
      await rows(
        fixture,
        'SELECT pessoa FROM reacoes WHERE sessao = ? ORDER BY pessoa',
        id,
      ),
    ).toEqual([{ pessoa: 'bruno' }, { pessoa: 'iara' }])
    expect(await fixture.ok(recordedFeedback(id))).toMatchObject({
      chosen: VILA,
      upTo: 'tt9050712',
    })
  })

  test('correcting the Feedback replaces the episodes it marked', async () => {
    const fixture = useFixture()
    await fixture.ok(
      markEpisodes({ person: 'iara', show: VILA, episodes: ['tt9050711'] }),
    )
    const id = await open(fixture, ['dono', 'iara'])
    await fixture.ok(
      recordFeedback({ session: id, film: VILA, upTo: 'tt9050713' }),
    )

    await fixture.ok(
      recordFeedback({
        session: id,
        film: VILA,
        upTo: 'tt9050711',
        attendees: ['dono'],
        correct: true,
      }),
      undefined,
      { owner: 'bruno' },
    )

    expect(await nextOf(fixture, 'bruno')).toBe('T1E2')
    // Hers from before the Sessão stays; the Sessão's are gone.
    expect(await nextOf(fixture, 'iara')).toBe('T1E2')
    expect(
      await rows(
        fixture,
        'SELECT episodio_id, fonte FROM episodios_vistos WHERE pessoa = ?',
        'iara',
      ),
    ).toEqual([{ episodio_id: 'tt9050711', fonte: 'conversa com o Dono' }])
  })

  test('the episode is asked only of a show', async () => {
    const fixture = useFixture()
    const id = await open(fixture, ['dono'])

    const out = await fixture.run(
      recordFeedback({ session: id, film: 'tt9000701', upTo: 'tt9050712' }),
    )
    const other = await fixture.run(
      recordFeedback({ session: id, film: VILA, upTo: 'tt9050721' }),
    )

    expect(out).toMatchObject({ output: { error: { code: 'invalid_usage' } } })
    expect(other).toMatchObject({
      output: { error: { code: 'invalid_usage' } },
    })
  })
})
