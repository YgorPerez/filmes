import { writeFileSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  answerGroupPick,
  decidePairwise,
  groupPickQuestion,
  pairwiseAnswers,
  readFilmGroups,
  resolvePerson,
  recommendSession,
  recordFeedback,
  billboardModel,
  castVotes,
  reopenVotes,
  sessionTonight,
  type CastVotes,
  type EngineServices,
  type Run,
  editSessionAttendees,
  guestImportAuthor,
  importLetterboxd,
  joinSession,
  redoForGuest,
  parseYaml,
  sessionByCode,
  sessionJoinCode,
  yamlToJson,
  answerBillboard,
  openSessions,
  personSeen,
  personState,
  personVeto,
  readSession,
  type RecommendSessionRequest,
  type SessionRecommendation,
  sessionRedoRequest,
  latestVotes,
  nextDeck,
  sharedResponses,
  undoNo,
  billboard,
  nominateFilm,
  sessionRequestEditDraft,
  personView,
  type CastVotesRequest,
  turnSize,
  answerPairwise,
  consult,
  pairwiseQuestions,
  personRate,
  rebuild,
  recommend,
} from '../../src/index.ts'
import { doc, useFixture, type Fixture, ROOT } from '../fixture.ts'
import { type Effect, Random } from 'effect'
import { zipOf } from '../imports/zip.ts'
import { linkedFilms, weightsWith } from '../recommendation/support.ts'

describe('group pick', () => {
  // Group pick

  // Escolha de grupo [group pick] (#415): before the Perguntas par a par, a
  // Presente with few Notas picks, through the Link da Sessão, up to 3 groups
  // of `config/film_groups.toml` that are most like her, or none. The answer
  // waits in the Session with her pairwise answers; recorded, each group is
  // an Escolha de grupo in her file, and its films are weak seeds of the
  // MovieLens neighbourhood: no Nota, no Já visto.

  /** Groups over the fixture's films, one out of the Catálogo: the repo's are
   * real films, which the fixture's Catálogo does not have, and the fixture's
   * own (`tests/fixture/config/`) are all in it. */
  const GROUPS = `
[tides]
name = "Faróis e marés"
films = ["tt9000101", "tt9000103", "tt9000102"]
labels = ["litorâneo", "melancólico", "contemplativo"]

[noise]
name = "Barulho e fronteira"
films = ["tt9000303", "tt9000401", "tt9000501"]
labels = ["urbano", "tenso", "seco"]

[outside]
name = "Fora do Catálogo"
films = ["tt9000101", "tt0000001", "tt9000102"]
labels = ["um", "dois", "três"]
`

  const withGroups = (fixture: Fixture, groups = GROUPS) =>
    writeFileSync(join(fixture.config, 'film_groups.toml'), groups)

  const open = async (fixture: Fixture) =>
    (
      await fixture.ok(
        recommendSession({ attendees: ['dono', 'teo', 'quim'], count: 2 }),
        {},
        { owner: 'bruno' },
      )
    ).session.id

  const pick = (
    fixture: Fixture,
    session: string,
    person: string,
    groups: string[],
  ) => fixture.run(answerGroupPick({ session, person, groups }))

  describe('readFilmGroups', () => {
    test('a group without 3 films is invalid_config', async () => {
      const fixture = useFixture()
      withGroups(
        fixture,
        '[short]\nname = "Curto"\nfilms = ["tt9000101"]\nlabels = ["a", "b", "c"]\n',
      )
      const read = await fixture.run(readFilmGroups)
      expect(read.output).toMatchObject({ error: { code: 'invalid_config' } })
    })
  })

  describe('groupPickQuestion', () => {
    test('when no group has all its films in the Catálogo, nobody is asked', async () => {
      const fixture = useFixture()
      withGroups(fixture, GROUPS.slice(GROUPS.indexOf('[outside]')))
      const session = await open(fixture)
      expect(
        await fixture.ok(groupPickQuestion({ session, person: 'teo' })),
      ).toBeNull()
    })
  })

  describe('decidePairwise', () => {
    test("the Dono's no discards the groups: nothing in her file", async () => {
      const fixture = useFixture()
      withGroups(fixture)
      const session = await open(fixture)
      await pick(fixture, session, 'teo', ['tides', 'noise'])
      const before = await fixture.ok(resolvePerson('teo'))

      expect(
        await fixture.ok(
          decidePairwise({ session, person: 'teo', record: false }),
          {},
          { owner: 'bruno' },
        ),
      ).toEqual({
        person: 'teo',
        added: 0,
      })
      expect((await fixture.ok(resolvePerson('teo'))).body).toBe(before.body)
      expect(await fixture.ok(pairwiseAnswers(session))).toEqual([])
      const file = fixture.docs.read(doc('sessions', `${session}.md`))
      expect(file).toContain('discarded_on')
    })
  })

  // Match

  // The match of the Votos (#1511): everyone votes on the same N films, a
  // film one Presente's não took out is replaced by the next one, and the
  // first film every Presente said yes to ends the voting as tonight's film.
  // A Dono among the Presentes undoes it, which opens the Votos again.

  const matchOpen = async (fixture: Fixture, attendees = ['dono', 'iara']) => {
    const out = await fixture.ok(recommendSession({ attendees }))
    const model = await fixture.ok(billboardModel({ session: out.session.id }))
    return {
      id: out.session.id,
      f: out.films.map((film) => film.id),
      owner: model.attendees.find((p) => p.slug !== 'iara' && p.slug !== 'teo')!
        .slug,
    }
  }

  const vote = (
    fixture: Fixture,
    session: string,
    person: string,
    yes: ReadonlyArray<string>,
    no: ReadonlyArray<string> = [],
    version = 1,
  ): Promise<CastVotes> =>
    fixture.ok(
      castVotes({
        session,
        person,
        version,
        votes: [
          ...yes.map((film) => ({ film, vote: 'yes' as const })),
          ...no.map((film) => ({ film, vote: 'no' as const })),
        ],
      }),
    )

  describe('the match', () => {
    test('the Votos close at the first film every Presente said yes to, in the screen’s order', async () => {
      const fixture = useFixture()
      const { id, f, owner } = await matchOpen(fixture, ['dono', 'iara', 'teo'])
      await vote(fixture, id, 'iara', [f[1]!, f[3]!])
      // Teo has not voted: no match yet.
      const second = await vote(fixture, id, owner, [f[3]!, f[1]!])
      expect(second.match).toBeNull()

      const third = await vote(fixture, id, 'teo', [f[3]!, f[1]!])

      expect(third.match?.film).toBe(f[1])
      expect(await fixture.ok(sessionTonight(id))).toMatchObject({
        film: f[1],
        confirmed: true,
        match: true,
      })
      const model = await fixture.ok(billboardModel({ session: id }))
      expect(model.tonight).toMatchObject({ film: f[1], match: true })
      const late = await fixture.run(
        castVotes({
          session: id,
          person: 'iara',
          version: 1,
          votes: [{ film: f[4]!, vote: 'yes' }],
        }),
      )
      expect(late.output).toMatchObject({ error: { reason: 'votes_closed' } })
    })
  })

  describe('undoing the match', () => {
    test('a Dono undoes the match: the Votos open, and that film is never a match again', async () => {
      const fixture = useFixture()
      const { id, f, owner } = await matchOpen(fixture)
      await vote(fixture, id, 'iara', [f[1]!, f[2]!])
      await vote(fixture, id, owner, [f[1]!])

      const undone = await fixture.ok(reopenVotes({ session: id }), undefined, {
        owner,
      })

      expect(undone.film).toBe(f[1])
      expect(await fixture.ok(sessionTonight(id))).toMatchObject({
        confirmed: false,
      })
      // Her Votos again, f[1] with them: only f[2] can be the match now.
      const again = await vote(fixture, id, owner, [f[1]!, f[2]!])
      expect(again.match?.film).toBe(f[2])
    })
  })

  // Guest

  // A guest on the Link da Sessão becomes a Pessoa (#399): "Não estou na
  // lista" creates her, marks her the Session's guest and redoes the Session
  // with her among the Presentes. A guest may then import her own Letterboxd
  // from the link, signed by the Session's Dono, and the Session is redone
  // with her taste.

  const OWNER = { owner: 'bruno' }

  const guestOpen = async (fixture: Fixture) =>
    fixture.ok(
      recommendSession({ attendees: ['bruno', 'iara'], count: 3 }),
      undefined,
      OWNER,
    )

  const errorOf = async <A, E>(
    fixture: Fixture,
    effect: Effect.Effect<A, E, EngineServices | Run>,
  ) => (await fixture.run(effect)).output

  describe('joinSession', () => {
    test('refuses a name that finds another Pessoa, an empty one and a closed Session', async () => {
      const fixture = useFixture()
      const first = await guestOpen(fixture)
      const session = first.session.id

      expect(
        await errorOf(fixture, joinSession({ session, name: 'Teo' })),
      ).toMatchObject({ error: { code: 'person_exists' } })
      expect(
        await errorOf(fixture, joinSession({ session, name: '   ' })),
      ).toMatchObject({
        error: { code: 'invalid_usage', reason: 'name_required' },
      })
      expect(
        await errorOf(fixture, joinSession({ session, name: 'x'.repeat(41) })),
      ).toMatchObject({
        error: { code: 'invalid_usage', reason: 'name_too_long' },
      })

      await fixture.ok(
        recordFeedback({ session, film: first.films[0]!.id }),
        undefined,
        OWNER,
      )
      expect(
        await errorOf(fixture, joinSession({ session, name: 'Marina' })),
      ).toMatchObject({
        error: { code: 'closed_session' },
      })
    })
  })

  const OLGA = join(ROOT, 'tests/fixture/letterboxd/olga')

  const olgaZip = () =>
    zipOf(
      readdirSync(OLGA)
        .filter((name) => name.endsWith('.csv'))
        .sort()
        .map((name) => [name, readFileSync(join(OLGA, name))] as const),
    )

  describe('guest imports during an open Session', () => {
    test('only a guest of the open Session imports, signed by its Dono, and the Session is redone', async () => {
      const fixture = useFixture()
      const session = (await guestOpen(fixture)).session.id
      await fixture.ok(joinSession({ session, name: 'Olga' }))

      expect(
        await errorOf(fixture, guestImportAuthor({ session, person: 'iara' })),
      ).toMatchObject({
        error: { code: 'invalid_usage', reason: 'not_guest' },
      })
      const author = await fixture.ok(
        guestImportAuthor({ session, person: 'olga' }),
      )
      expect(author.name).toBe('Bruno')

      const imported = await fixture.ok(
        importLetterboxd({
          person: 'olga',
          original: 'letterboxd-olga-2026-11-20-utc.zip',
          content: olgaZip(),
          author,
        }),
      )
      expect(imported.changes.newRatings).toBeGreaterThan(0)
      const redone = await fixture.ok(redoForGuest({ session, person: 'olga' }))
      expect(redone).toMatchObject({
        session: { id: session, version: 3 },
        attendees: ['bruno', 'iara', 'olga'],
      })

      await fixture.ok(
        editSessionAttendees(session, ['bruno', 'iara']),
        undefined,
        OWNER,
      )
      expect(
        await errorOf(fixture, guestImportAuthor({ session, person: 'olga' })),
      ).toMatchObject({
        error: { reason: 'not_guest' },
      })
    })
  })

  // Join code

  // The join code (#646): an open Session's six characters, typed on
  // `/participar` from a TV browser or a borrowed phone instead of the link.

  const file = (id: string) => doc('sessions', `${id}.md`)

  const frontOf = (fixture: Fixture, id: string) => {
    const text = fixture.docs.read(file(id))
    return yamlToJson(parseYaml(text.slice(4, text.indexOf('\n---', 4)))) as {
      join_code?: string
    }
  }

  /** Opens a Session; with `seed`, every random draw is the seed's. */
  const joinCodeOpen = async (
    fixture: Fixture,
    attendees: string[],
    seed?: number,
  ) => {
    const opening = recommendSession({ attendees, count: 2 })
    const out = await fixture.ok(
      seed === undefined ? opening : opening.pipe(Random.withSeed(seed)),
    )
    return out.session.id
  }

  const codeOf = (fixture: Fixture, id: string) => {
    const code = frontOf(fixture, id).join_code
    if (code === undefined) throw new Error(`no join code in ${id}`)
    return code
  }

  describe('the join code', () => {
    test('an open Session from before the code gets one on demand, once', async () => {
      const fixture = useFixture()
      const id = await joinCodeOpen(fixture, ['dono', 'iara'])
      const path = file(id)
      fixture.docs.write(
        path,
        fixture.docs.read(path).replace(/^join_code: .*\n/mu, ''),
      )

      const code = await fixture.ok(sessionJoinCode(id))

      expect(code).toMatch(/^[A-Z2-9]{6}$/u)
      expect(codeOf(fixture, id)).toBe(code)
      expect(await fixture.ok(sessionJoinCode(id))).toBe(code)
      expect(await fixture.ok(sessionByCode(code ?? ''))).toEqual({
        status: 'open',
        session: id,
      })
    })
  })

  // All yes

  // Todos toparam (#647): a film every Presente sent a yes to, that no one
  // swapped or saw. The first one is the match (#1511), which closes the
  // Votos at once; so they show once a Dono undid the match.

  const allYesOpen = async (fixture: Fixture, attendees = ['dono', 'iara']) => {
    const out = await fixture.ok(recommendSession({ attendees }))
    const model = await fixture.ok(billboardModel({ session: out.session.id }))
    return {
      id: out.session.id,
      f: out.films.map((film) => film.id),
      owner: model.attendees.find((p) => p.slug !== 'iara')!.slug,
    }
  }

  const allYesVote = (
    fixture: Fixture,
    session: string,
    person: string,
    yes: ReadonlyArray<string>,
    no: ReadonlyArray<string> = [],
  ) =>
    fixture.ok(
      castVotes({
        session,
        person,
        version: 1,
        votes: [
          ...yes.map((film) => ({ film, vote: 'yes' as const })),
          ...no.map((film) => ({ film, vote: 'no' as const })),
        ],
      }),
    )

  const reopen = (fixture: Fixture, session: string, owner: string) =>
    fixture.ok(reopenVotes({ session }), undefined, { owner })

  const allYes = async (fixture: Fixture, id: string) =>
    (await fixture.ok(sessionTonight(id)))?.allYes

  describe('Todos toparam', () => {
    test('several: in the group order', async () => {
      const fixture = useFixture()
      const { id, f, owner } = await allYesOpen(fixture)
      await allYesVote(fixture, id, 'iara', [f[3]!, f[1]!])
      await allYesVote(fixture, id, owner, [f[3]!, f[1]!])
      await reopen(fixture, id, owner)

      expect(await allYes(fixture, id)).toEqual([f[1], f[3]])
    })
  })
})

describe('redo', () => {
  type Out = SessionRecommendation

  const recommend = async (
    fixture: Fixture,
    request: RecommendSessionRequest,
  ): Promise<Out> =>
    JSON.parse(
      JSON.stringify(await fixture.ok(recommendSession(request))),
    ) as Out

  const redoIds = (out: Out) => out.films.map((f) => f.id)

  describe('recomendar --sessao (test_refazer_sessao)', () => {
    test('a Session that does not exist is an error and opens none', async () => {
      const fixture = useFixture()

      const outcome = await fixture.run(
        recommendSession({ attendees: ['dono'], session: '2026-11-20-bruno' }),
      )

      expect(outcome.output).toMatchObject({
        error: { code: 'unknown_session' },
      })
      const { sessions } = await fixture.ok(openSessions)
      expect(sessions).toEqual([])
    })
  })

  const openAlone = async (fixture: Fixture, attendees = ['dono']) => {
    const first = await recommend(fixture, { attendees })
    return { first, id: first.session.id }
  }

  describe('regenerating with kept films (test_regerar_mantidos)', () => {
    test('a new Veto removes the kept film and a new Declarado does not', async () => {
      const fixture = useFixture()
      const { first, id } = await openAlone(fixture)
      const f = first.films
      await fixture.ok(
        personVeto({
          person: 'dono',
          text: 'não vejo esse de jeito nenhum',
          target: f[0]!.id,
        }),
      )
      await fixture.ok(
        personState({
          person: 'dono',
          text: 'detestei o trailer',
          target: f[2]!.id,
          reaction: 'hate',
        }),
      )

      const redone = await recommend(fixture, {
        attendees: ['dono'],
        session: id,
        keep: [`${f[0]!.id},${f[2]!.id}`],
        // A Declarado about the film is a Já visto, which "Só filmes que
        // ninguém viu" would take (#996): off, only the new taste is tested.
        unseen: false,
      })

      expect(redone.kept).toEqual([f[2]!.id])
      expect(redone.films[2]!.id).toBe(f[2]!.id)
      expect(redone.dropped).toContainEqual({
        position: 1,
        id: f[0]!.id,
        title: f[0]!.title,
        cause: 'veto',
        person: 'bruno',
        text: 'não vejo esse de jeito nenhum',
      })
      expect(
        redone.warnings.some(
          (w) => w.includes(f[0]!.title) && w.includes(' saiu: '),
        ),
      ).toBe(true)
    })
  })

  const DONO_IARA = ['dono', 'iara']

  const redoMany = (
    fixture: Fixture,
    session: string,
    more: Partial<RecommendSessionRequest> = {},
  ) =>
    recommend(fixture, { attendees: DONO_IARA, count: 100, session, ...more })

  describe('out of the Session (test_fora_da_sessao)', () => {
    test('a Já vi of whoever arrived in this refazer removes the film', async () => {
      const fixture = useFixture()
      const first = await recommend(fixture, { attendees: ['dono'] })
      const seen = first.films[0]!.id
      await fixture.ok(personSeen({ person: 'iara', film: seen }))

      const second = await redoMany(fixture, first.session.id)

      expect(redoIds(second)).not.toContain(seen)
      expect(second.constraints['out_of_session']?.['seen']).toBe(1)
    })
  })

  const openTen = async (
    fixture: Fixture,
    more: Partial<RecommendSessionRequest> = {},
  ) => {
    const first = await recommend(fixture, {
      attendees: ['dono'],
      count: 10,
      ...more,
    })
    return { first, id: first.session.id }
  }

  const redoTen = (
    fixture: Fixture,
    session: string,
    more: Partial<RecommendSessionRequest> = {},
  ) => recommend(fixture, { attendees: ['dono'], count: 10, session, ...more })

  describe('the similar in the Session (test_parecido_na_sessao)', () => {
    test('noSimilar outside a Session is invalid usage', async () => {
      const fixture = useFixture()

      const outcome = await fixture.run(
        recommendSession({ attendees: ['dono'], noSimilar: true }),
      )

      expect(outcome.exitCode).toBe(2)
      expect(JSON.stringify(outcome.output)).toContain('--sem-parecido')
    })
  })

  describe('the Clima in the Session (#179)', () => {
    test('the same Climas, in another order or case, keep the list', async () => {
      const fixture = useFixture()
      const { first, id } = await openTen(fixture, { moods: ['leve', 'tenso'] })
      const stays = first.films[1]!.id

      const second = await redoTen(fixture, id, {
        moods: ['Tenso', 'leve'],
        keep: [stays],
      })

      expect(second.kept).toEqual([stays])
    })
  })

  describe('sessionRedoRequest', () => {
    test('an unknown Session is an error', async () => {
      const outcome = await useFixture().run(sessionRedoRequest('nenhuma'))
      expect(outcome.exitCode).not.toBe(0)
      expect(outcome.output).toMatchObject({
        error: { code: 'unknown_session' },
      })
    })
  })

  // Reuse

  // Opening a Session is idempotent (#547): an open that repeats one from a
  // moment ago, or finds an open Session of today with no version yet,
  // returns that Session instead of creating another.

  const sessionsIn = (fixture: Fixture) =>
    fixture.docs
      .list('sessions')
      .filter((f) => f.endsWith('.md'))
      .map((f) => f.slice('sessions/'.length))

  describe('opening a Session is idempotent', () => {
    test('the same request again a moment later returns the same Session', async () => {
      const fixture = useFixture()
      const request = { attendees: ['dono', 'iara'], request: 'algo leve' }

      const first = await fixture.ok(recommendSession(request))
      const second = await fixture.ok(recommendSession(request))

      expect(second.session).toEqual(first.session)
      expect(second.reused).toBe(true)
      expect(first.reused).toBeUndefined()
      expect(second.films.map((f) => f.id)).toEqual(
        first.films.map((f) => f.id),
      )
      expect(sessionsIn(fixture)).toEqual(['2026-11-20-iara.md'])
    })
  })

  // Bring back

  // Trazer de volta (#538, map #454): the Cartaz lists what a tag Restrição
  // took out of the top (`removed` of the version, #537) and the Dono brings
  // a film back. The text carries `trazer: <id>`; the redo puts the film in
  // the Session's Exceções and adds it at the end of the list, keeping the
  // rest. Fixture: Pequenos Milagres has "sad" by 5 users in tags.csv, Deserto
  // Branco "tearjerker" 0.6 in the Tag Genome (see no-sad.test.ts).

  const PEQUENOS_MILAGRES = 'tt9000601'

  const DESERTO_BRANCO = 'tt9000701'

  const openSad = (fixture: Fixture) =>
    fixture.ok(recommendSession({ attendees: ['dono'], noSad: true }))

  test('the Cartaz shows what a tag Restrição took out, by Restrição, with the tag label', async () => {
    const fixture = useFixture()
    const first = await openSad(fixture)

    const model = await fixture.ok(
      billboardModel({ session: first.session.id }),
    )

    const [group] = model.removed ?? []
    expect(group?.constraint).toBe('no_sad')
    expect(group?.text).toMatch(/^\d+ tirados? por nada triste$/)
    expect(group?.films).toEqual(
      expect.arrayContaining([
        // Each tag by its pt-BR label in config/tag_labels.toml.
        { id: PEQUENOS_MILAGRES, title: 'Pequenos Milagres', tag: 'triste' },
        { id: DESERTO_BRANCO, title: 'Deserto Branco', tag: 'de chorar' },
      ]),
    )
  })

  test('a film the version did not remove is not brought back, with a warning', async () => {
    const fixture = useFixture()
    const first = await openSad(fixture)
    const id = first.session.id

    const reply = await fixture.ok(
      answerBillboard({ session: id, text: `#cartaz ${id} v1\ntrazer: tt1\n` }),
    )

    expect(reply.bringBack).toEqual([])
    expect(reply.regenerate).toBe(false)
    expect(reply.warnings.join('\n')).toContain('trazer tt1 ignorado')
  })

  // Undo no

  // Each não saved at once, and its Desfazer (#1586): a single não is her
  // Trocado and redoes the Session; `undoNo` takes it back, and the film is
  // back for the next version.

  const open = async (fixture: Fixture) => {
    const out = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'] }),
    )
    return { id: out.session.id, f: out.films.map((film) => film.id) }
  }

  const undoNoFront = (fixture: Fixture, id: string) => {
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

  const undoNoIds = (out: SessionRecommendation) =>
    out.films.map((film) => film.id)

  describe('a single não (#1586)', () => {
    test('is her Trocado at once, and the next version goes on without it', async () => {
      const fixture = useFixture()
      const { id, f } = await open(fixture)

      const cast = await no(fixture, id, 'iara', f[1]!)

      expect(cast.regenerate).toBe(true)
      expect(cast.turnDone).toBe(false)
      expect(undoNoFront(fixture, id).swapped).toEqual([f[1]])
      const next = await redo(fixture, id, cast.keep)
      expect(undoNoIds(next)).not.toContain(f[1])
      expect(undoNoIds(next)).toHaveLength(f.length)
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
      expect(undoNoFront(fixture, id).swapped ?? []).toEqual([])
      const { frontmatter } = await fixture.ok(readSession(id))
      expect(latestVotes(frontmatter, 'iara').has(f[1]!)).toBe(false)
      // She is dealt it again.
      expect(nextDeck(frontmatter, 'iara').map((film) => film.id)).toContain(
        f[1],
      )
    })
  })
})

describe('shortfall', () => {
  const recommend = (fixture: Fixture, request: RecommendSessionRequest) =>
    fixture.ok(recommendSession(request))

  const front = (fixture: Fixture, id: string) => {
    const text = fixture.docs.read(doc('sessions', `${id}.md`))
    return yamlToJson(
      parseYaml(text.slice(4, text.indexOf('\n---', 4))),
    ) as Record<string, any>
  }

  const ids = (out: { films: ReadonlyArray<{ id: string }> }) =>
    out.films.map((film) => film.id)

  test('without a Parecido, the strip says only how many passed', async () => {
    const fixture = useFixture()
    const out = await recommend(fixture, {
      attendees: ['dono'],
      count: 10,
      maxDuration: 86,
    })
    const cartaz = await fixture.ok(billboard({ session: out.session.id }))

    expect(out.films).toHaveLength(1)
    expect(cartaz.billboard.shortfall).toBe(
      'Só 1 filme passou nas Restrições, dos 10 pedidos.',
    )
  })

  // Director cap

  // At most 2 films per director (#1115, map #1070): in a Session's list, a
  // third film by a director already there twice goes below the list, and the
  // next film takes its place. It only reorders: a short list still fills.

  const directorsOf = (() => {
    const byFilm = new Map<string, string[]>()
    const rows = readFileSync(
      join(ROOT, 'tests/fixture/catalogo/arestas.csv'),
      'utf8',
    )
      .trim()
      .split('\n')
      .slice(1)
    for (const row of rows) {
      const [film, predicate, entity] = row.split(',')
      if (predicate !== 'diretor' || film === undefined || entity === undefined)
        continue
      byFilm.set(film, [...(byFilm.get(film) ?? []), entity])
    }
    return (film: string) => byFilm.get(film) ?? []
  })()

  const HELENA = 'Q9000001'

  const helenaIn = (films: ReadonlyArray<{ id: string }>) =>
    films.filter(({ id }) => directorsOf(id).includes(HELENA)).map((f) => f.id)

  test('the cap never shortens a list: with only one director left, her films fill it', async () => {
    const fixture = useFixture()
    const out = await fixture.ok(
      recommendSession({ attendees: ['iara'], withPeople: [HELENA], count: 4 }),
    )

    expect(out.films).toHaveLength(4)
    expect(helenaIn(out.films)).toHaveLength(4)
    expect(out.shortfall).toBeUndefined()
  })

  test('an Indicação is never removed by the cap', async () => {
    const fixture = useFixture()
    const owner = { owner: 'vera' }
    const opened = await fixture.ok(
      recommendSession({ attendees: ['vera'], count: 10 }),
      undefined,
      owner,
    )
    expect(helenaIn(opened.films)).toHaveLength(2)
    const third = [
      'tt9000101',
      'tt9000102',
      'tt9000103',
      'tt9000104',
      'tt9000105',
    ].find((id) => !opened.films.some((f) => f.id === id))!

    const redone = await fixture.ok(
      nominateFilm({ session: opened.session.id, person: 'vera', film: third }),
      undefined,
      owner,
    )

    expect(redone.films.map((f) => f.id)).toContain(third)
    expect(helenaIn(redone.films)).toHaveLength(3)
  })

  // Tag removed

  // What a tag Restrição removed, and the Session's Exceções (#537, map
  // #454): the version records the films `no_sad`, `no_slow`, `no_mood`,
  // `no_violence` and the tag Vetos took out among those that would reach the
  // first `[constraints] on_demand_reach` places, with the tag that took each.
  // A film in the Session's `exceptions` passes every tag Restrição, and a
  // Mantido everyone voted yes to survives a tag Restrição a redo adds.
  // Fixture: Pequenos Milagres has "sad" by 5 users in tags.csv; Deserto
  // Branco "tearjerker" 0.6 in the Tag Genome; Fim de Tarde has the Holocaust
  // as Wikidata theme (see no-sad.test.ts).

  const PEQUENOS_MILAGRES = 'tt9000601'

  const DESERTO_BRANCO = 'tt9000701'

  test('a sad film in the reach is listed in `removed` with the tag that took it', async () => {
    const fixture = useFixture()
    const out = await recommend(fixture, {
      attendees: ['dono'],
      noSad: true,
    })

    expect(ids(out)).not.toContain(PEQUENOS_MILAGRES)
    expect(out.removed).toEqual(
      expect.arrayContaining([
        { filmId: PEQUENOS_MILAGRES, constraint: 'no_sad', tag: 'sad' },
        { filmId: DESERTO_BRANCO, constraint: 'no_sad', tag: 'tearjerker' },
      ]),
    )
    expect(front(fixture, out.session.id)['removed']).toEqual(out.removed)
  })

  test('a film in the exceptions passes the tag Restrição, and the next redo keeps it', async () => {
    const fixture = useFixture()
    const first = await recommend(fixture, {
      attendees: ['dono'],
      noSad: true,
      count: 100,
    })
    const back = await recommend(fixture, {
      session: first.session.id,
      attendees: ['dono'],
      noSad: true,
      exceptions: [PEQUENOS_MILAGRES],
    })

    expect(ids(back)).toContain(PEQUENOS_MILAGRES)
    expect((back.removed ?? []).map((r) => r.filmId)).not.toContain(
      PEQUENOS_MILAGRES,
    )
    expect(front(fixture, back.session.id)['context'].constraints).toEqual(
      expect.arrayContaining([
        { name: 'exceptions', films: [PEQUENOS_MILAGRES] },
      ]),
    )

    const next = await recommend(fixture, {
      session: first.session.id,
      attendees: ['dono'],
      noSad: true,
    })
    expect(ids(next)).toContain(PEQUENOS_MILAGRES)
    expect(
      (await fixture.ok(sessionRequestEditDraft(first.session.id))).exceptions,
    ).toEqual([PEQUENOS_MILAGRES])
  })

  test('a Mantido everyone voted yes to survives a newly added tag Restrição, with a warning', async () => {
    const fixture = useFixture()
    const first = await recommend(fixture, {
      attendees: ['dono'],
      count: 100,
    })
    expect(ids(first)).toContain(PEQUENOS_MILAGRES)
    await fixture.ok(
      castVotes({
        session: first.session.id,
        person: 'bruno',
        version: 1,
        votes: [{ film: PEQUENOS_MILAGRES, vote: 'yes' }],
      }),
    )

    const redone = await recommend(fixture, {
      session: first.session.id,
      attendees: ['dono'],
      keep: ids(first),
      noSad: true,
    })

    expect(ids(redone)).toContain(PEQUENOS_MILAGRES)
    expect(redone.warnings.join('\n')).toContain('Pequenos Milagres')
  })

  // Panel

  // The Painel [panel] in the Session (#481): the version keeps the steps off
  // the default in `context.panel`, a refazer without a panel keeps them, and
  // another panel replaces the whole list, as another Clima does (#179).

  const panelRecommend = async (
    fixture: Fixture,
    request: Partial<RecommendSessionRequest>,
  ): Promise<SessionRecommendation> =>
    JSON.parse(
      JSON.stringify(
        await fixture.ok(
          recommendSession({ attendees: ['dono'], count: 10, ...request }),
        ),
      ),
    ) as SessionRecommendation

  const context = (fixture: Fixture, id: string): Record<string, unknown> => {
    const text = fixture.docs.read(`sessions/${id}.md`)
    const front = yamlToJson(
      parseYaml(text.slice(4, text.indexOf('\n---', 4))),
    ) as Record<string, Record<string, unknown>>
    return front['context'] ?? {}
  }

  describe('the Painel in the Session', () => {
    test('the version keeps the steps off the default, and only them', async () => {
      const fixture = useFixture()
      const off = await panelRecommend(fixture, { panel: { popularity: 5 } })
      const at = await panelRecommend(fixture, { panel: { popularity: 3 } })

      expect(off.panel).toEqual({ popularity: 5 })
      expect(context(fixture, off.session.id)['panel']).toEqual({
        popularity: 5,
      })
      expect(at.panel).toBeUndefined()
      expect(context(fixture, at.session.id)).not.toHaveProperty('panel')
    })

    test('a refazer without a panel keeps the version’s, and the kept films', async () => {
      const fixture = useFixture()
      const first = await panelRecommend(fixture, { panel: { popularity: 5 } })
      const id = first.session.id
      const stays = first.films[1]!.id

      const second = await panelRecommend(fixture, {
        session: id,
        keep: [stays],
      })

      expect(second.panel).toEqual({ popularity: 5 })
      expect(second.kept).toEqual([stays])
      expect(context(fixture, id)['panel']).toEqual({ popularity: 5 })
    })
  })

  describe('a retired slider in the Session', () => {
    const withVariety = (fixture: Fixture, id: string) => {
      const file = `sessions/${id}.md`
      const text = fixture.docs.read(file)
      expect(text).toContain('panel: {popularity: 5}')
      fixture.docs.write(
        file,
        text.replace(
          'panel: {popularity: 5}',
          'panel: {popularity: 5, variety: 5}',
        ),
      )
    }

    test('a version with variety reads as the default, and the refazer keeps the list', async () => {
      const fixture = useFixture()
      const first = await panelRecommend(fixture, { panel: { popularity: 5 } })
      const id = first.session.id
      withVariety(fixture, id)
      expect(context(fixture, id)['panel']).toEqual({
        popularity: 5,
        variety: 5,
      })
      const stays = first.films[1]!.id

      const asked = await fixture.ok(sessionRedoRequest(id))
      const { panel } = await fixture.ok(billboardModel({ session: id }))
      const second = await panelRecommend(fixture, {
        session: id,
        panel: asked.panel,
        keep: [stays],
      })

      expect(asked.panel).toEqual({ popularity: 5 })
      expect(panel).toEqual({ popularity: 5 })
      expect(second.panel).toEqual({ popularity: 5 })
      expect(second.kept).toEqual([stays])
      expect(context(fixture, id)['panel']).toEqual({ popularity: 5 })
    })
  })
})

describe('votes', () => {
  // Votes

  // The Votos of the group swipe (#182): each Presente says yes or no to the
  // films of the screen through the Link da Sessão. A no is a Trocar from
  // that Presente; there is no Ordem (#1529; the turns are in
  // vote-loop.test.ts). Votos are no Fato and never touch taste.

  const open = async (fixture: Fixture) => {
    const out = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'] }),
    )
    const attendees: string[] = front(fixture, out.session.id).attendees
    return {
      id: out.session.id,
      f: out.films.map((film) => film.id),
      attendees,
    }
  }

  const vote = async (
    fixture: Fixture,
    request: CastVotesRequest,
  ): Promise<CastVotes> =>
    JSON.parse(
      JSON.stringify(await fixture.ok(castVotes(request))),
    ) as CastVotes

  const front = (fixture: Fixture, id: string) => {
    const text = fixture.docs.read(doc('sessions', `${id}.md`))
    return yamlToJson(
      parseYaml(text.slice(4, text.indexOf('\n---', 4))),
    ) as Record<string, any>
  }

  describe('castVotes', () => {
    test('a closed Session takes no vote', async () => {
      const fixture = useFixture()
      const { id, f } = await open(fixture)
      await fixture.ok(recordFeedback({ session: id, film: f[0]! }))

      const out = await fixture.run(
        castVotes({
          session: id,
          person: 'iara',
          version: 1,
          votes: [{ film: f[1]!, vote: 'no' }],
        }),
      )

      expect(out.output).toMatchObject({ error: { code: 'closed_session' } })
    })

    test('a Nunca mais is her no and a film Veto on her at once (#400)', async () => {
      const fixture = useFixture()
      const { id, f } = await open(fixture)

      const out = await vote(fixture, {
        session: id,
        person: 'iara',
        version: 1,
        votes: [
          { film: f[0]!, vote: 'yes' },
          { film: f[2]!, vote: 'yes' },
        ],
        never: [f[2]!],
      })

      expect(out.regenerate).toBe(true)
      expect(out.dropped).toEqual([
        expect.objectContaining({ id: f[2], cause: 'swapped' }),
      ])
      expect(out.vetoes).toEqual([
        expect.objectContaining({ person: 'iara', film: f[2], new: true }),
      ])
      const { frontmatter } = await fixture.ok(readSession(id))
      expect(latestVotes(frontmatter, 'iara').get(f[2]!)).toBe('no')
      const iara = await fixture.ok(personView('iara'))
      expect(iara.vetoes).toEqual([
        expect.objectContaining({ text: 'nunca mais', target: f[2] }),
      ])
    })
  })

  // Vote loop

  // The voting loop (#1529): each Presente is dealt a turn of the list's
  // size, which starts with the films the others said yes to and is filled
  // with films nobody voted on, in the screen's order. Her turn ends once she
  // answered every film and gave a yes; with only nãos she gets more. It
  // loops until the match; with no match when the films run out, the film
  // with the most yes wins. There is no Ordem.

  const voteLoopOpen = async (
    fixture: Fixture,
    attendees = ['dono', 'iara', 'teo'],
    count?: number,
  ) => {
    const out = await fixture.ok(
      recommendSession({ attendees, ...(count !== undefined && { count }) }),
    )
    const model = await fixture.ok(billboardModel({ session: out.session.id }))
    return {
      id: out.session.id,
      f: out.films.map((film) => film.id),
      owner: model.attendees.find((p) => p.slug !== 'iara' && p.slug !== 'teo')!
        .slug,
    }
  }

  const voteLoopVote = (
    fixture: Fixture,
    session: string,
    person: string,
    yes: ReadonlyArray<string>,
    no: ReadonlyArray<string> = [],
    deck?: ReadonlyArray<string>,
  ): Promise<CastVotes> =>
    fixture.ok(
      castVotes({
        session,
        person,
        version: 1,
        votes: [
          ...yes.map((film) => ({ film, vote: 'yes' as const })),
          ...no.map((film) => ({ film, vote: 'no' as const })),
        ],
        ...(deck !== undefined && { deck }),
      }),
    )

  const frontOf = async (fixture: Fixture, id: string) =>
    (await fixture.ok(readSession(id))).frontmatter

  const ids = (deck: ReadonlyArray<{ readonly id: string }>) =>
    deck.map((film) => film.id)

  describe('the voting loop', () => {
    test.each(['want', 'willing'] as const)(
      'a shared %s counts as yes and survives a reread',
      async (response) => {
        const fixture = useFixture()
        const { id, f, owner } = await voteLoopOpen(fixture, ['dono', 'iara'])
        const film = f[0]!
        for (const person of [owner, 'iara']) {
          await fixture.ok(
            castVotes({
              session: id,
              person,
              version: 1,
              votes: [
                {
                  film,
                  vote: 'yes',
                  response: person === owner ? response : 'willing',
                },
              ],
            }),
          )
        }
        const front = await frontOf(fixture, id)
        expect(sharedResponses(front)[film]).toEqual({
          [owner]: response,
          iara: 'willing',
        })
        expect((await fixture.ok(sessionTonight(id)))?.film).toBe(film)
      },
    )
    test('a turn has the size of the list asked', async () => {
      const fixture = useFixture()
      const five = await voteLoopOpen(fixture)
      expect(turnSize(await frontOf(fixture, five.id))).toBe(5)
      const three = await voteLoopOpen(fixture, ['dono', 'iara'], 3)
      expect(turnSize(await frontOf(fixture, three.id))).toBe(3)
    })

    test('a não takes the film out of every deck, and the redo fills the turn', async () => {
      const fixture = useFixture()
      const { id, f, owner } = await voteLoopOpen(fixture)
      const out = await voteLoopVote(fixture, id, 'iara', [f[1]!], [f[0]!])
      const redone = await fixture.ok(
        recommendSession({
          session: id,
          attendees: [owner, 'iara', 'teo'],
          keep: [out.keep.join(',')],
        }),
      )
      const fresh = redone.films
        .map((film) => film.id)
        .find((x) => !f.includes(x))
      const deck = ids(nextDeck(await frontOf(fixture, id), 'teo'))
      expect(deck).toHaveLength(5)
      expect(deck[0]).toBe(f[1])
      expect(deck).not.toContain(f[0])
      expect(deck).toContain(fresh)
    })
  })

  describe('the voting loop, when it ends', () => {
    test('the suggestion is the film with the most yes, not the first with one', async () => {
      const fixture = useFixture()
      const { id, f } = await voteLoopOpen(fixture)
      await voteLoopVote(fixture, id, 'iara', [f[0]!, f[3]!])
      await voteLoopVote(fixture, id, 'teo', [f[3]!])

      expect((await fixture.ok(sessionTonight(id)))?.film).toBe(f[3])
    })

    test('a sim on a film that left does not undo her sim on one that stayed (#3277)', async () => {
      const fixture = useFixture()
      const { id, f, owner } = await voteLoopOpen(fixture)
      const deck = f.slice(0, 2)
      const out = await voteLoopVote(fixture, id, 'teo', [], [f[0]!])
      await fixture.ok(
        recommendSession({
          session: id,
          attendees: [owner, 'iara', 'teo'],
          keep: [out.keep.join(',')],
        }),
      )

      const both = await voteLoopVote(fixture, id, 'iara', deck, [], deck)
      expect(both.warnings).toHaveLength(1)
      expect(both.turnDone).toBe(true)
      // Only the film that left had her sim: her turn goes on.
      const gone = await voteLoopVote(fixture, id, 'teo', [f[0]!], [], [f[0]!])
      expect(gone.turnDone).toBe(false)
    })
  })

  // Pairwise

  // Perguntas par a par [pairwise questions] (#181): a Presente answers "which
  // of the two did you like more?" through the Link da Sessão. The pairs come
  // from the films she has no Já visto for, by the entropy of their MovieLens
  // ratings times the log of how many there are (Rashid et al. 2002), then by
  // IMDb votes; the answers wait in the Session until the Dono records them
  // (the chosen film a weak Nota, the other a Já visto) or discards them.

  const pairwiseOpen = async (fixture: Fixture) =>
    (
      await fixture.ok(
        recommendSession({ attendees: ['dono', 'teo', 'quim'], count: 2 }),
        {},
        { owner: 'bruno' },
      )
    ).session.id

  const rows = async (fixture: Fixture, sql: string) =>
    (await fixture.ok(consult(sql))).rows

  describe('pairwiseQuestions', () => {
    test('only for a Presente with fewer Notas than `min_ratings`: a guest or someone new', async () => {
      const fixture = useFixture()
      const session = await pairwiseOpen(fixture)
      const fewer = weightsWith(fixture, 'min_ratings = 20', 'min_ratings = 5')
      const asked = async (person: string) =>
        (await fixture.ok(pairwiseQuestions({ session, person }), fewer)).pairs

      // Bruno has 11 Notas, his own scale; Quim has 4 and Teo none.
      expect(await asked('bruno')).toEqual([])
      expect(await asked('quim')).toHaveLength(10)
      expect(await asked('teo')).toHaveLength(10)
    })
  })

  describe('answerPairwise', () => {
    test('refuses a pair it did not ask and a choice outside the pair', async () => {
      const fixture = useFixture()
      const session = await pairwiseOpen(fixture)
      const answer = (
        films: readonly [string, string],
        choice: string | null,
      ) =>
        fixture.run(answerPairwise({ session, person: 'teo', films, choice }))

      for (const refused of [
        await answer(['tt9000201', 'tt9000702'], 'tt9000201'),
        await answer(['tt9000201', 'tt9000101'], 'tt9000702'),
      ])
        expect(refused.output).toMatchObject({
          error: { code: 'invalid_usage' },
        })
      expect((await answer(['tt9000101', 'tt9000201'], null)).exitCode).toBe(0)
      expect(
        (await answer(['tt9000201', 'tt9000101'], 'tt9000201')).output,
      ).toMatchObject({ error: { code: 'invalid_usage' } })
    })
  })

  /** A Session where Teo answered three pairs and Quim one. */
  const answered = async (fixture: Fixture) => {
    const session = await pairwiseOpen(fixture)
    for (const [films, choice] of [
      [['tt9000201', 'tt9000101'], 'tt9000101'],
      [['tt9000702', 'tt9000105'], null],
      [['tt9000601', 'tt9000202'], 'tt9000601'],
    ] as const)
      await fixture.ok(
        answerPairwise({ session, person: 'teo', films, choice }),
      )
    await fixture.ok(
      answerPairwise({
        session,
        person: 'quim',
        films: ['tt9000101', 'tt9000702'],
        choice: 'tt9000702',
      }),
    )
    return session
  }

  /** The Dono records Teo's answers. */
  const decideTeo = (fixture: Fixture, session: string) =>
    fixture.ok(
      decidePairwise({ session, person: 'teo', record: true }),
      {},
      { owner: 'bruno' },
    )

  describe('decidePairwise', () => {
    test('a Nota from an answer stays weak in favour, whatever its percentile', async () => {
      const fixture = useFixture()
      // One actress in the two films Teo's answers chose, in two he rates
      // high, and in As Horas Lentas.
      const vars = await linkedFilms(
        fixture,
        'elenco',
        ['Q9382301', 'Vera Lins'],
        ['tt9000101', 'tt9000601', 'tt9000402', 'tt9000403', 'tt9000104'],
      )
      const session = await answered(fixture)
      // Six low Notas: on her own scale (minimum 5), a 3,5 is her top 20%,
      // moderate in favour; an answer only says which of two she liked more.
      await fixture.ok(
        personRate({
          person: 'teo',
          ratings: [
            { film: 'tt9000301', rating: 2 },
            { film: 'tt9000302', rating: 2 },
            { film: 'tt9000303', rating: 3 },
            { film: 'tt9000401', rating: 3 },
            { film: 'tt9000402', rating: 4 },
            { film: 'tt9000403', rating: 4 },
          ],
        }),
      )
      await decideTeo(fixture, session)
      // From her file: the Nota keeps its mark, whatever the Fonte says.
      await fixture.ok(rebuild, vars)

      const source = `perguntas par a par ${session}`
      const { films } = await fixture.ok(
        recommend({ attendees: ['teo'], count: 50 }),
        weightsWith(fixture, 'min_ratings = 20', 'min_ratings = 5'),
      )
      const evidence = films.flatMap((film) => film.evidence['teo'] ?? [])
      // The seeds on other films; the answered films carry the Já visto.
      const seeds = evidence.filter(
        (e) => e.source === source && e.text !== 'já viu',
      )
      expect(seeds.length).toBeGreaterThan(0)
      for (const seed of seeds) {
        expect(seed.strength).toBe('weak')
        expect(seed.contribution).toBeGreaterThan(0)
      }
      // Nor is it a Nota alta for the aggregated metadata: those lines name
      // her own top Notas, never an answered film.
      const high = evidence.filter((e) => e.text.includes('nota alta'))
      expect(high.length).toBeGreaterThan(0)
      for (const line of high) {
        expect(line.text).not.toContain('O Farol de Areia')
        expect(line.text).not.toContain('Pequenos Milagres')
      }
    })

    test("the Dono's no drops the answers and writes no taste", async () => {
      const fixture = useFixture()
      const session = await answered(fixture)

      expect(
        await fixture.ok(
          decidePairwise({ session, person: 'quim', record: false }),
          {},
          { owner: 'bruno' },
        ),
      ).toEqual({
        person: 'quim',
        added: 0,
      })
      expect(
        (await fixture.ok(pairwiseAnswers(session))).map((a) => a.person),
      ).toEqual(['teo'])
      expect(
        await rows(
          fixture,
          "SELECT filme_id FROM ja_vistos WHERE pessoa = 'quim' AND fonte LIKE 'perguntas%'",
        ),
      ).toEqual([])
    })
  })
})
