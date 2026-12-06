// The Progresso da Casa (#526): where a Casa stopped in each Série de TV.
// A show Sessão with every member advances it; one with a member missing
// does not. Marking "pela Casa" advances it and marks the episodes in each
// member's own history too, and its undo takes both back.

import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  householdProgress,
  markEpisodes,
  markHouseholdEpisodes,
  progress,
  recommendSession,
  recordFeedback,
  Sqlite,
  unmarkHouseholdEpisodes,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

// Vila Serena: T1E1 tt9050711, T1E2 tt9050712, T2E1 tt9050713,
// T2E2 tt9050714, T3E1 tt9050715, special T0E1 tt9050716.
const VILA = 'tt9050701'
const CASA = 'casa-do-bruno'
const AS_BRUNO = { owner: 'bruno' }
const AS_VERA = { owner: 'vera' }

const night = async (fixture: Fixture, attendees: string[], upTo: string) => {
  const opened = await fixture.ok(
    recommendSession({ attendees, count: 2, kind: 'show' }),
  )
  const id = opened.session.id
  await fixture.ok(recordFeedback({ session: id, film: VILA, upTo }))
  return id
}

const casa = (fixture: Fixture) =>
  fixture.ok(householdProgress({ household: CASA }), undefined, AS_BRUNO)

const nextOf = async (fixture: Fixture, person: string) =>
  (await fixture.ok(progress({ person }))).shows.find((s) => s.show === VILA)
    ?.next.code

describe('the Progresso da Casa', () => {
  test('a show Sessão with every member advances the Casa', async () => {
    const fixture = useFixture()
    const id = await night(fixture, ['dono', 'iara', 'teo'], 'tt9050712')

    expect(await casa(fixture)).toEqual({
      household: CASA,
      shows: [
        {
          show: VILA,
          title: 'Vila Serena',
          last: expect.objectContaining({ episode: 'tt9050712', code: 'T1E2' }),
          next: expect.objectContaining({ episode: 'tt9050713', code: 'T2E1' }),
          date: '2026-11-20',
          source: `Sessão ${id}`,
          by: null,
        },
      ],
      finished: [],
    })
    expect(fixture.docs.read(`households/${CASA}.md`)).toContain(
      `episodes:\n- {show: ${VILA}, episode: tt9050712, date: 2026-11-20, source: Sessão ${id}}\n`,
    )
  })

  test('a Sessão with a member missing leaves the Casa where it was', async () => {
    const fixture = useFixture()
    await night(fixture, ['dono', 'iara'], 'tt9050712')

    expect((await casa(fixture)).shows).toEqual([])
    expect(fixture.docs.read(`households/${CASA}.md`)).not.toContain(
      'episodes:',
    )
  })

  test('correcting the Sessão moves the Casa with it', async () => {
    const fixture = useFixture()
    const id = await night(fixture, ['dono', 'iara', 'teo'], 'tt9050713')

    await fixture.ok(
      recordFeedback({
        session: id,
        film: VILA,
        upTo: 'tt9050711',
        attendees: ['dono', 'iara', 'teo'],
        correct: true,
      }),
      undefined,
      AS_BRUNO,
    )

    expect((await casa(fixture)).shows.map((s) => s.last.code)).toEqual([
      'T1E1',
    ])
  })

  test('marking "pela Casa" marks every member, and the undo takes it back', async () => {
    const fixture = useFixture()
    await fixture.ok(
      markEpisodes({ person: 'iara', show: VILA, episodes: ['tt9050711'] }),
    )

    const marked = await fixture.ok(
      markHouseholdEpisodes({ household: CASA, show: VILA, upTo: 'tt9050713' }),
      undefined,
      AS_BRUNO,
    )

    expect(marked.marked.map((e) => e.code)).toEqual(['T1E1', 'T1E2', 'T2E1'])
    expect(marked.progress).toMatchObject({
      last: { code: 'T2E1' },
      next: { code: 'T2E2' },
      source: 'pela Casa',
      by: 'bruno',
    })
    for (const person of ['bruno', 'iara', 'teo'])
      expect(await nextOf(fixture, person)).toBe('T2E2')
    // Hers from before keeps its line; the new ones say the Casa marked them.
    const iara = fixture.docs.read('episodes/iara.md')
    expect(iara).toContain(
      'conversa com o Dono · Vila Serena (tt9050701) · T1E1',
    )
    expect(iara).toContain(
      '- 2026-11-20 · pela Casa casa-do-bruno · Vila Serena (tt9050701) · T1E2 A Maré Volta (tt9050712) · sem data\n',
    )

    const undone = await fixture.ok(
      unmarkHouseholdEpisodes({
        household: CASA,
        show: VILA,
        episodes: marked.marked.map((e) => e.episode),
      }),
      undefined,
      AS_BRUNO,
    )

    expect(undone.progress).toBeNull()
    expect((await casa(fixture)).shows).toEqual([])
    expect(await nextOf(fixture, 'bruno')).toBeUndefined()
    // Only the Casa's lines go: hers from before stays.
    expect(await nextOf(fixture, 'iara')).toBe('T1E2')
  })

  test('"Vimos" dates the marking, and the last episode finishes the show', async () => {
    const fixture = useFixture()
    const out = await fixture.ok(
      markHouseholdEpisodes({
        household: CASA,
        show: VILA,
        upTo: 'tt9050715',
        date: '2026-11-19',
      }),
      undefined,
      AS_BRUNO,
    )
    const rows = await fixture.ok(
      Effect.flatMap(Sqlite, (sqlite) =>
        sqlite.read((db) =>
          db.all(
            "SELECT DISTINCT data FROM episodios_vistos WHERE pessoa = 'teo'",
          ),
        ),
      ),
    )

    expect(out.progress).toBeNull()
    expect(rows).toEqual([{ data: '2026-11-19' }])
    expect(await casa(fixture)).toMatchObject({
      shows: [],
      finished: [{ show: VILA, last: { code: 'T3E1' }, next: null }],
    })
  })

  test('to a Dono outside the Casa, it does not exist', async () => {
    const fixture = useFixture()
    const read = await fixture.run(
      householdProgress({ household: CASA }),
      undefined,
      AS_VERA,
    )
    const marked = await fixture.run(
      markHouseholdEpisodes({ household: CASA, show: VILA, upTo: 'tt9050711' }),
      undefined,
      AS_VERA,
    )

    for (const out of [read, marked])
      expect(out).toMatchObject({
        output: { error: { code: 'unknown_household' } },
      })
  })
})
