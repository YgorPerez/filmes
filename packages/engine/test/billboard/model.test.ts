import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  answerBillboard,
  billboard,
  billboardModel,
  toldReactions,
  filmDetails,
  personVeto,
  recommendSession,
  readSession,
  recordFeedback,
  votesText,
  writeSession,
  type RecommendSessionRequest,
  type SessionRecommendation,
  billboardText,
  editSessionAttendees,
  listSessions,
  parseYaml,
  personView,
  yamlToJson,
  type BillboardMarks,
  type BillboardReply,
  type BillboardState,
  recordedFeedback,
  filmReason,
  type Billboard,
  verifyAnswer,
  type Vars,
} from '../../src/index.ts'
import { doc, useFixture, type Fixture } from '../fixture.ts'
import {
  loveHelena,
  tasteWeights,
  weightsWith,
} from '../recommendation/support.ts'
import { RECORDINGS } from '../sources/support.ts'
import { DatabaseSync } from 'node:sqlite'

describe('model', () => {
  const recommend = (
    fixture: Fixture,
    request: RecommendSessionRequest,
  ): Promise<SessionRecommendation> => fixture.ok(recommendSession(request))

  describe('cartaz --filmes (test_cartaz_mostrados)', () => {
    test('with films it has only those, in the given order', async () => {
      const fixture = useFixture()
      const session = await recommend(fixture, { attendees: ['dono', 'iara'] })
      const [fourth, second] = [session.films[3]!, session.films[1]!]

      const out = await fixture.ok(
        billboard({
          session: session.session.id,
          shown: [fourth.id, second.id],
        }),
      )

      expect(out.films).toBe(2)
      expect(out.billboard.films.map((f) => [f.position, f.id])).toEqual([
        [1, fourth.id],
        [2, second.id],
      ])
    })
  })

  describe('the Ficha técnica on the card (#572)', () => {
    test("each card carries its film's Ficha técnica, TMDB's extras included", async () => {
      const fixture = useFixture()
      await loveHelena(fixture)
      const session = await recommend(fixture, { attendees: ['dono'] })
      const tmdb = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }

      const out = await fixture.ok(
        billboard({ session: session.session.id }),
        tmdb,
      )

      const ids = out.billboard.films.map((f) => f.id)
      const fichas = await fixture.ok(filmDetails({ films: ids }), tmdb)
      expect(out.billboard.films.map((f) => f.details)).toEqual(fichas)
      const hours = out.billboard.films.find((f) => f.id === 'tt9000104')!
      expect(hours.details).toMatchObject({
        ageRating: '12',
        originalLanguages: [{ id: 'Q5146', name: 'português', code: 'pt' }],
        crew: { director: [{ id: 'Q9000001', name: 'Helena Prado' }] },
      })
    })
  })

  describe('the trailer (#289)', () => {
    test('without TMDB, no card has a trailer', async () => {
      const fixture = useFixture()
      const session = await recommend(fixture, { attendees: ['dono'] })

      const out = await fixture.ok(billboard({ session: session.session.id }))

      for (const film of out.billboard.films)
        expect(film).not.toHaveProperty('trailer')
    })
  })

  describe('the Cartaz model', () => {
    test('leaving by a Restrição or a Veto says which', async () => {
      const fixture = useFixture()
      await loveHelena(fixture)
      const first = await recommend(fixture, { attendees: ['dono'], count: 7 })
      const id = first.session.id
      const f = first.films
      await fixture.ok(
        personVeto({ person: 'dono', text: 'não vejo esse', target: f[0]!.id }),
      )
      await recommend(fixture, {
        attendees: ['dono'],
        session: id,
        maxDuration: 110,
        keep: [f.map((g) => g.id).join(',')],
      })

      const reasons = (
        await fixture.ok(billboardModel({ session: id }))
      ).dropped.map((s) => `${s.position} ${s.title} (${s.reason})`)

      expect(reasons).toContain(`1 ${f[0]!.title} (seu Veto: “não vejo esse”)`)
      // Sal e Ferrugem runs over 1h50.
      const salt = f.findIndex((g) => g.id === 'tt9000105')
      expect(salt).toBeGreaterThan(0)
      expect(reasons).toContain(`${salt + 1} ${f[salt]!.title} (até 1h50)`)
    })

    test('an unknown Session is unknown_session', async () => {
      const outcome = await useFixture().run(
        billboardModel({ session: 'nao-existe' }),
      )

      expect(outcome.exitCode).toBe(1)
      expect(outcome.output).toMatchObject({
        error: { code: 'unknown_session' },
      })
    })

    test('votes read as the page writes them, rounding half to even', () => {
      expect([870, 2_500, 3_500, 1_250_000, 1_350_000].map(votesText)).toEqual([
        '870',
        '2 mil',
        '4 mil',
        '1,2 mi',
        '1,4 mi',
      ])
    })
  })

  // Bruno's taste neighbours in the fixture's sample (#174) rated Pequenos
  // Milagres; Teo has none. With k = 3 and min_shared = 5 the prediction for
  // Bruno is 8,31, an 8,84 calibrated to his Notas
  // (test/recommendation/bet.test.ts).
  const pequenosMilagres = async (fixture: Fixture) => {
    const session = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'teo'], count: 50 }),
      tasteWeights(fixture, 3, 5),
    )
    const id = session.session.id
    return {
      id,
      film: session.films.find((f) => f.title === 'Pequenos Milagres')!,
    }
  }

  describe('the predicted rating (#175)', () => {
    test('a prediction stored without its raters still shows, without them', async () => {
      const fixture = useFixture()
      const { id, film } = await pequenosMilagres(fixture)
      const file = doc('sessions', `${id}.md`)
      const text = fixture.docs.read(file)
      const stored = 'bruno: {value: 8.84, raters: 3, deviation: '
      expect(text).toContain(stored)
      fixture.docs.write(
        file,
        text.replaceAll(stored, 'bruno: {value: 8.84, deviation: '),
      )

      const model = await fixture.ok(billboardModel({ session: id }))

      expect(
        model.films.find((f) => f.id === film.id)?.predictedRatings,
      ).toEqual([{ person: 'bruno', value: 8.84, text: '8,8' }])
    })
  })

  describe('the closed Cartaz (#264)', () => {
    test('toldReactions reads many Sessions at once, only the told ones (#2981)', async () => {
      const fixture = useFixture()
      const seen = await recommend(fixture, { attendees: ['dono', 'iara'] })
      const open = await recommend(fixture, { attendees: ['dono', 'teo'] })
      const none = await recommend(fixture, { attendees: ['iara', 'teo'] })
      await fixture.ok(recordFeedback({ session: none.session.id, film: null }))
      await fixture.ok(
        recordFeedback({
          session: seen.session.id,
          film: seen.films[0]!.id,
          ratings: ['dono=8/10'],
          reports: ['iara=gostou'],
        }),
      )

      const read = await fixture.ok(
        toldReactions([
          seen.session.id,
          open.session.id,
          none.session.id,
          'nada-assim',
        ]),
      )

      expect(read).toEqual({
        [seen.session.id]: [
          { person: 'bruno', rating: 8, report: null, comment: null },
          { person: 'iara', rating: null, report: 'liked', comment: null },
        ],
      })
    })
  })

  describe('the Cartaz model, what the Dono gave each film (#272)', () => {
    test('the stars are the last given and a comment pasted again shows once', async () => {
      const fixture = useFixture()
      const session = await recommend(fixture, { attendees: ['dono', 'iara'] })
      const id = session.session.id
      const film = session.films[0]!.id
      for (const stars of [2, 4])
        await fixture.ok(
          answerBillboard({
            session: id,
            text: `#cartaz ${id} v1\n1 ${film} · estrelas: ${stars} · comentário: curto\n`,
          }),
        )

      const model = await fixture.ok(billboardModel({ session: id }))

      expect(model.films.find((f) => f.id === film)?.notes).toEqual({
        stars: 4,
        comments: ['curto'],
      })
    })
  })

  describe('the Cartaz model, what weighs against the film (#272)', () => {
    test('her own import is "seu"; another Presente’s keeps her name (#1348)', async () => {
      const fixture = useFixture()
      const session = await recommend(fixture, { attendees: ['dono', 'iara'] })
      const id = session.session.id
      const first = session.films[0]!
      await fixture.ok(
        Effect.gen(function* () {
          const { frontmatter, body } = yield* readSession(id)
          const lines = body.split('\n')
          const film = lines.findIndex((l) => l.includes(first.id))
          const at = (name: string) =>
            lines.findIndex((l, i) => i > film && l === `   - ${name}`)
          // Each one's line first, against the film: the line her card shows.
          lines.splice(
            at('Iara') + 1,
            0,
            '     - Evidência: deu 2 de 10 a X (2001), também de Y · Fonte: Netflix de Iara, 2025-01-01 · Força: forte · Tipo: nota · Sentido: contra',
          )
          lines.splice(
            at('Bruno') + 1,
            0,
            '     - Evidência: deu 2 de 10 a Z (2003), também de W · Fonte: RSS do Letterboxd de Bruno, 2025-01-01 · Força: forte · Tipo: nota · Sentido: contra',
          )
          yield* writeSession(id, frontmatter, lines.join('\n'))
        }),
      )

      const [card] = (await fixture.ok(billboardModel({ session: id }))).films
      const sources = new Map(card!.lines.map((l) => [l.people[0], l.source]))

      expect(sources.get('bruno')).toBe('RSS do seu Letterboxd')
      expect(sources.get('iara')).toBe('Netflix de Iara')
    })
  })

  describe('a Session with a child (#1094)', () => {
    test('without the child, no card has a rating line', async () => {
      const fixture = useFixture()
      const session = await recommend(fixture, { attendees: ['dono'] })

      const model = await fixture.ok(
        billboardModel({ session: session.session.id }),
      )

      expect(model.request.childMaxRating).toBeUndefined()
      for (const card of model.films) expect(card.childRating).toBeUndefined()
    })
  })
})

describe('reply', () => {
  // `cartaz responder` (#97); the pytest twin is tests/test_cartaz_responder.py.
  //
  // The text comes as the Cartaz's Copiar pro chat builds it (`billboardText`).
  // Já vi becomes the Pessoa's Já visto (with a Nota, half of it); stars,
  // comments and acrescentar stay in the Session's version. The answer says
  // whether to regenerate and what to keep.

  const open = async (fixture: Fixture, ...attendees: string[]) => {
    const out = await fixture.ok(
      recommendSession({ attendees: ['dono', ...attendees] }),
    )
    return { first: out, id: out.session.id, f: out.films }
  }

  const answer = async (
    fixture: Fixture,
    session: string,
    text: string,
    vars = {},
  ): Promise<BillboardReply> =>
    JSON.parse(
      JSON.stringify(
        await fixture.ok(answerBillboard({ session, text }), vars),
      ),
    ) as BillboardReply

  const view = (fixture: Fixture, person: string) =>
    fixture.ok(personView(person))

  const front = (fixture: Fixture, id: string) => {
    const text = fixture.docs.read(doc('sessions', `${id}.md`))
    return yamlToJson(
      parseYaml(text.slice(4, text.indexOf('\n---', 4))),
    ) as Record<string, any>
  }

  describe('comments on a Cartaz redo (#359)', () => {
    test.each([false, true])(
      'comments do not leak into another redo (correction: %s)',
      async (correction) => {
        const fixture = useFixture()
        const { first, id, f } = await open(fixture)
        const header = `#cartaz ${id} v1`
        const reply = await answer(
          fixture,
          id,
          `${header}\n1 ${f[0]!.id} · comentário: até 1 minuto\n${correction ? `2 ${f[1]!.id} · trocar\n` : ''}`,
        )
        expect(reply.regenerate).toBe(correction)
        if (correction)
          await answer(fixture, id, `${header}\n2 ${f[1]!.id} · trocar\n`)
        const redo = await fixture.ok(
          recommendSession({ attendees: ['dono'], session: id }),
        )
        expect(redo.films).toHaveLength(first.films.length)
      },
    )
  })

  describe('cartaz responder: the Trocar the Cartaz marked for a Já vi (#326)', () => {
    test('takes the film off as the Já vi does and goes in swapped', async () => {
      const fixture = useFixture()
      const { id, f } = await open(fixture, 'iara')

      const out = await answer(
        fixture,
        id,
        `#cartaz ${id} v1\n2 ${f[1]!.id} · já vi: iara · trocar: já vi\n`,
      )

      expect(out.dropped).toEqual([
        expect.objectContaining({ id: f[1]!.id, cause: 'seen' }),
      ])
      expect(front(fixture, id)['swapped']).toEqual([f[1]!.id])
    })
  })

  describe('cartaz responder: Nunca mais (#400)', () => {
    test('the vetoed film stays out of her next Session', async () => {
      const fixture = useFixture()
      const { id, f } = await open(fixture, 'iara')
      await answer(
        fixture,
        id,
        `#cartaz ${id} v1\n1 ${f[0]!.id} · nunca mais\n`,
      )

      const next = await fixture.ok(
        recommendSession({ attendees: ['dono'], count: 10 }),
      )
      expect(next.films.map((film) => film.id)).not.toContain(f[0]!.id)
    })
  })

  describe('cartaz responder (test_cartaz_responder)', () => {
    test('a closed Session is closed_session', async () => {
      const fixture = useFixture()
      const { id, f } = await open(fixture, 'iara')
      await fixture.ok(recordFeedback({ session: id, film: f[0]!.id }))

      const outcome = await fixture.run(
        answerBillboard({ session: id, text: `#cartaz ${id} v1\n` }),
      )

      expect(outcome.output).toMatchObject({
        error: { code: 'closed_session' },
      })
    })
  })

  // --- the text (the textoDoCartaz half of tests/test_cartaz_responde.py) ------

  type Marked = Partial<BillboardMarks> &
    Pick<BillboardMarks, 'position' | 'id'>

  const state = (
    session: string,
    version: number,
    attendees: string[],
    addition = '',
    films: Marked[] = [],
  ): BillboardState => ({
    session,
    version,
    attendees,
    addition,
    films: films.map((f) => ({
      seen: [],
      ratings: {},
      thoughts: {},
      swap: false,
      stars: 0,
      comment: '',
      ...f,
    })),
  })

  describe('the text the Cartaz copies (test_cartaz_responde)', () => {
    test('with nothing marked the text is only the header', () => {
      expect(billboardText(state('s', 3, ['bruno'], '   '))).toBe(
        '#cartaz s v3\n',
      )
    })
  })

  describe('cartaz responder: a seen comment is the Dono’s Já vi (#545)', () => {
    test.each([
      { comment: 'já vi', rating: null },
      { comment: 'Já vimos!', rating: null },
      { comment: 'já assisti', rating: null },
      { comment: 'já vi, 8', rating: 4 },
    ])(
      'the comment "$comment" takes the film off as seen and records her Já visto',
      async ({ comment, rating }) => {
        const fixture = useFixture()
        const { id, f } = await open(fixture, 'iara')
        const film = f[1]!.id

        const out = await answer(
          fixture,
          id,
          `#cartaz ${id} v1\n2 ${film} · comentário: ${comment}\n`,
        )

        expect(out.dropped).toEqual([
          expect.objectContaining({
            id: film,
            cause: 'seen',
            people: ['bruno'],
          }),
        ])
        expect(out.comments).toEqual([])
        expect(
          (await view(fixture, 'bruno')).seen
            .filter((s) => s.film === film)
            .map((s) => s.rating),
        ).toEqual([rating])
        expect(
          (await view(fixture, 'iara')).seen.some((s) => s.film === film),
        ).toBe(false)
      },
    )
  })

  // Edit attendees

  test('editing the Presentes refills the place of a film vetoed by the newcomer', async () => {
    const fixture = useFixture()
    const owner = { owner: 'bruno' }
    const first = await fixture.ok(
      recommendSession({ attendees: ['bruno'], count: 3, request: 'até 2h' }),
      undefined,
      owner,
    )
    const [vetoed, kept, alsoKept] = first.films
    const id = first.session.id
    await fixture.ok(
      personVeto({ person: 'iara', target: vetoed!.id, text: 'não vejo este' }),
    )

    const outsider = await fixture.run(
      editSessionAttendees(id, ['bruno', 'iara']),
      undefined,
      { owner: 'vera' },
    )
    expect(outsider.output).toMatchObject({ error: { code: 'invalid_usage' } })

    const edited = await fixture.ok(
      editSessionAttendees(id, ['bruno', 'iara']),
      undefined,
      owner,
    )

    expect(edited.session).toMatchObject({ id, version: 2 })
    expect(edited.attendees).toEqual(['bruno', 'iara'])
    expect(edited.kept).toEqual([kept!.id, alsoKept!.id])
    expect(edited.films).toMatchObject([
      { position: 1, new: true },
      { position: 2, id: kept!.id },
      { position: 3, id: alsoKept!.id },
    ])
    expect(edited.dropped).toMatchObject([
      { position: 1, id: vetoed!.id, cause: 'veto', person: 'iara' },
    ])
    const { sessions } = await fixture.ok(listSessions)
    expect(sessions.find((s) => s.id === id)).toMatchObject({
      request: 'até 2h',
      attendees: ['bruno', 'iara'],
    })
  })

  test('correcting Feedback replaces a departed Presente with a newcomer', async () => {
    const fixture = useFixture()
    const owner = { owner: 'bruno' }
    const first = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'iara'], count: 3 }),
      undefined,
      owner,
    )
    const session = first.session.id
    const film = first.films[0]!.id
    await fixture.ok(
      recordFeedback({ session, film, ratings: ['bruno=4', 'iara=2'] }),
      undefined,
      owner,
    )
    const correction = recordFeedback({
      session,
      film,
      correct: true,
      attendees: ['bruno', 'teo'],
      ratings: ['bruno=4', 'teo=5'],
    })

    const outsider = await fixture.run(correction, undefined, { owner: 'vera' })
    expect(outsider.output).toMatchObject({ error: { code: 'invalid_usage' } })
    await fixture.ok(correction, undefined, owner)

    const { sessions } = await fixture.ok(listSessions)
    expect(sessions.find((s) => s.id === session)).toMatchObject({
      attendees: ['bruno', 'teo'],
      open: false,
    })
    expect(await fixture.ok(recordedFeedback(session))).toMatchObject({
      chosen: film,
      reactions: [
        { person: 'bruno', rating: 8 },
        { person: 'teo', rating: 10 },
      ],
    })
  })
})

describe('sections', () => {
  /** Bruno's taste neighbours on (k 3, 5 films shared): Pequenos Milagres is
   * the Aposta (#178). */
  const tasteOn = (fixture: Fixture) =>
    weightsWith(fixture, 'k = 50\nmin_shared = 10', 'k = 3\nmin_shared = 5')

  const recommend = (
    fixture: Fixture,
    request: RecommendSessionRequest,
  ): Promise<SessionRecommendation> =>
    fixture.ok(recommendSession(request), tasteOn(fixture))

  const sessionFile = (id: string) => doc('sessions', `${id}.md`)

  /** Rewrites the `reason` of each recommended film with `change`. */
  const editReasons = (
    fixture: Fixture,
    id: string,
    change: (reason: unknown, index: number) => string | null,
  ) => {
    const file = sessionFile(id)
    let index = 0
    const text = fixture.docs
      .read(file)
      .replace(/\n {2}reason:(?: null|(?:\n {4}.*)+)/gu, (match) => {
        const replacement = change(match, index++)
        return replacement === null ? '' : `\n  reason: ${replacement}`
      })
    fixture.docs.write(file, text)
  }

  const sections = (model: Billboard) =>
    model.sections.map((s) => [
      s.title,
      s.again,
      s.films.map((id) => model.films.find((f) => f.id === id)?.position),
    ])

  describe('the Motivo of each film, in the Session file', () => {
    test('a film with nothing for it has none', () => {
      expect(
        filmReason({
          teo: [{ text: 'sem fato', kind: 'guess', contribution: 0 }],
          bruno: [{ text: 'já viu', kind: 'rating', contribution: -1 }],
        }),
      ).toBeNull()
    })
  })

  describe('the Cartaz by Motivo', () => {
    test('a Session from before #183, with no Motivo stored, has no sections', async () => {
      const fixture = useFixture()
      const session = await recommend(fixture, { attendees: ['dono'] })
      const id = session.session.id
      editReasons(fixture, id, () => null)

      const model = await fixture.ok(billboardModel({ session: id }))

      expect(model.films).toHaveLength(5)
      expect(model.sections).toEqual([])
    })
  })

  describe('the Cartaz by Motivo, who liked it (#272)', () => {
    test('with nobody whose line for the Motivo is a Nota she liked, the title names the link alone', async () => {
      const fixture = useFixture()
      const session = await recommend(fixture, { attendees: ['dono', 'iara'] })
      const id = session.session.id
      // Only Iara, whose 6 of 10 to O Farol de Areia is film 4's Motivo.
      editReasons(fixture, id, (_, i) =>
        i === 3
          ? '{kind: film, name: O Farol de Areia (2012), people: [iara]}'
          : 'null',
      )

      const model = await fixture.ok(billboardModel({ session: id }))

      expect(sections(model)).toContainEqual([
        'Parecidos com O Farol de Areia (2012)',
        false,
        [4],
      ])
    })
  })

  /** A line of `withLines` ending in it weighs against the film. */
  const AGAINST = ' · Sentido: contra'

  /** The first film's Motivo is `reason`, and Bruno's `lines` come first
   * in its body, of Força `strength`; `at` is another film's Motivo and
   * lines, the same way. */
  const withLines = async (
    fixture: Fixture,
    session: SessionRecommendation,
    reason: string,
    lines: ReadonlyArray<string>,
    strength = 'forte',
    more: ReadonlyArray<readonly [number, ReadonlyArray<string>]> = [],
  ) => {
    const id = session.session.id
    const motivo = new Map([
      [0, reason],
      ...more.map(([i]) => [i, reason] as const),
    ])
    editReasons(fixture, id, (_, i) => motivo.get(i) ?? 'null')
    await fixture.ok(
      Effect.gen(function* () {
        const { frontmatter, body } = yield* readSession(id)
        // A Session from before the reasons (#3826), whose lines are the card's.
        const all = body
          .split('\n')
          .filter((line) => !line.startsWith('     - Motivo: '))
        for (const [index, texts] of [[0, lines] as const, ...more]) {
          const film = session.films[index]!
          const at = all.findIndex((l) => l.includes(film.id))
          all.splice(
            at + 2,
            0,
            ...texts.map((text) => {
              const [said, against] = text.endsWith(AGAINST)
                ? [text.slice(0, -AGAINST.length), AGAINST]
                : [text, '']
              return `     - Evidência: ${said} · Fonte: Letterboxd do Bruno, 2025-01-01 · Força: ${strength} · Tipo: nota${against}`
            }),
          )
        }
        yield* writeSession(id, frontmatter, all.join('\n'))
      }),
    )
  }

  describe('the line of a row, in a Session saved with the Força (#3829)', () => {
    /** Two films, each Presente with these lines and nothing else. */
    const savedWith = async (
      fixture: Fixture,
      films: ReadonlyArray<Readonly<Record<'Bruno' | 'Iara', string>>>,
    ) => {
      const session = await recommend(fixture, {
        attendees: ['bruno', 'iara'],
        count: films.length,
      })
      const id = session.session.id
      await fixture.ok(
        Effect.gen(function* () {
          const { frontmatter, body } = yield* readSession(id)
          let at = -1
          const lines = body.split('\n').flatMap((line) => {
            if (/^\d+\. /u.test(line)) at++
            if (line.startsWith('     - ')) return []
            const name = line.replace('   - ', '')
            return name === 'Bruno' || name === 'Iara'
              ? [line, `     - Evidência: ${films[at]![name]}`]
              : [line]
          })
          yield* writeSession(id, frontmatter, lines.join('\n'))
        }),
      )
      return id
    }
    const strong = (text: string) =>
      `${text} · Fonte: Wikidata · Força: forte · Tipo: metadado`
    const moderate = (text: string) =>
      `${text} · Fonte: Wikidata · Força: moderada · Tipo: metadado`
    const HELENA = 'dirigido por Helena Prado'

    test('the row says the strongest, its own before one that every film has, and one against it last', async () => {
      const fixture = useFixture()
      const id = await savedWith(fixture, [
        { Bruno: strong(HELENA), Iara: strong('com Rui Tavares no elenco') },
        { Bruno: strong(HELENA), Iara: moderate('tem farol') },
        {
          Bruno: strong(HELENA),
          Iara: strong('com Ana Serra no elenco') + AGAINST,
        },
      ])

      const model = await fixture.ok(billboardModel({ session: id }))

      expect(
        model.films.map(({ lines, rowLine }) => lines[rowLine!.list]?.text),
      ).toEqual(['com Rui Tavares no elenco', HELENA, HELENA])
      expect(model.films[2]?.lines.map(({ against }) => against)).toContain(
        true,
      )
    })

    test('no line has the Força, but for an installed app that asks for it', async () => {
      const fixture = useFixture()
      const id = await savedWith(fixture, [
        { Bruno: strong(HELENA), Iara: moderate('tem farol') },
      ])

      const model = await fixture.ok(billboardModel({ session: id }))
      const installed = await fixture.ok(
        billboardModel({ session: id, installedApp: true }),
      )

      expect(model.films[0]?.lines).toHaveLength(2)
      expect(JSON.stringify(model)).not.toMatch(/"strength"/u)
      expect(installed.films[0]?.lines.map(({ strength }) => strength)).toEqual(
        ['strong', 'moderate'],
      )
    })
  })

  describe('the Cartaz by Motivo, the link it names (#1088)', () => {
    test('a cast link names the actor and the film it starts from, without "gosta de"', async () => {
      const fixture = useFixture()
      const session = await recommend(fixture, { attendees: ['dono'] })
      await withLines(
        fixture,
        session,
        '{kind: entity, name: Stephen Root, people: [bruno]}',
        ['deu 10 de 10 a Corra! (2017), também com Stephen Root'],
      )

      const model = await fixture.ok(
        billboardModel({ session: session.session.id }),
      )

      expect(model.sections[0]?.title).toBe('Com Stephen Root, de Corra!')
    })

    test('a Wikidata genre is lower-cased and named without "gosta de"', async () => {
      const fixture = useFixture()
      const session = await recommend(fixture, { attendees: ['dono'] })
      await withLines(
        fixture,
        session,
        '{kind: entity, name: Filme carcerário, people: [bruno]}',
        [
          'do gênero Filme carcerário, como 3 filmes a que deu nota alta: X (2001), Y (2002) e Z (2003)',
        ],
      )

      const model = await fixture.ok(
        billboardModel({ session: session.session.id }),
      )

      expect(model.sections[0]?.title).toBe('Do gênero filme carcerário')
    })

    test('under a section, her line is the one through its link, not her strongest', async () => {
      const fixture = useFixture()
      const session = await recommend(fixture, { attendees: ['dono'] })
      await withLines(
        fixture,
        session,
        '{kind: entity, name: Wes Anderson, people: [bruno]}',
        [
          'deu 9 de 10 a 50% (2011), também com Anjelica Huston',
          'deu 8 de 10 a Rushmore (1998), também de Wes Anderson',
        ],
      )

      const model = await fixture.ok(
        billboardModel({ session: session.session.id }),
      )

      expect(model.sections[0]?.title).toBe('Porque você gosta de Wes Anderson')
      expect(model.films[0]?.lines.map((l) => l.text)).toEqual([
        'deu 8 de 10 a Rushmore (1998), também de Wes Anderson',
      ])
    })
  })

  describe('the Cartaz by Motivo, a title that follows the line it shows (#1220)', () => {
    test('a liked weak link never says "gosta de", even beside a strong one she did not like', async () => {
      const fixture = useFixture()
      const session = await recommend(fixture, { attendees: ['dono'] })
      await withLines(
        fixture,
        session,
        '{kind: entity, name: Wes Anderson, people: [bruno]}',
        ['deu 9 de 10 a 50% (2011), também com Wes Anderson'],
      )

      const model = await fixture.ok(
        billboardModel({ session: session.session.id }),
      )

      expect(model.sections[0]?.title).toBe('Com Wes Anderson, de 50%')
    })

    test('a Wikidata genre is said in the genome tag’s words, in the title and its line', async () => {
      const fixture = useFixture()
      const session = await recommend(fixture, { attendees: ['dono'] })
      const film = session.films[0]!.id
      // "crime film" is the genome's "crime" (tag_labels.toml); Wikidata's
      // Portuguese label is what the line was written in.
      const db = new DatabaseSync(fixture.database)
      db.prepare(
        "INSERT INTO rotulos_wikidata (item, pt, en) VALUES ('Q959790', 'filme policial', 'crime film')",
      ).run()
      db.prepare(
        "INSERT INTO arestas VALUES ('teste-1220', ?, 'genero', 'Q959790', 'Wikidata', '2026-11-20')",
      ).run(film)
      db.close()
      const line =
        'do gênero filme policial, como 3 filmes a que deu nota alta: X (2001), Y (2002) e Z (2003)'
      await withLines(
        fixture,
        session,
        '{kind: entity, name: filme policial, people: [bruno]}',
        [line],
      )

      const model = await fixture.ok(
        billboardModel({ session: session.session.id }),
      )

      expect(model.sections[0]?.title).toBe('Do gênero crime')
      expect(model.films[0]?.lines[0]?.text).toBe(
        line.replace('filme policial', 'crime'),
      )
    })
  })

  describe('the Cartaz by Motivo, a title from the lines its cards show (#1348)', () => {
    test('her shown line is a weak Nota below 8: the title names the film alone', async () => {
      const fixture = useFixture()
      const session = await recommend(fixture, { attendees: ['dono'] })
      await withLines(
        fixture,
        session,
        '{kind: film, name: Fronteira (2008), people: [bruno]}',
        [
          'deu 6 de 10 a Fronteira (2008); das 500 pessoas que deram 8 ou mais a ele, 40% deram 8 ou mais a este',
          'disse que ama Fronteira (2008); das 500 pessoas que deram 8 ou mais a ele, 40% fizeram o mesmo com este',
        ],
        'fraca',
      )

      const model = await fixture.ok(
        billboardModel({ session: session.session.id }),
      )

      expect(model.sections[0]?.title).toBe('Parecidos com Fronteira (2008)')
    })
  })
})

describe('verify', () => {
  /** The engine opens the Session; its output as an edge prints it. */
  const openSession = async (
    fixture: Fixture,
    request: RecommendSessionRequest,
    vars: Vars = {},
  ): Promise<SessionRecommendation> =>
    JSON.parse(
      JSON.stringify(await fixture.ok(recommendSession(request), vars)),
    ) as SessionRecommendation

  const verify = (fixture: Fixture, session: string, text: string) =>
    fixture.ok(verifyAnswer({ session, text }))

  const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }

  /** Dono and Teo, the Dono's turn, up to 2h, in Portuguese: the setup most
   * tests share. He loves Helena Prado, so her two films in Portuguese
   * lead, As Horas Lentas and Sal e Ferrugem. */
  const ownerAndTeo = async (
    fixture: Fixture,
    count: number,
    vars: Vars = {},
  ) => {
    await loveHelena(fixture)
    return openSession(
      fixture,
      {
        attendees: ['dono', 'teo'],
        by: 'dono',
        maxDuration: 120,
        language: 'pt',
        count,
      },
      vars,
    )
  }

  const duration = (minutes: number) =>
    `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}`

  // #32's format: the request read back as a quote, one block per film with
  // the Portuguese title, poster, card, synopsis and coverage, Evidence with
  // the Força marker.
  const IN_BLOCKS = `> Você e Teo · até 2h · vez do Bruno. Saíram 2 filmes.

### 1. As Horas Lentas

![capa](https://image.tmdb.org/t/p/w185/hOrAsLeNtAs9104.jpg)

2021 · 1h44 · Drama, Mistério · ★ 7,4 · 28.000 votos · [IMDb](https://www.imdb.com/title/tt9000104/)

*Numa cidade do interior, uma relojoeira percebe que os relógios da casa atrasam um minuto por noite.*

Fato sobre 1 de 2; sem fato: Teo

- ●●● **Você:** disse "adoro Helena Prado"; dirigido por Helena Prado (conversa com o Dono, 2026-11-20) *(declarado)*
- ●○○ **Teo:** sem fato *(palpite)*
- ●●● **Filme:** duração 1h44, dentro do limite de 2h (IMDb) *(metadado)*

---

### 2. Sal & Ferrugem *(Sal e Ferrugem)*

2023 · 1h57 · Aventura, Ficção científica, Suspense · 15.000 votos · [IMDb](https://www.imdb.com/title/tt9000105/)

*O Dr. Lemos embarca num cargueiro velho atrás de um sinal que vem do fundo do mar!*

Fato sobre 1 de 2; sem fato: Teo

- ●●● **Você:** disse "adoro Helena Prado"; dirigido por Helena Prado (conversa com o Dono, 2026-11-20) *(declarado)*
- ●○○ **Teo:** sem fato *(palpite)*

---

Depois, me conte o que viram e como foi.`

  // No `dono:` line: the Dono comes from the Pessoas. Positions 3 to 6
  // have a header the old format cannot rebuild; an Evidence of an unknown
  // Tipo is not allowed.
  const HAND_WRITTEN_SESSION = `---
date: 2026-11-20
attendees: [bruno, teo, iara]
rule: {name: default}
recommendation:
  - {position: 1, id: tt1, title: Um}
  - {position: 2, id: tt2, title: Dois}
  - {position: 3, id: tt3, title: Três}
  - {position: 4, id: tt4, title: Quatro}
  - {position: 5, id: tt5, title: Cinco}
---
## Recomendação

1. Um (2020, 1h40) · tt1
   - Bruno
     - Evidência: gosta · Fonte: Letterboxd, 2025-01-01 · Força: forte · Tipo: nota
     - Evidência: inventada · Força: forte · Tipo: boato
   - Teo
     - Evidência: sem fato · Força: fraca · Tipo: palpite
   - Iara
     - Evidência: sem fato · Força: fraca · Tipo: palpite
2. Dois (2021) · tt2 · sem fato que o sustente
   - Bruno
     - Evidência: sem fato · Força: fraca · Tipo: palpite
3. Outro · tt3
4. Quatro (2020)
5. Cinco · tt5 · e mais
²9. Nada
`

  const HAND_WRITTEN_ANSWER = `Bruno, Teo e Iara.

**1. Um** (2020, 1h40)
- **Você:** gosta (Letterboxd, 2025-01-01) *(forte, nota)*
- **Bruno:** inventada *(forte, boato)*
- ●○○ **Teo, Iara:** sem fato *(palpite)*
- ●○○ **Teo e Bruno:** sem fato *(palpite)*

solta (IMDb) *(forte, metadado)*

### ١. Um

Uma linha de cabeçalho.
- ●●● **Bruno:** gosta (Letterboxd, 2025-01-01) *(nota)*

---

- **Teo:** fora de filme

### 2. Dois

### 2. Dois — sem fato que o sustente
- ●○○ **Você:** sem fato *(palpite)*

### 1. *(Um)*

**3. Outro**
**4. Quatro** (2020)
**5. Cinco**
### 9. Nada`

  describe('answer verification', () => {
    test('checks the answer per person against the Session', async () => {
      const fixture = useFixture()
      const out = await ownerAndTeo(fixture, 1)
      const answer = `Você e Teo · até 2h · vez do Bruno.

**1. As Horas Lentas** (2021, 1h44)
- **Você:** disse "adoro Helena Prado"; dirigido por Helena Prado (conversa com o Dono, 2026-11-20) *(forte, declarado)*
- **Teo:** sem fato *(fraca, palpite)*
- **Filme:** duração 1h44, dentro do limite de 2h (IMDb) *(forte, metadado)*

Depois, me conte o que viram e como foi.`

      expect(await verify(fixture, out.session.id, answer)).toEqual({
        valid: true,
        invalidLines: [],
      })
    })

    test('takes the answer in blocks per film with the Força marker', async () => {
      const fixture = useFixture()
      const out = await ownerAndTeo(fixture, 2, TMDB)

      expect(out.films.map((f) => [f.title, f.originalTitle])).toEqual([
        ['As Horas Lentas', null],
        ['Sal & Ferrugem', 'Sal e Ferrugem'],
      ])
      expect(await verify(fixture, out.session.id, IN_BLOCKS)).toEqual({
        valid: true,
        invalidLines: [],
      })
    })

    test('in blocks, a wrong Força marker or a changed text is invalid', async () => {
      const fixture = useFixture()
      const out = await ownerAndTeo(fixture, 2, TMDB)
      const invalid = [
        '- ●●○ **Você:** disse "adoro Helena Prado"; dirigido por Helena Prado (conversa com o Dono, 2026-11-20) *(declarado)*',
        '- ●●● **Teo:** sem fato *(palpite)*',
        '- ●○○ **Você e Ana:** sem fato *(palpite)*',
        'Vai ser a noite perfeita para os dois.',
      ]
      const answer = IN_BLOCKS.replace(
        '- ●●● **Você:** disse "adoro Helena Prado"; dirigido por Helena Prado (conversa com o Dono, 2026-11-20) *(declarado)*',
        invalid[0] ?? '',
      )
        .replace(
          '- ●○○ **Teo:** sem fato *(palpite)*\n- ●●● **Filme:**',
          `${invalid[1]}\n- ●●● **Filme:**`,
        )
        .replace(
          '- ●○○ **Teo:** sem fato *(palpite)*\n\n---\n\nDepois',
          `${invalid[2]}\n${invalid[3]}\n\n---\n\nDepois`,
        )

      expect(await verify(fixture, out.session.id, answer)).toEqual({
        valid: false,
        invalidLines: invalid,
      })
    })

    test('in blocks, the original title in parentheses must be the Session’s', async () => {
      const fixture = useFixture()
      const out = await ownerAndTeo(fixture, 2, TMDB)
      const swapped = '### 2. Sal & Ferrugem *(As Horas Lentas)*'
      const answer = IN_BLOCKS.replace(
        '### 2. Sal & Ferrugem *(Sal e Ferrugem)*',
        swapped,
      )

      expect(
        (await verify(fixture, out.session.id, answer)).invalidLines,
      ).toEqual([
        swapped,
        '- ●●● **Você:** disse "adoro Helena Prado"; dirigido por Helena Prado (conversa com o Dono, 2026-11-20) *(declarado)*',
        '- ●○○ **Teo:** sem fato *(palpite)*',
      ])
    })

    test('Presentes without a Fato may share one line', async () => {
      const fixture = useFixture()
      const out = await fixture.ok(
        recommendSession({ attendees: ['dono', 'teo', 'iara'], count: 50 }),
      )
      const film = out.films.find(
        (f) => f.coverage.withoutFact.join() === 'teo,iara',
      )
      expect(film?.coverage).toEqual({
        withFact: 1,
        attendees: 3,
        withoutFact: ['teo', 'iara'],
      })
      const answer = `> Você, Teo e Iara · regra padrão.

### ${film?.position}. ${film?.title}

Fato sobre 1 de 3; sem fato: Teo e Iara

- ●○○ **Teo e Iara:** sem fato *(palpite)*

---`

      expect((await verify(fixture, out.session.id, answer)).valid).toBe(true)
    })

    test('does not take Evidence of another film of the same Session', async () => {
      const fixture = useFixture()
      await loveHelena(fixture)
      const out = await openSession(fixture, {
        attendees: ['dono'],
        maxDuration: 120,
        count: 5,
      })
      expect(out.films[0]?.runtimeMinutes).toBe(104)
      const other = out.films.slice(1).find((f) => f.runtimeMinutes !== 104)
      const text = other?.filmLines.find((e) => e.source === 'IMDb')?.text
      const wrong = `- **Filme:** ${text} (IMDb) *(forte, metadado)*`
      const answer = `Você, até 2h.\n\n**1. As Horas Lentas** (2021, 1h44)\n${wrong}`

      expect(await verify(fixture, out.session.id, answer)).toEqual({
        valid: false,
        invalidLines: [wrong],
      })
    })

    test('checks a closed Session without recomputing Evidence', async () => {
      const fixture = useFixture()
      const out = await openSession(fixture, { attendees: ['teo'], count: 50 })
      const film = out.films.find((f) => f.onlyGuesses)
      const answer =
        `Teo.\n\n**${film?.position}. ${film?.title}** (${film?.year}, ${duration(film?.runtimeMinutes ?? 0)}) — sem fato que o sustente\n` +
        '- **Teo:** sem fato *(fraca, palpite)*'
      await fixture.ok(
        recordFeedback({
          session: out.session.id,
          film: film?.id ?? '',
          ratings: ['teo=5'],
        }),
      )

      expect((await verify(fixture, out.session.id, answer)).valid).toBe(true)
    })

    test('a hand-written Session', async () => {
      const fixture = useFixture()
      fixture.docs.write('sessions/mao.md', HAND_WRITTEN_SESSION)

      const verified = await verify(fixture, 'mao', HAND_WRITTEN_ANSWER)
      expect(verified).toMatchObject({ valid: false })
      expect(verified.invalidLines).toEqual([
        '- **Bruno:** inventada *(forte, boato)*',
        '- ●○○ **Teo e Bruno:** sem fato *(palpite)*',
        'solta (IMDb) *(forte, metadado)*',
        '- **Teo:** fora de filme',
        '### 2. Dois',
        '### 1. *(Um)*',
        '**3. Outro**',
        '**4. Quatro** (2020)',
        '**5. Cinco**',
        '### 9. Nada',
      ])
    })

    test('an unknown Session is an error', async () => {
      const outcome = await useFixture().run(
        verifyAnswer({ session: '2026-11-20-teo', text: 'Teo.' }),
      )

      expect(outcome.exitCode).not.toBe(0)
      expect(outcome.output).toMatchObject({
        error: { code: 'unknown_session' },
      })
    })

    test('a trigger guess with a source marker in the topic stays literal', async () => {
      const fixture = useFixture()
      await loveHelena(fixture)
      const topic = 'a dog dies · Fonte: inventada'
      const out = await fixture.ok(
        recommendSession({ attendees: ['dono'], count: 1, triggers: [topic] }),
      )
      const line = `- **Filme:** sem informação do Does the Dog Die sobre "${topic}" *(fraca, palpite)*`
      const answer = `Você, evitar gatilho.\n\n**1. As Horas Lentas** (2021, 1h44)\n${line}`

      expect((await verify(fixture, out.session.id, answer)).valid).toBe(true)
    })
  })
})
