import assert from 'node:assert/strict'
import { describe, test } from 'vite-plus/test'
import {
  episodeId,
  TITAN,
  TITAN_SEASONS,
  useAnime,
} from '../../engine/test/anime-shows.ts'
import { useFixture, doc, type Fixture } from '../../engine/test/fixture.ts'
import { connect, failureText, type Connected } from './connect.ts'
import { consult, personVeto, castVotes } from '@filmes/engine'
import { weightsWith } from '../../engine/test/recommendation/support.ts'

describe('sessions', () => {
  describe('open_sessions and record_feedback', () => {
    test('nothing closes with no film, and film with it is refused', async () => {
      const { ok, call } = await connect(useFixture())
      const session = (await ok('recommend', { attendees: ['iara'] })).session
        .id

      assert.match(
        failureText(
          await call('record_feedback', {
            session,
            nothing: true,
            film: 'Vento Norte',
          }),
        ),
        /film ou nothing/,
      )
      assert.match(
        failureText(await call('record_feedback', { session })),
        /film ou nothing/,
      )

      const nothing = await ok('record_feedback', { session, nothing: true })
      assert.equal(nothing.chosen, null)
    })

    test('correct replaces the Feedback of a told Session (#344)', async () => {
      const { ok, call } = await connect(useFixture())
      const session = (await ok('recommend', { attendees: ['iara'] })).session
        .id
      await ok('record_feedback', { session, nothing: true })

      assert.match(
        failureText(
          await call('record_feedback', { session, film: 'Noite de Estreia' }),
        ),
        /já tem Feedback/,
      )
      const corrected = await ok('record_feedback', {
        session,
        film: 'Noite de Estreia',
        correct: true,
      })
      assert.equal(corrected.chosen.id, 'tt9000203')
    })

    test('a rating outside the 1-10 scale is refused', async () => {
      const { ok, call } = await connect(useFixture())
      const session = (await ok('recommend', { attendees: ['iara'] })).session
        .id

      assert.match(
        failureText(
          await call('record_feedback', {
            session,
            film: 'Vento Norte',
            ratings: [{ person: 'iara', rating: 0.5, scale: 10 }],
          }),
        ),
        /a Nota vai de 0,5 a 5/,
      )
    })
  })
})

describe('session edit', () => {
  /** A Session of Bruno (the stdio Dono) and Quim, told with a Nota each. */
  async function toldSession({ ok }: Connected) {
    const recommendation = await ok('recommend', {
      attendees: ['dono', 'quim'],
    })
    const session = recommendation.session.id
    const film: string = recommendation.films[0].id
    await ok('record_feedback', {
      session,
      film,
      ratings: [
        { person: 'dono', rating: 4 },
        { person: 'quim', rating: 5 },
      ],
    })
    return { session, film }
  }

  const sessionNotas = (id: string) =>
    consult(`SELECT count(*) FROM notas WHERE sessao = '${id}'`)

  const sessionFile = (id: string) => doc('sessions', `${id}.md`)

  describe('delete_session', () => {
    test('erase removes the file and the Session leaves the list', async () => {
      const connected = await connect(useFixture())
      const { session } = await toldSession(connected)

      assert.deepEqual(
        await connected.ok('delete_session', { session, mode: 'erase' }),
        { session },
      )

      assert.equal(connected.fixture.docs.exists(sessionFile(session)), false)
      const { rows } = await connected.fixture.ok(sessionNotas(session))
      assert.deepEqual(rows, [[0]])
    })
  })

  describe('edit_attendees', () => {
    test('a newcomer on an open Session drops the film she vetoes and keeps the rest', async () => {
      const connected = await connect(useFixture())
      const first = await connected.ok('recommend', {
        attendees: ['dono'],
        count: 3,
      })
      const session = first.session.id
      const [vetoed, kept, alsoKept] = first.films
      await connected.fixture.ok(
        personVeto({
          person: 'iara',
          target: vetoed.id,
          text: 'não vejo este',
        }),
      )

      const edited = await connected.ok('edit_attendees', {
        session,
        attendees: ['dono', 'iara'],
      })

      assert.deepEqual(edited.session, { ...first.session, version: 2 })
      assert.deepEqual(edited.attendees, ['bruno', 'iara'])
      assert.deepEqual(edited.kept, [kept.id, alsoKept.id])
      assert.deepEqual(
        edited.dropped.map((d: { id: string; cause: string }) => [
          d.id,
          d.cause,
        ]),
        [[vetoed.id, 'veto']],
      )
    })
  })

  describe('edit_session_request', () => {
    test("takes the Painel, and an edit without it keeps the version's (#503)", async () => {
      const connected = await connect(useFixture())
      const first = await connected.ok('recommend', { attendees: ['dono'] })
      const session = first.session.id
      const panelOf = async () =>
        (await connected.ok('billboard', { session })).billboard.panel

      await connected.ok('edit_session_request', {
        session,
        moods: [],
        panel: { popularity: 4 },
      })
      assert.deepEqual(await panelOf(), { popularity: 4 })

      const edited = await connected.ok('edit_session_request', {
        session,
        moods: [],
        maxDuration: 200,
      })
      assert.equal(edited.session.version, 3)
      assert.deepEqual(await panelOf(), { popularity: 4 })

      await connected.ok('edit_session_request', {
        session,
        moods: [],
        panel: {},
      })
      assert.deepEqual(await panelOf(), {})
    })
  })
})

describe('tonight', () => {
  describe('confirm_tonight', () => {
    test('the Dono confirms the suggestion and the Votos close', async () => {
      const connected = await connect(useFixture())
      const opened = await connected.ok('recommend', {
        attendees: ['dono', 'quim'],
      })
      const session: string = opened.session.id
      const films: string[] = opened.films.map((f: { id: string }) => f.id)
      await connected.fixture.ok(
        castVotes({
          session,
          person: 'quim',
          version: 1,
          votes: films.map((film) => ({ film, vote: 'yes' as const })),
        }),
      )

      const shown = await connected.ok('billboard', { session })
      assert.equal(shown.billboard.tonight.film, films[0])
      assert.equal(shown.billboard.tonight.confirmed, false)
      assert.deepEqual(shown.billboard.tonight.waiting, ['bruno'])

      assert.deepEqual(
        await connected.ok('confirm_tonight', { session, film: films[0] }),
        {
          session: { id: session, file: `sessions/${session}.md` },
          film: films[0],
          title: shown.billboard.tonight.title,
        },
      )
      const after = await connected.ok('billboard', { session })
      assert.equal(after.billboard.tonight.confirmed, true)
      const refused = await connected.fixture.run(
        castVotes({
          session,
          person: 'quim',
          version: 1,
          votes: [{ film: films[1]!, vote: 'no' }],
        }),
      )
      assert.equal(refused.exitCode === 0, false)
    })
  })
})

describe('seen', () => {
  // Bruno has 11 Notas: with a minimum of 10 he has his own scale, and Teo,
  // with none, is below it.
  const own = (fixture: Fixture) =>
    weightsWith(fixture, 'min_ratings = 20', 'min_ratings = 10')

  describe('record_seen', () => {
    test('a Nota off the scale records nothing', async () => {
      const { error } = await connect(useFixture())

      const output = await error('record_seen', {
        person: 'teo',
        films: [{ film: 'tt9000601', rating: 11 }],
      })

      assert.equal(output.error.code, 'invalid_usage')
    })
  })

  describe('the Quem já viu? list', () => {
    test('recommend and billboard bring it for the Presente below the Nota minimum', async () => {
      const fixture = useFixture()
      const { ok } = await connect(fixture, 'bruno', own(fixture))

      const output = await ok('recommend', { attendees: ['dono', 'teo'] })

      assert.equal(output.seenCheck.session, output.session.id)
      assert.deepEqual(
        output.seenCheck.people.map((p: { person: string }) => p.person),
        ['teo'],
      )
      const [teo] = output.seenCheck.people
      assert.ok(teo.films.length > 0 && teo.films.length <= 30)
      assert.deepEqual(Object.keys(teo.films[0]).sort(), [
        'id',
        'poster',
        'title',
        'year',
      ])
      const shown = await ok('billboard', { session: output.session.id })
      assert.deepEqual(shown.seenCheck, output.seenCheck)
    })
  })
})

describe('episodes', () => {
  describe('person episodes', () => {
    test('mark_episodes needs the show', async () => {
      const c = await connect(useFixture())
      const out = await c.error('person', {
        action: 'mark_episodes',
        person: 'iara',
        upTo: 'tt9050712',
      })
      assert.equal(out.error.code, 'invalid_usage')
      assert.match(out.error.message, /show/)
    })
  })

  describe('Pausado and Larguei', () => {
    test('a show she left leaves progress and is listed, until undone', async () => {
      const c = await connect(useFixture())
      const show = 'tt9050701'
      const person = (args: Record<string, unknown>) =>
        c.ok('person', { person: 'iara', ...args })
      const shows = async (action: string) =>
        ((await person({ action })) as { shows: { show: string }[] }).shows.map(
          (s) => s.show,
        )
      await person({ action: 'mark_episodes', show, upTo: 'tt9050711' })
      const said = await person({
        action: 'set_show_state',
        show,
        showState: 'left',
      })
      assert.equal(said.state, 'left')
      assert.deepEqual(await shows('progress'), [])
      assert.deepEqual(await shows('show_states'), [show])
      await person({ action: 'set_show_state', show, showState: 'none' })
      assert.deepEqual(await shows('progress'), [show])
      assert.deepEqual(await shows('show_states'), [])
    })
  })

  describe('the parts of an anime', () => {
    test('show_parts names them, and one is marked and rated by its episodes', async () => {
      const { fixture, add, update, vars } = useAnime()
      add(TITAN, TITAN_SEASONS)
      await update()
      const c = await connect(fixture, null, vars)
      const person = (action: string, more: object = {}) =>
        c.ok('person', { person: 'iara', show: TITAN, action, ...more })
      type Part = { label: string; episodes: string[]; rating: object | null }
      const read = async () =>
        ((await person('show_parts')) as { parts: Part[] }).parts
      const part = (await read())[3]!
      assert.equal(part.label, 'Temporada 3, parte 2')
      assert.equal(part.episodes[0], episodeId(TITAN, 3, 13))
      const { episodes } = part
      const marked = await person('mark_episodes', { episodes })
      assert.equal(marked.marked.length, 10)
      const rated = await person('rate_part', { episodes, partRating: 9 })
      assert.deepEqual([rated.previous, rated.rating], [null, 9])
      assert.deepEqual((await read())[3]!.rating, {
        value: 9,
        date: '2026-11-20',
      })
      await person('rate_part', { episodes, partRating: null })
      assert.equal((await read())[3]!.rating, null)
      assert.match(
        failureText(
          await c.call('person', {
            person: 'iara',
            show: TITAN,
            action: 'rate_part',
            episodes,
          }),
        ),
        /partRating/,
      )
    })
  })

  describe('the Feedback of a Sessão of séries', () => {
    test('record_feedback marks the episodes up to upTo', async () => {
      const c = await connect(useFixture())
      const opened = (await c.ok('recommend', {
        attendees: ['iara'],
        count: 2,
        kind: 'show',
      })) as { session: { id: string } }
      const told = (await c.ok('record_feedback', {
        session: opened.session.id,
        film: 'tt9050701',
        upTo: 'tt9050712',
        ratings: [{ person: 'iara', rating: 8, scale: 10 }],
      })) as { episodes: { code: string }[] }
      assert.deepEqual(
        told.episodes.map((e) => e.code),
        ['T1E1', 'T1E2'],
      )

      const progress = (await c.ok('person', {
        action: 'progress',
        person: 'iara',
      })) as { shows: { show: string; next: { code: string } }[] }
      assert.deepEqual(
        progress.shows.map((s) => [s.show, s.next.code]),
        [['tt9050701', 'T2E1']],
      )
    })
  })
})
