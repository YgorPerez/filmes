import { expect, test, describe, onTestFinished, vi } from 'vite-plus/test'
import {
  openSessionOfToday,
  confirmTonight,
  prepareSession,
  type Engine,
  staleSessions,
  type Outcome,
  makeEngine,
  answerPairwise,
  castVotes,
  consult,
  pairwiseAnswers,
  pairwiseQuestions,
  readSession,
  sessionDeletion,
  deleteSession,
  markNotified,
  dueNotifications,
  listSessions,
  rebuild,
  recommendSession,
  repeatSession,
  recordFeedback,
  satisfactionNow,
  attendeeOptions,
  block,
  follow,
  personCreate,
  setProfilePublic,
  openSessions,
  parseYaml,
  Sqlite,
  yamlToJson,
  type FeedbackRequest,
  type FeedbackResult,
  type RecommendSessionRequest,
  type Vars,
  recordedFeedback,
  billboardModel,
  nominateFilm,
  type SessionRecommendation,
  addReaction,
  editSessionRequest,
  sessionRequestEditDraft,
  reloadSessions,
  sessionTonight,
  type CastVotes,
  surpriseDraw,
  personVeto,
  recommend,
  sessionVersions,
  type Recommendation,
  answerSeenCheck,
  personView,
  recordSeenBatch,
  seenCheck,
  decidePairwise,
  type CastVotesRequest,
  answerBillboard,
  type TraktConnection,
} from '../../src/index.ts'
import { AUTHOR, signUp } from '../data/accounts.ts'
import { doc, useFixture, type Fixture, ROOT } from '../fixture.ts'
import { Effect } from 'effect'
import { RECORDINGS } from '../sources/support.ts'
import { weightsWith } from '../recommendation/support.ts'
import { join } from 'node:path'

describe('delete', () => {
  /** "dono" is Bruno in the fixture: he deletes. */
  const AS_DONO = { owner: 'bruno' }

  function sessionFacts(fixture: Fixture, id: string) {
    return fixture.ok(
      consult(`SELECT fato_id, fonte FROM notas WHERE sessao = '${id}'
             UNION ALL SELECT fato_id, fonte FROM ja_visto WHERE sessao = '${id}'
             UNION ALL SELECT fato_id, fonte FROM declarados WHERE sessao = '${id}'
             ORDER BY fato_id`),
    )
  }

  async function toldSession(fixture: Fixture) {
    const { session } = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'quim'] }),
    )
    await fixture.ok(
      recordFeedback({
        session: session.id,
        film: 'Pequenos Milagres',
        ratings: ['bruno=1', 'quim=5'],
        comments: ['bruno=longo demais'],
      }),
    )
    return session.id
  }

  test('erases the Session and its Fatos and Satisfação, including after a rebuild', async () => {
    const fixture = useFixture()
    const id = await toldSession(fixture)
    const satisfaction = () => fixture.ok(satisfactionNow(['bruno', 'quim']))
    expect((await sessionFacts(fixture, id)).rows).toHaveLength(5)
    expect((await satisfaction()).disagreement).toBe(0.8889)

    await fixture.ok(
      deleteSession({ session: id, mode: 'erase' }),
      undefined,
      AS_DONO,
    )
    expect((await sessionFacts(fixture, id)).rows).toEqual([])
    expect(fixture.docs.exists(doc('sessions', `${id}.md`))).toBe(false)

    await fixture.ok(rebuild)
    expect((await sessionFacts(fixture, id)).rows).toEqual([])
    expect((await satisfaction()).disagreement).toBeNull()
    expect((await fixture.ok(listSessions)).sessions).toEqual([])
  })

  test('requires no choice for pending pairwise answers and reserves the erased Link', async () => {
    const fixture = useFixture()
    const request = { attendees: ['bruno', 'quim'] }
    const { session, films } = await fixture.ok(recommendSession(request))
    const link = { session: session.id, person: 'quim' }
    const { pairs } = await fixture.ok(pairwiseQuestions(link))
    const [a, b] = pairs[0]!
    const answer = { ...link, films: [a.id, b.id] as const, choice: a.id }
    await fixture.ok(answerPairwise(answer))
    expect(await fixture.ok(pairwiseAnswers(session.id))).toHaveLength(1)
    expect(
      await fixture.ok(sessionDeletion(session.id), undefined, AS_DONO),
    ).toEqual({
      hasFacts: false,
    })

    await fixture.ok(deleteSession({ session: session.id }), undefined, AS_DONO)
    const replacement = await fixture.ok(recommendSession(request))
    expect(replacement.session.id).not.toBe(session.id)
    const deleted = { error: { code: 'deleted_session' } }
    expect((await fixture.run(readSession(session.id))).output).toMatchObject(
      deleted,
    )
    expect((await fixture.run(answerPairwise(answer))).output).toMatchObject(
      deleted,
    )
    const vote = castVotes({
      ...link,
      version: 1,
      votes: [{ film: films[0]!.id, vote: 'yes' }],
    })
    expect((await fixture.run(vote)).output).toMatchObject(deleted)
  })

  describe('openSessionOfToday', () => {
    test('is null once the Session was told', async () => {
      const fixture = useFixture()
      const opened = await fixture.ok(
        recommendSession({ attendees: ['bruno', 'iara'], count: 3 }),
        undefined,
        AS_DONO,
      )
      await fixture.ok(
        recordFeedback({
          session: opened.session.id,
          film: opened.films[0]!.id,
          ratings: ['bruno=4', 'iara=4'],
        }),
        undefined,
        AS_DONO,
      )

      expect(
        await fixture.ok(openSessionOfToday, undefined, AS_DONO),
      ).toBeNull()
    })
  })

  // Prepare

  // O que assistir?'s Resumo prepares the Recomendação (#1583): a dry run that
  // writes nothing, whose list the open of the same request on the same data
  // takes instead of computing another.

  /** One engine for the whole test, as the app keeps one. */
  const engineOf = (fixture: Fixture): Engine => {
    const engine = makeEngine(fixture.vars)
    onTestFinished(() => engine.dispose())
    return engine
  }

  const valueOf = <A>(outcome: Outcome<A>): A => {
    if (outcome.exitCode !== 0)
      throw new Error(`expected success, got ${JSON.stringify(outcome)}`)
    return outcome.output
  }

  const sessionsIn = (fixture: Fixture) =>
    fixture.docs.list('sessions').filter((f) => f.endsWith('.md'))

  const request = {
    attendees: ['dono', 'iara'],
    request: 'algo leve',
    moods: ['novo'],
  }

  describe('preparing the Recomendação of a new Session', () => {
    test('writes no Session', async () => {
      const fixture = useFixture()
      const engine = engineOf(fixture)

      valueOf(await engine.run(prepareSession(request), { owner: 'bruno' }))

      expect(sessionsIn(fixture)).toEqual([])
    })
  })

  // Stale

  // Como foi? (#546): an open Session of the logged-in Dono whose current
  // version is from before today is stale, and the home asks how it went.

  const YESTERDAY = { FILMES_HOJE: '2026-11-19' }

  const staleOpen = async (
    fixture: Fixture,
    attendees: string[],
    vars?: Record<string, string>,
  ) => (await fixture.ok(recommendSession({ attendees }), vars)).session.id

  const stale = (fixture: Fixture, owner?: string) =>
    fixture.ok(staleSessions, undefined, owner === undefined ? {} : { owner })

  describe('staleSessions', () => {
    test('nor one with Feedback, nor one she was not in', async () => {
      const fixture = useFixture()
      const told = await staleOpen(fixture, ['dono', 'iara'], YESTERDAY)
      await fixture.ok(recordFeedback({ session: told, film: null }), YESTERDAY)
      await staleOpen(fixture, ['dono', 'teo'], YESTERDAY)

      expect(await stale(fixture, 'vera')).toEqual({ sessions: [] })
      expect(await stale(fixture)).toEqual({ sessions: [] })
      expect((await stale(fixture, 'bruno')).sessions.map((s) => s.id)).toEqual(
        ['2026-11-19-teo'],
      )
    })

    test('names the film confirmed for tonight', async () => {
      const fixture = useFixture()
      const out = await fixture.ok(
        recommendSession({ attendees: ['dono', 'iara'] }),
        YESTERDAY,
      )
      const film = out.films[0]!
      await fixture.ok(
        confirmTonight({ session: out.session.id, film: film.id }),
        YESTERDAY,
        { owner: 'bruno' },
      )

      const [session] = (await stale(fixture, 'bruno')).sessions
      expect(session?.tonight).toEqual({ film: film.id, title: film.title })
    })
  })

  // Reminder

  // The Lembrete [reminder] (#580, map #457): the day after a Session's last
  // activity, each Presente without a reaction gets one, once per Session.

  const ON = (date: string) => ({ FILMES_HOJE: date })

  const openOn = (fixture: Fixture, date: string) =>
    staleOpen(fixture, ['dono', 'iara'], ON(date))

  const due = (fixture: Fixture, date: string) =>
    fixture.ok(dueNotifications('reminder'), ON(date))

  test('a Presente is reminded once per Session, ever', async () => {
    const fixture = useFixture()
    const id = await openOn(fixture, '2026-11-19')
    await fixture.ok(
      markNotified({
        kind: 'reminder',
        session: id,
        person: 'bruno',
        date: '2026-11-20',
      }),
    )

    expect(await due(fixture, '2026-11-20')).toEqual([])
    expect(await due(fixture, '2026-11-21')).toEqual([])
  })

  // Attendee options

  // Quem vai assistir (#1156, map #1151): the one read Nova Sessão offers
  // the Presentes from. The Casas of the Dono with their members, the Casa
  // of her last Session, and the rest to pick: whom she follows and the
  // Pessoas without a Conta she keeps. Nobody she cannot see is named, and a
  // Session takes a Presente from the same set.

  const slugs = (people: readonly { person: string }[]) =>
    people.map((p) => p.person)

  /** Ana keeps Caio and follows Beto; Dora has a Conta Ana does not follow. */
  const circle = async (fixture: Fixture) => {
    const ana = await signUp(fixture, 'ana', 'Ana')
    await fixture.ok(personCreate({ name: 'Caio', author: AUTHOR }), {}, ana.as)
    const beto = await signUp(fixture, 'beto', 'Beto')
    const dora = await signUp(fixture, 'dora', 'Dora')
    await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
    return { ana, beto, dora }
  }

  test('a closed Perfil and a Bloqueio leave the list', async () => {
    const fixture = useFixture()
    const { ana, beto, dora } = await circle(fixture)
    await fixture.ok(follow({ handle: 'dora' }), {}, ana.as)

    await fixture.ok(
      setProfilePublic({ person: 'beto', public: false, author: AUTHOR }),
      {},
      beto.as,
    )
    expect(
      slugs((await fixture.ok(attendeeOptions, {}, ana.as)).others),
    ).toEqual(['caio', 'dora'])

    await fixture.ok(block({ handle: 'ana', author: AUTHOR }), {}, dora.as)
    expect(
      slugs((await fixture.ok(attendeeOptions, {}, ana.as)).others),
    ).toEqual(['caio'])
  })
})

describe('feedback', () => {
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

  // Feedback

  // The Feedback (ticket #96); the pytest twin is tests/test_feedback.py. The
  // Dono tells what they watched and how each Presente reacted, and that
  // closes the Session:
  // - the Dono's Nota and the number he relays from someone are Nota; the
  //   relayed one says "repassado pelo Dono" in its Fonte;
  // - the Dono's impression of someone is a Relato: gostou, neutro or não
  //   gostou;
  // - a Presente with no reaction gives no Fato but gets the Já visto;
  // - a Nota or Relato from the Feedback is one Força level up.
  // Where Python rebuilt the database, these reload the Sessions
  // (`reloadSessions`).

  const open = async (
    fixture: Fixture,
    request: RecommendSessionRequest,
  ): Promise<string> => (await fixture.ok(recommendSession(request))).session.id

  const feedback = (
    fixture: Fixture,
    request: FeedbackRequest,
    vars?: Vars,
  ): Promise<FeedbackResult> =>
    fixture.ok(recordFeedback(request), vars).then(
      // As an edge prints it.
      (out) => JSON.parse(JSON.stringify(out)) as FeedbackResult,
    )

  const sessionFile = (id: string) => doc('sessions', `${id}.md`)

  const readFile = (fixture: Fixture, id: string) => {
    const text = fixture.docs.read(sessionFile(id))
    const end = text.indexOf('\n---', 4)
    return {
      text,
      front: yamlToJson(parseYaml(text.slice(4, end))) as Record<string, any>,
      body: text.slice(end + 5),
    }
  }

  const query = (fixture: Fixture, sql: string) =>
    fixture.ok(
      Effect.gen(function* () {
        const rows = yield* (yield* Sqlite).read((db) => db.all(sql))
        return rows.map((row) => Object.values(row))
      }),
    )

  describe('feedback', () => {
    test('"não vimos nada" closes the Session with no chosen film and no Fato', async () => {
      const fixture = useFixture()
      const id = await open(fixture, { attendees: ['dono', 'iara'] })

      const out = await feedback(fixture, { session: id, film: null })

      expect(out.chosen).toBeNull()
      expect(out.facts).toEqual([])
      expect(out.withoutReaction).toEqual([])
      const { front } = readFile(fixture, id)
      expect(front.chosen).toBeNull()
      expect(front.feedback.reactions).toEqual([])
      expect(await fixture.ok(openSessions)).toEqual({ sessions: [] })
      expect(await query(fixture, 'SELECT count(*) FROM ja_visto')).toEqual([
        [0],
      ])
    })
  })

  // Correct feedback

  // Correcting a told Session (#344, decided in #341): the Dono reopens
  // Contar, prefilled with what was told, and saving replaces the whole
  // Feedback. The night's date stays; the Fatos, the Satisfação and the
  // Histórico de apostas follow from the file.

  const correctFeedbackOpen = async (fixture: Fixture, attendees: string[]) =>
    (await fixture.ok(recommendSession({ attendees }))).session.id

  const told = (fixture: Fixture, request: FeedbackRequest, vars?: object) =>
    fixture.ok(recordFeedback(request), vars as never)

  describe('correcting a told Session', () => {
    test('without correct, a told Session still takes no other Feedback', async () => {
      const fixture = useFixture()
      const id = await correctFeedbackOpen(fixture, ['dono'])
      await told(fixture, { session: id, film: null })

      const { output } = await fixture.run(
        recordFeedback({ session: id, film: 'Vento Norte' }),
      )
      expect(output).toMatchObject({ error: { code: 'closed_session' } })
    })
  })

  describe('what was told, to prefill the correction', () => {
    test('an open Session has nothing told', async () => {
      const fixture = useFixture()
      const id = await correctFeedbackOpen(fixture, ['dono'])
      expect(await fixture.ok(recordedFeedback(id))).toBeNull()
    })
  })

  // Mood quality

  // The Climas steer the top and the refills, and an Indicação no asked
  // Clima backs is flagged (#937, map #919). In the fixture, Bruno's taste
  // puts As Horas Lentas, Noite de Estreia and A Volta do Mar (dramas with
  // no Clima tag) among his first five; the films 1101 to 1110 carry the
  // leve and pra rir tags and genres (see the fixture's LEIAME), and Porão
  // Escuro (1801) is terror.

  const OWNER = { owner: 'bruno' }

  const MOODS = ['leve', 'pra rir']

  const backed = (film: SessionRecommendation['films'][number]) =>
    film.filmLines.some((line) => line.text.startsWith('Clima '))

  const moodQualityOpen = (
    fixture: Fixture,
    attendees: string[],
    more: { panel?: Record<string, number> } = {},
  ) =>
    fixture.ok(
      recommendSession({ attendees, count: 5, moods: MOODS, ...more }),
      undefined,
      OWNER,
    )

  describe('the Climas steer the order', () => {
    test('the refill after a Trocar comes from a backed film', async () => {
      const fixture = useFixture()
      const opened = await moodQualityOpen(fixture, ['bruno'])

      const redone = await fixture.ok(
        recommendSession({
          session: opened.session.id,
          attendees: ['bruno'],
          moods: MOODS,
          keep: opened.films.slice(1).map((f) => f.id),
          swap: [opened.films[0]!.id],
        }),
        undefined,
        OWNER,
      )

      const refill = redone.films.filter((f) => f.new)
      expect(refill.map((f) => f.title)).toEqual(['Piquenique'])
      expect(refill.every(backed)).toBe(true)
    })
  })

  describe('an Indicação off the Climas', () => {
    test('enters with "não é leve" on its line and in the warnings', async () => {
      const fixture = useFixture()
      const opened = await moodQualityOpen(fixture, ['bruno', 'iara'])

      const redone = await fixture.ok(
        nominateFilm({
          session: opened.session.id,
          person: 'iara',
          film: 'tt9001801',
        }),
        undefined,
        OWNER,
      )

      const entered = redone.films.find((f) => f.id === 'tt9001801')
      expect(entered).toMatchObject({ position: 6, nominatedBy: ['iara'] })
      expect(entered?.filmLines).toContainEqual(
        expect.objectContaining({
          text: 'indicado por Iara, mas não é leve nem pra rir',
        }),
      )
      expect(redone.warnings).toContain(
        'Porão Escuro não é leve nem pra rir: entrou pela Indicação de Iara.',
      )
      const billboard = await fixture.ok(
        billboardModel({ session: opened.session.id }),
      )
      expect(billboard.films.find((f) => f.id === 'tt9001801')).toMatchObject({
        nomination: 'indicado por Iara, mas não é leve nem pra rir',
      })
    })
  })

  // Add reaction

  // One Presente's Nota without the form (#579, map #457): `addReaction`
  // creates the Feedback with the Session's film and only her reaction, or
  // adds or replaces only hers in a told Session. Her reaction is a Nota as
  // the form's is: the same Fato, Satisfação and Histórico de apostas.

  const addReactionOpen = async (fixture: Fixture, attendees: string[]) => {
    const out = await fixture.ok(recommendSession({ attendees }))
    return { id: out.session.id, films: out.films.map((f) => f.id) }
  }

  const sessionText = (fixture: Fixture, id: string) =>
    fixture.docs.read(`sessions/${id}.md`)

  const addReactionFront = (fixture: Fixture, id: string) => {
    const text = sessionText(fixture, id)
    return yamlToJson(
      parseYaml(text.slice(4, text.indexOf('\n---', 4))),
    ) as Record<string, any>
  }

  test('a told Session gets her Nota and keeps the rest byte for byte', async () => {
    const fixture = useFixture()
    const { id } = await addReactionOpen(fixture, ['dono', 'iara', 'teo'])
    await fixture.ok(
      recordFeedback({
        session: id,
        film: 'noite de estreia',
        ratings: ['dono=4', 'iara=2'],
        comments: ['iara=longo demais'],
      }),
    )
    const before = sessionText(fixture, id)
    const film = addReactionFront(fixture, id).chosen as string

    await fixture.ok(
      addReaction({ session: id, person: 'teo', film, rating: 7 }),
      { FILMES_HOJE: '2026-11-23' },
    )

    const reactions = addReactionFront(fixture, id).feedback.reactions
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

  test('the Session list says a Feedback only Como foi wrote (#1076)', async () => {
    const fixture = useFixture()
    const { id, films } = await addReactionOpen(fixture, ['dono', 'iara'])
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
})

describe('requests', () => {
  // Edit request

  // Editing an open Session's request and Restrições (#372, map #369): the
  // app's form replaces the request of the current version, and saving is a
  // refazer with Mantidos (every film on the screen is kept where it still
  // passes). No Python twin.

  const ESCREVER_CARTAS = 'tt9006701'

  const plain = <A>(value: A): A => JSON.parse(JSON.stringify(value)) as A

  const editRequestOpen = async (
    fixture: Fixture,
    request: RecommendSessionRequest,
  ): Promise<SessionRecommendation> =>
    plain(await fixture.ok(recommendSession(request)))

  /** "dono" is Bruno in the fixture: he edits. */
  const AS_DONO = { owner: 'bruno' }

  const ids = (out: SessionRecommendation) => out.films.map((f) => f.id)

  describe('editSessionRequest', () => {
    test('a kept film with yes Votos keeps its number', async () => {
      const fixture = useFixture()
      const first = await editRequestOpen(fixture, {
        attendees: ['dono', 'iara'],
      })
      await fixture.ok(
        castVotes({
          session: first.session.id,
          person: 'iara',
          version: 1,
          votes: [{ film: first.films[3]!.id, vote: 'yes' }],
        }),
      )

      const edited = plain(
        await fixture.ok(
          editSessionRequest(first.session.id, { moods: [], request: 'algo' }),
          undefined,
          AS_DONO,
        ),
      )

      expect(ids(edited)).toEqual(ids(first))
    })

    test('a Restrição the Session inherits is removed when the edit leaves it out', async () => {
      const fixture = useFixture()
      const first = await editRequestOpen(fixture, {
        attendees: ['dono'],
        count: 10,
        similar: [ESCREVER_CARTAS],
        withPeople: ['Q9000001'],
        seriesOrder: 'all',
      })
      expect(first.constraints['similar']).toBeDefined()
      expect(first.constraints['with_person']).toBeDefined()

      const edited = plain(
        await fixture.ok(
          editSessionRequest(first.session.id, { moods: [] }),
          undefined,
          AS_DONO,
        ),
      )

      expect(edited.constraints['similar']).toBeUndefined()
      expect(edited.constraints['with_person']).toBeUndefined()
      expect(edited.constraints['series_order']?.['mode']).toBe('previous')
    })

    test('a told Session refuses', async () => {
      const fixture = useFixture()
      const first = await editRequestOpen(fixture, { attendees: ['dono'] })
      await fixture.ok(
        recordFeedback({ session: first.session.id, film: null }),
      )

      const out = await fixture.run(
        editSessionRequest(first.session.id, { moods: [], maxDuration: 110 }),
        undefined,
        AS_DONO,
      )

      expect(out.exitCode).not.toBe(0)
      expect(out.output).toMatchObject({ error: { code: 'closed_session' } })
    })

    test("the draft brings Com fulano's people (#649)", async () => {
      const fixture = useFixture()
      const first = await editRequestOpen(fixture, {
        attendees: ['dono'],
        withPeople: ['Q9000001'],
      })

      const draft = await fixture.ok(sessionRequestEditDraft(first.session.id))

      expect(draft.withPeople).toEqual(['Q9000001'])
    })
  })

  describe('editSessionRequest with the Presentes (#548)', () => {
    test('with no Presentes, the group stays', async () => {
      const fixture = useFixture()
      const first = await editRequestOpen(fixture, {
        attendees: ['dono', 'iara'],
        count: 3,
      })

      const edited = plain(
        await fixture.ok(
          editSessionRequest(first.session.id, { moods: [], request: 'outro' }),
          undefined,
          AS_DONO,
        ),
      )

      expect(edited.attendees).toEqual(['bruno', 'iara'])
    })
  })

  describe('editSessionRequest, with Só o que temos (#496)', () => {
    const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }

    test('the draft carries the services, and an edit without them turns it off', async () => {
      const fixture = useFixture()
      const first = plain(
        await fixture.ok(
          recommendSession({
            attendees: ['dono'],
            count: 5,
            onlyOurs: { services: [8] },
          }),
          TMDB,
        ),
      )
      const id = first.session.id

      const draft = await fixture.ok(sessionRequestEditDraft(id))
      expect(draft.onlyOurs).toEqual({ services: [8] })

      const kept = plain(
        await fixture.ok(editSessionRequest(id, draft), TMDB, AS_DONO),
      )
      expect(kept.constraints['only_ours']).toMatchObject({ services: [8] })

      const edited = plain(
        await fixture.ok(editSessionRequest(id, { moods: [] }), TMDB, AS_DONO),
      )
      expect(edited.constraints['only_ours']).toBeUndefined()
    })
  })

  describe('editSessionRequest, with the list filters (#988)', () => {
    test('the draft carries them, and an edit without them drops them', async () => {
      const fixture = useFixture()
      const filters = {
        include: { genres: ['Drama'] },
        exclude: { people: ['Q9000001'] },
        maxAgeRating: '16' as const,
      }
      const first = await editRequestOpen(fixture, {
        attendees: ['dono'],
        count: 5,
        filters,
      })
      const id = first.session.id

      const draft = await fixture.ok(sessionRequestEditDraft(id))
      expect(draft.filters).toEqual(filters)

      const kept = plain(
        await fixture.ok(editSessionRequest(id, draft), {}, AS_DONO),
      )
      expect(kept.constraints['list_filters']).toMatchObject(filters)

      const edited = plain(
        await fixture.ok(editSessionRequest(id, { moods: [] }), {}, AS_DONO),
      )
      expect(edited.constraints['list_filters']).toBeUndefined()
    })
  })
})

describe('sessions', () => {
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

  const sessionFile = (id: string) => doc('sessions', `${id}.md`)

  const readFile = (fixture: Fixture, id: string) => {
    const text = fixture.docs.read(sessionFile(id))
    const end = text.indexOf('\n---', 4)
    return {
      text,
      front: yamlToJson(parseYaml(text.slice(4, end))) as Record<
        string,
        unknown
      >,
      body: text.slice(end + 5).replace(/^\n+/u, ''),
    }
  }

  describe('recomendar opens the Session', () => {
    test('the logged-in Pessoa is the Dono of the request', async () => {
      const fixture = useFixture()
      const engine = makeEngine(fixture.vars)
      try {
        const out = await engine.run(
          recommendSession({ attendees: ['dono', 'bruno'] }),
          { owner: 'iara' },
        )
        expect(out.exitCode).toBe(0)
        const { session, attendees } = (
          out as Outcome<SessionRecommendation> & {
            exitCode: 0
          }
        ).output
        expect(attendees).toEqual(['iara', 'bruno'])
        expect(session.id).toBe('2026-11-20-bruno')
        expect(readFile(fixture, session.id).front['owner']).toBe('iara')
      } finally {
        await engine.dispose()
      }
    })
  })

  describe('sessoes-abertas', () => {
    test('a Session with Feedback is not listed', async () => {
      const fixture = useFixture()
      fixture.docs.write(
        sessionFile('2026-11-20-iara'),
        '---\ndate: 2026-11-20\nattendees: [bruno, iara]\nrule: {name: default}\n' +
          'chosen: tt9000302\nfeedback: {recorded_on: 2026-11-21, reactions: []}\n---\n',
      )

      expect(await fixture.ok(openSessions)).toEqual({ sessions: [] })
    })
  })

  describe('the Feedback’s Fatos in the database', () => {
    test('a reaction outside the list is invalid data', async () => {
      const fixture = useFixture()
      fixture.docs.write(
        sessionFile('x'),
        '---\ndate: 2026-11-20\nattendees: [bruno]\nrule: {name: default}\nchosen: tt9000302\n' +
          'feedback: {recorded_on: 2026-11-21, reactions: [{person: bruno, kind: report, reaction: amou}]}\n---\n',
      )

      expect((await fixture.run(reloadSessions)).output).toEqual({
        error: {
          code: 'invalid_data',
          message:
            "Sessão x: reação inválida {'person': 'bruno', 'kind': 'report', 'reaction': 'amou'}",
        },
      })
    })
  })

  // Tonight

  // Hoje é este (#398): once every Presente has voted, the Cartaz suggests the
  // first film of the group order with its Motivo; before that, only a Dono
  // who asks sees it (`waiting`), from the Votos so far or, with none, the
  // current order. A Dono among the Presentes confirms it, which records it
  // in the Session and closes the Votos.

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
  })

  describe('Surpreenda-me', () => {
    test('a told Session draws nothing', async () => {
      const fixture = useFixture()
      const { id, f, owner } = await open(fixture)
      await fixture.ok(
        recordFeedback({ session: id, film: f[0]! }),
        undefined,
        {
          owner,
        },
      )

      const refused = await fixture.run(
        surpriseDraw({ session: id, after: [] }),
        undefined,
        { owner },
      )

      expect(refused.output).toMatchObject({
        error: { code: 'closed_session' },
      })
    })
  })

  // Nominate

  const OWNER = { owner: 'bruno' }

  /** An open Session of Bruno and Iara with 3 films, and 3 films that pass
   * for them but are not on it. */
  const openWithOthers = async (fixture: ReturnType<typeof useFixture>) => {
    const opened = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'iara'], count: 3 }),
      undefined,
      OWNER,
    )
    const wider = await fixture.ok(
      // A film they saw would not pass the Session's "Só filmes que ninguém
      // viu", on by default (#996).
      recommend({ attendees: ['bruno', 'iara'], count: 12, unseen: true }),
    )
    const shown = new Set(opened.films.map((f) => f.id))
    const others = wider.films.filter((f) => !shown.has(f.id))
    return { opened, session: opened.session.id, others }
  }

  test('a nominated film blocked by a Veto is refused with the reason, and nothing changes', async () => {
    const fixture = useFixture()
    const { session, others } = await openWithOthers(fixture)
    const film = others[0]!
    await fixture.ok(
      personVeto({ person: 'iara', target: film.id, text: 'não vejo este' }),
    )

    const refused = await fixture.run(
      nominateFilm({ session, person: 'bruno', film: film.id }),
      undefined,
      OWNER,
    )

    expect(refused.output).toMatchObject({
      error: {
        code: 'invalid_usage',
        message: `${film.title}: Iara vetou este filme`,
      },
    })
    const { frontmatter } = await fixture.ok(readSession(session))
    expect(sessionVersions(frontmatter)).toHaveLength(1)
  })
})

describe('satisfaction', () => {
  // Satisfaction

  // Satisfação replaces the Crédito (ticket #176, map #169). Whoever left the
  // recent shared Sessions less satisfied weighs more in the default Regra.
  //
  // A reaction goes from 0 to 1 (a Nota n is (n − 0,5) / 4,5; a Relato gostou
  // 1, neutro 0,5, não gostou 0). Each Presente's satisfaction is the mean of
  // her reactions over the 5 latest group Sessions she shared with someone
  // here today. The disagreement is the highest satisfaction minus the
  // lowest. In the default Regra, u' = u − 0,25 × (highest − hers): with two
  // Presentes, the same as the Crédito's u − 0,5 × (average − hers).
  //
  // In the fixture Quim gave 5 to Ponte Aérea, 3,5 to Maré Baixa, 4,5 to
  // Barulho and 2 to Fronteira. With Bruno:
  // - As Horas Lentas pleases Bruno a lot and Quim little; Voo Noturno
  //   pleases both the same, less than As Horas Lentas pleases Bruno.
  // - Asfalto Quente pleases Quim and not Bruno; A Volta do Mar pleases Bruno
  //   and Quim little.

  /** The IMDb bonus of As Horas Lentas (7,4) would change the order without
   * the satisfaction, and so would the Decaimento of the Notas (#173): the
   * margins here are small, so only the satisfaction moves it. A floor of 1 keeps every Nota at its full
   * weight. */
  const useSatisfactionFixture = (): { fixture: Fixture; vars: Vars } => {
    const fixture = useFixture()
    const vars = weightsWith(
      fixture,
      '\nweight = 0.3\n\n[no_sad]',
      '\nweight = 0.0\n\n[no_sad]',
      [['floor = 0.25', 'floor = 1.0']],
    )
    return { fixture, vars }
  }

  const recommend = async (
    fixture: Fixture,
    vars: Vars,
    request: RecommendSessionRequest,
  ): Promise<Recommendation & { session: { id: string } }> =>
    JSON.parse(
      JSON.stringify(
        // The seen films stay, as the cases were measured: a Já visto weighs
        // nothing now (#996), so only the satisfaction moves them.
        await fixture.ok(recommendSession({ unseen: false, ...request }), vars),
      ),
    ) as Recommendation & { session: { id: string } }

  const titles = (out: Recommendation) => out.films.map((f) => f.title)

  const DONO_QUIM = { attendees: ['dono', 'quim'], count: 50 }

  const withFeedback = async (
    fixture: Fixture,
    vars: Vars,
    attendees: string[],
    reaction: Omit<FeedbackRequest, 'session' | 'film'>,
    chosen = 'Pequenos Milagres',
  ) => {
    const { session } = await recommend(fixture, vars, { attendees })
    await fixture.ok(
      recordFeedback({ session: session.id, film: chosen, ...reaction }),
      vars,
    )
  }

  describe('the satisfaction now', () => {
    test('the line no longer names the most satisfied, the Dono who looks either (#1358)', async () => {
      const { fixture, vars } = useSatisfactionFixture()
      await withFeedback(fixture, vars, ['dono', 'quim'], {
        ratings: ['dono=5', 'quim=1'],
      })

      const now = await fixture.ok(satisfactionNow(['bruno', 'quim']), vars)

      expect(now.people.map((p) => p.line)).toEqual([
        null,
        'Nas últimas noites, Quim gostou menos (deu 2 de 10 a Pequenos Milagres). A escolha puxa para o lado de Quim.',
      ])
    })
  })

  describe('the satisfaction', () => {
    test('with nobody behind, the film of who fell behind comes later', async () => {
      const { fixture, vars } = useSatisfactionFixture()

      const out = await recommend(fixture, vars, DONO_QUIM)

      expect(titles(out).indexOf('A Volta do Mar')).toBeLessThan(
        titles(out).indexOf('Asfalto Quente'),
      )
    })
  })

  /** A Session written straight into filmes-dados, as the Feedback leaves
   * it. */
  const writeSession = (
    fixture: Fixture,
    id: string,
    date: string,
    attendees: string[],
    ratings: Array<[string, number]>,
    chosen = 'tt9000601',
  ) => {
    const lines = ratings
      .map(([p, n]) => `    - {person: ${p}, kind: rating, rating: ${n}}\n`)
      .join('')
    fixture.docs.write(
      doc('sessions', `${id}.md`),
      `---\ndate: ${date}\nattendees: [${attendees.join(', ')}]\n` +
        'context: {request: null, max_duration: null, moods: [], constraints: []}\n' +
        `rule: {name: default}\nchosen: ${chosen}\nchosen_in_recommendation: null\n` +
        `feedback:\n  recorded_on: ${date}\n  reactions:\n${lines}` +
        'recommendation: []\n---\n## Recomendação\n',
    )
  }

  /** Bruno's Sessions with Quim, with Iara and alone, for the window. */
  const writeWindowSessions = (fixture: Fixture) => {
    // With Quim: in the oldest Bruno fell behind; in the next 5, a tie.
    writeSession(
      fixture,
      '2026-10-01-quim',
      '2026-10-01',
      ['bruno', 'quim'],
      [
        ['bruno', 0.5],
        ['quim', 5],
      ],
    )
    for (let day = 2; day < 7; day++)
      writeSession(
        fixture,
        `2026-10-0${day}-quim`,
        `2026-10-0${day}`,
        ['bruno', 'quim'],
        [
          ['bruno', 4],
          ['quim', 4],
        ],
      )
    // With Iara, and alone: Bruno fell behind, but none of it is with Quim.
    writeSession(
      fixture,
      '2026-11-01-iara',
      '2026-11-01',
      ['bruno', 'iara'],
      [
        ['bruno', 0.5],
        ['iara', 5],
      ],
    )
    writeSession(
      fixture,
      '2026-11-02-bruno',
      '2026-11-02',
      ['bruno'],
      [['bruno', 0.5]],
    )
  }

  describe('the satisfaction’s window', () => {
    test('looks at the 5 latest Sessions with someone here today', async () => {
      const { fixture, vars } = useSatisfactionFixture()
      writeWindowSessions(fixture)
      await fixture.ok(reloadSessions)

      const measured = async (attendees: string[]) => {
        const out = await recommend(fixture, vars, { attendees })
        return [out.satisfaction, out.disagreement]
      }
      // A 4 is 0,778.
      expect(await measured(['dono', 'quim'])).toEqual([
        { bruno: 0.7778, quim: 0.7778 },
        0,
      ])
      expect(await measured(['dono', 'iara'])).toEqual([
        { bruno: 0, iara: 1 },
        1,
      ])
      // With the three, each one's 5 latest shared with someone here: Bruno's
      // are the one with Iara and 4 ties with Quim; Quim's, the 5 ties.
      expect(await measured(['dono', 'quim', 'iara'])).toEqual([
        { bruno: 0.6222, quim: 0.7778, iara: 1 },
        0.3778,
      ])
    })
  })

  // Seen check answer

  // Quem já viu? answered (#543): a Presente below the Nota minimum marks,
  // on the Session's grid, the films she has seen; "Pronto" records them in
  // one commit (`recordSeenBatch`) and redoes the Session keeping the
  // Mantidos, so the next version has none of them, on screen or not.

  // Bruno has 11 Notas: with a minimum of 10 he has his own scale, and Teo,
  // with none, is below it.
  const own = (fixture: Fixture) =>
    weightsWith(fixture, 'min_ratings = 20', 'min_ratings = 10')

  const OWNER = { owner: 'bruno' }

  const open = async (fixture: Fixture) =>
    fixture.ok(
      recommendSession({ attendees: ['dono', 'teo'], count: 3 }),
      own(fixture),
      OWNER,
    )

  describe('answerSeenCheck', () => {
    test('a film on the screen she had already seen leaves too', async () => {
      const fixture = useFixture()
      const opened = await open(fixture)
      const film = opened.films[0]!.id
      const answer = {
        session: opened.session.id,
        person: 'teo',
        films: [{ film }],
      }
      await fixture.ok(recordSeenBatch(answer), own(fixture))

      const answered = await fixture.ok(
        answerSeenCheck(answer),
        own(fixture),
        OWNER,
      )

      expect(answered.added).toBe(0)
      expect(answered.redone!.films.map((f) => f.id)).not.toContain(film)
    })
  })

  // Seen check sagas

  // Quem já viu? by saga (#1491): when 2 or more of a Presente's films are of
  // one Saga, `seenCheck` names it, with the whole saga in release order and
  // what she has seen of it, so the grid shows them as one cover.

  test('two films of the Trilogia do Cais in the grid come as its saga, whole', async () => {
    const fixture = useFixture()
    // Bruno, with 11 Notas, has his own scale; Teo and Rosa are below it.
    const weights = weightsWith(fixture, 'min_ratings = 20', 'min_ratings = 10')
    const opened = await fixture.ok(
      recommendSession({ attendees: ['dono', 'teo', 'rosa'], count: 3 }),
      weights,
      {
        owner: 'bruno',
      },
    )
    const check = await fixture.ok(seenCheck(opened.session.id), weights)
    const rosa = check.people.find((p) => p.person === 'rosa')!
    expect(rosa.sagas).toHaveLength(1)
    const [cais] = rosa.sagas
    expect(cais).toMatchObject({
      id: 'Q9016501',
      label: 'Trilogia do Cais',
      listed: ['tt9016501', 'tt9016504'],
    })
    for (const film of cais!.listed)
      expect(rosa.films.map((f) => f.id)).toContain(film)
    // All four, not only the grid's, with what she saw of it.
    expect(cais!.films.map((f) => f.id)).toEqual([
      'tt9016501',
      'tt9016502',
      'tt9016503',
      'tt9016504',
    ])
    expect(cais!.films.some((f) => f.seen)).toBe(true)
    // Teo has the same two films and has seen none of the saga.
    const teo = check.people.find((p) => p.person === 'teo')!
    expect(teo.sagas[0]?.films.every((f) => !f.seen)).toBe(true)
  })

  // Seen gestures

  // Vi e gostei / Vi e não gostei (#378): the swipe's up and down. The film
  // leaves the group list at once, like the Cartaz's Já vi, and becomes a Já
  // visto plus a Declarado without a number for that Presente. The Dono's go
  // into her file at once; a guest's wait in the Session for the Dono's yes,
  // next to the Perguntas par a par.

  const front = (fixture: Fixture, id: string) => {
    const text = fixture.docs.read(doc('sessions', `${id}.md`))
    return yamlToJson(
      parseYaml(text.slice(4, text.indexOf('\n---', 4))),
    ) as Record<string, any>
  }

  /** A Session of the Dono and Iara, opened by the Dono. */
  const seenGesturesOpen = async (fixture: Fixture) => {
    const out = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'] }),
    )
    const id = out.session.id
    return {
      id,
      f: out.films.map((film) => film.id),
      titles: out.films.map((film) => film.title),
      owner: String(front(fixture, id).owner),
    }
  }

  const vote = async (fixture: Fixture, request: CastVotesRequest) =>
    JSON.parse(
      JSON.stringify(await fixture.ok(castVotes(request))),
    ) as CastVotes

  const redo = async (
    fixture: Fixture,
    session: string,
    keep: readonly string[],
  ) =>
    JSON.parse(
      JSON.stringify(
        await fixture.ok(
          recommendSession({
            session,
            attendees: ['dono', 'iara'],
            keep: [keep.join(',')],
          }),
        ),
      ),
    ) as SessionRecommendation

  describe('seen gestures', () => {
    test('a discarded guest’s gesture writes no taste and the film stays out', async () => {
      const fixture = useFixture()
      const { id, f } = await seenGesturesOpen(fixture)
      const before = await fixture.ok(personView('iara'))
      const out = await vote(fixture, {
        session: id,
        person: 'iara',
        version: 1,
        votes: [],
        seen: [{ film: f[4]!, reaction: 'like' }],
      })

      await fixture.ok(
        decidePairwise({ session: id, person: 'iara', record: false }),
      )

      expect(await fixture.ok(personView('iara'))).toEqual(before)
      expect(await fixture.ok(pairwiseAnswers(id))).toEqual([])
      const redone = await redo(fixture, id, out.keep)
      expect(redone.films.map((film) => film.id)).not.toContain(f[4])
    })
  })

  // Trakt

  type Token = Awaited<ReturnType<TraktConnection['accessToken']>>

  const setup = async (
    fixture: Fixture,
    token: (person: string) => Token = (person) =>
      person === 'iara' ? 'fixture-token' : null,
  ) => {
    const open = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara', 'teo'] }),
    )
    const { id } = open.session
    const seen = 'tt9001101'
    const { position } = open.films.find((film) => film.id === seen)!
    const reply = await fixture.ok(
      answerBillboard({
        session: id,
        text: `#cartaz ${id} v1\n${position} ${seen} · já vi: iara=8\n`,
      }),
    )
    expect(reply.seen).toEqual([
      expect.objectContaining({ person: 'iara', film: seen, rating: 4 }),
    ])
    // Each recording matches the POST path and exact JSON body; no request
    // reaches the network. Iara consented, Bruno and Teo did not.
    const accessToken = vi.fn<TraktConnection['accessToken']>(async (person) =>
      token(person),
    )
    const engine = makeEngine(
      {
        ...fixture.vars,
        FILMES_GRAVACOES: join(ROOT, 'tests/fixture/gravacoes'),
      },
      { trakt: { clientId: 'fixture', accessToken } },
    )
    return { engine, id, accessToken }
  }

  test('a Nota added later sends only hers (#579)', async () => {
    const { engine, id, accessToken } = await setup(useFixture())
    try {
      const first = { session: id, film: 'tt9000203', ratings: ['iara=9/10'] }
      expect(await engine.run(recordFeedback(first))).toMatchObject({
        exitCode: 0,
      })
      accessToken.mockClear()
      // The film is in everyone's history already: only Teo's new Nota is
      // due, and Teo did not consent.
      const outcome = await engine.run(
        addReaction({
          session: id,
          person: 'teo',
          film: 'tt9000203',
          rating: 7,
        }),
      )
      expect(outcome).toMatchObject({ exitCode: 0, output: { recorded: true } })
      expect(accessToken.mock.calls.map(([person]) => person)).toEqual(['teo'])
    } finally {
      await engine.dispose()
    }
  })
})

test('repeatSession opens a new Sessão with the group, the request and the Casa of the old one (#2944)', async () => {
  const fixture = useFixture()
  const owner = { owner: 'bruno' }
  const asked = {
    attendees: ['bruno', 'iara'],
    household: 'casa-do-bruno',
    moods: ['leve'],
    maxDuration: 110,
    count: 3,
  }
  const first = await fixture.ok(recommendSession(asked), {}, owner)
  const again = await fixture.ok(
    repeatSession(first.session.id),
    { FILMES_HOJE: '2026-11-25' },
    owner,
  )
  expect(again.session.id).toBe('2026-11-25-iara')
  const { frontmatter } = await fixture.ok(readSession(again.session.id))
  expect(yamlToJson(frontmatter)).toMatchObject({
    attendees: ['bruno', 'iara'],
    household: 'casa-do-bruno',
    context: { moods: ['leve'], max_duration: 110 },
  })
})
