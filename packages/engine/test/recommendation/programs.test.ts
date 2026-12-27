import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  answerPairwise,
  decidePairwise,
  deleteSession,
  drawBets,
  pairwiseQuestions,
  recommend,
  recommendSession,
  rebuild,
  type BetCandidate,
  type Recommendation,
  type RecommendSessionRequest,
  type SessionRecommendation,
  type Vars,
  panelSliders,
  type ConstraintRequest,
  type RecommendedFilm,
  chooseCandidates,
  Environment,
  prepareSelection,
  resolveAttendees,
  Sqlite,
  personCreate,
  personVeto,
  rank,
  type RankOptions,
  presets,
  programChanges,
  programRemove,
  programRestore,
  programSave,
  readRequest,
  withProgram,
  type ProgramSaveInput,
  readPresets,
  type RecommendRequest,
  expandSeed,
  importLetterboxd,
  personRate,
  personRatingsOf,
  seedGrid,
  importImdb,
  importMappedCsv,
  importSimkl,
  importTrakt,
  personImports,
  personSeen,
} from '../../src/index.ts'
import {
  doc,
  ROOT,
  useFixture,
  type Fixture,
  suiteFixture,
} from '../fixture.ts'
import {
  engineRecommendation,
  film,
  tasteWeights,
  weightsWith,
  expectRanking,
  linkedFilms,
} from './support.ts'
import { RECORDINGS } from '../sources/support.ts'
import { Effect } from 'effect'
import { zipOf } from '../imports/zip.ts'

describe('bet', () => {
  const PEQUENOS_MILAGRES = 'tt9000601'

  /** `config/weights.toml` with Bruno's taste neighbours on (k 3, 5 films
   * shared), and `more` replacements. */
  const betWeights = (
    fixture: Fixture,
    ...more: ReadonlyArray<readonly [string, string]>
  ): Vars => {
    let text = readFileSync(join(ROOT, 'config/weights.toml'), 'utf8')
    for (const [from, to] of [
      ['k = 50\nmin_shared = 10', 'k = 3\nmin_shared = 5'],
      ...more,
    ] as const) {
      if (!text.includes(from)) throw new Error(`weights.toml has no ${from}`)
      text = text.replace(from, to)
    }
    const file = join(fixture.root, 'weights-test.toml')
    writeFileSync(file, text)
    return { FILMES_PESOS: file }
  }

  const bets = (out: Recommendation) =>
    out.films.filter((f) => f.bet).map((f) => [f.position, f.id])

  const candidate = (
    id: string,
    value: number,
    deviation: number,
    raters = 1,
  ): BetCandidate => ({
    id,
    odds: new Map([['bruno', { value, deviation, raters }]]),
  })

  describe('the draw', () => {
    test('a sure prediction draws its own value', () => {
      expect(
        drawBets('any', [candidate('a', 7.5, 0), candidate('b', 8.5, 0)], 7),
      ).toEqual(['b', 'a'])
    })
  })

  const bruno = (fixture: Fixture, vars: Vars, more: object = {}) =>
    engineRecommendation(fixture, { attendees: ['bruno'], ...more }, vars)

  describe('the bet in the Recomendação', () => {
    test('a Nota prevista from fewer than 3 neighbours is no bet (#1793)', async () => {
      const fixture = useFixture()
      const out = await bruno(
        fixture,
        betWeights(fixture, ['k = 3\nmin_shared = 5', 'k = 2\nmin_shared = 5']),
        {
          seed: '2026-11-20-bruno',
        },
      )

      expect(bets(out)).toEqual([])
    })

    test('without a Nota prevista there is no bet', async () => {
      const fixture = useFixture()
      const plain = await bruno(fixture, {})
      const out = await bruno(fixture, {}, { seed: '2026-11-20-bruno' })

      expect(bets(out)).toEqual([])
      expect(out.films).toEqual(plain.films)
    })
  })

  const session = async (
    fixture: Fixture,
    vars: Vars,
    request: RecommendSessionRequest,
  ): Promise<SessionRecommendation> =>
    JSON.parse(
      JSON.stringify(await fixture.ok(recommendSession(request), vars)),
    ) as SessionRecommendation

  describe('the bet in the Session', () => {
    test('an Aposta outside the year range cannot take a place from films inside it', async () => {
      const fixture = useFixture()
      const vars = betWeights(fixture)
      // The Session's "Só filmes que ninguém viu" holds in both (#996).
      const request = { attendees: ['bruno'], until: 2018, unseen: true }
      const strict = await fixture.ok(
        recommend({ ...request, count: 100 }),
        vars,
      )
      const out = await session(fixture, vars, {
        ...request,
        count: strict.films.length + 1,
      })
      expect(out.films).toHaveLength(strict.films.length + 1)
      expect(
        out.films.slice(0, -1).every((film) => (film.year ?? 0) <= 2018),
      ).toBe(true)
    })
  })

  const HISTORY_FILM = 'tt9000105'

  const pastBet = (
    fixture: Fixture,
    id: string,
    facts: string,
    date = '2026-11-19',
    owner = 'iara',
  ) => {
    fixture.docs.write(
      doc('sessions', `${id}.md`),
      `---
date: ${date}
owner: ${owner}
attendees: [iara, bruno]
rule: {name: default}
recommendation: [{position: 1, id: tt9000101}, {position: 5, id: ${HISTORY_FILM}, bet: true}]
${facts}
---
`,
    )
  }

  test.each(['erase', 'keep_taste'] as const)(
    'drops the Aposta from the record after %s',
    async (mode) => {
      const fixture = useFixture()
      const vars = betWeights(fixture, [
        'min_success_rate = 0.3',
        'min_success_rate = 1.0',
      ])
      const id = 'failed-bet'
      const draw = () => bruno(fixture, vars, { seed: 'next-session' })
      const fresh = bets(await draw())
      expect(fresh).toEqual([[5, PEQUENOS_MILAGRES]])
      pastBet(
        fixture,
        id,
        `votes: [{person: bruno, film: ${HISTORY_FILM}, vote: 'no'}]
chosen: tt9000101
feedback:
  recorded_on: 2026-11-20
  reactions: [{person: iara, kind: rating, rating: 2}]`,
        '2026-11-20',
        'bruno',
      )
      await fixture.ok(rebuild)
      expect(bets(await draw())).toEqual([])

      await fixture.ok(deleteSession({ session: id, mode }), undefined, {
        owner: 'bruno',
      })
      await fixture.ok(rebuild)
      expect(bets(await draw())).toEqual(fresh)
    },
  )

  describe('the bet record', () => {
    test('a Nota from a recorded pairwise answer also teaches through a seen drop', async () => {
      const fixture = useFixture()
      const vars = betWeights(
        fixture,
        ['min_success_rate = 0.3', 'min_success_rate = 0.0'],
        ['min_predicted = 7.0', 'min_predicted = 8.0'],
        ['max_predicted_increase = 2.0', 'max_predicted_increase = 10.0'],
        // Read the pairwise 3.5 as against, so it visibly changes the draw.
        ['weak = 0.4', 'weak = 0.65'],
      )
      const id = 'pairwise-bet'
      pastBet(fixture, id, '', '2026-11-19', 'bruno')
      const { pairs } = await fixture.ok(
        pairwiseQuestions({ session: id, person: 'bruno' }),
        vars,
      )
      const pair = pairs.find((p) => p.some((f) => f.id === HISTORY_FILM))
      if (!pair) throw new Error('the Aposta was not in the pairwise questions')
      await fixture.ok(
        answerPairwise({
          session: id,
          person: 'bruno',
          films: [pair[0].id, pair[1].id],
          choice: HISTORY_FILM,
        }),
        vars,
      )
      await fixture.ok(
        decidePairwise({ session: id, person: 'bruno', record: true }),
        vars,
      )
      const draw = () => bruno(fixture, vars, { seed: 'next-session' })
      expect(bets(await draw())).toEqual([[5, PEQUENOS_MILAGRES]])

      const redone = await session(fixture, vars, {
        session: id,
        attendees: ['iara', 'bruno'],
        keep: ['tt9000101'],
      })
      expect(redone.dropped).toContainEqual(
        expect.objectContaining({
          id: HISTORY_FILM,
          cause: 'seen',
          people: ['bruno'],
        }),
      )
      expect(bets(await draw())).toEqual([])
    })
  })

  describe('the group decision (#525)', () => {
    /** `count` past Sessions where `person` said no to their Aposta. */
    const misses = (fixture: Fixture, person: string, count: number) => {
      for (let i = 1; i <= count; i++)
        pastBet(
          fixture,
          `miss-${person}-${i}`,
          `votes: [{person: ${person}, film: ${HISTORY_FILM}, vote: 'no', date: 2026-11-19}]`,
        )
    }

    const group = (fixture: Fixture, vars: Vars, seed: string) =>
      engineRecommendation(
        fixture,
        { attendees: ['bruno', 'iara'], seed },
        vars,
      )

    const seeds = Array.from({ length: 8 }, (_, i) => `group-${i}`)

    test('a Presente with no history does not hold up a failing one', async () => {
      const fixture = useFixture()
      const vars = betWeights(fixture)
      for (const seed of seeds)
        expect(bets(await group(fixture, vars, seed))).toEqual([
          [5, PEQUENOS_MILAGRES],
        ])
      misses(fixture, 'bruno', 8)
      for (const seed of seeds) {
        expect(bets(await group(fixture, vars, seed))).toEqual([])
        expect(bets(await bruno(fixture, vars, { seed }))).toEqual([])
      }
    })
  })

  // Any film may be the bet (#999, which takes back #528). MovieLens users
  // 210, 220 and 230 share Rosa's three Notas and give 10 of 10 to Curta
  // Luminoso (52801, Comedy and Drama, 1h10), Arquivo Vivo (52802, Comedy and
  // Documentary), Noite de Lobos (52803, Horror) and Riso Solto (52804,
  // Comedy): the same Nota prevista for all four, and the seed `rosa-68` draws
  // them in that order. Contrarregra (52805, Comedy), by the director of her
  // Notas, is on her list. The five have 900 votes, Candidatos only with
  // `min_votes` lowered.
  const SHORT = 'tt9052801'

  const fitWeights = (
    fixture: Fixture,
    ...more: ReadonlyArray<readonly [string, string]>
  ) =>
    betWeights(
      fixture,
      ['min_shared = 5', 'min_shared = 3'],
      ['min_votes = 1000', 'min_votes = 900'],
      ...more,
    )

  const rosa = (fixture: Fixture, vars: Vars, more: object = {}) =>
    engineRecommendation(
      fixture,
      { attendees: ['rosa'], seed: 'rosa-68', ...more },
      vars,
    )

  describe('what the bet may be (#999)', () => {
    test('the best draw is the bet, a short film too', async () => {
      const fixture = useFixture()
      // The Regra fills three places, and none with the short film.
      const vars = fitWeights(fixture, ['position = 5', 'position = 4'])

      expect(bets(await rosa(fixture, vars, { count: 4 }))).toEqual([
        [4, SHORT],
      ])
    })
  })

  describe('the slider Conhecido do gosto ↔ Descoberta', () => {
    test('panelSliders gives its shares', async () => {
      const sliders = await useFixture().ok(panelSliders)

      expect(sliders.find((s) => s.name === 'discovery')).toEqual({
        name: 'discovery',
        label: 'Conhecido do gosto ↔ Descoberta',
        defaultStep: 3,
        steps: [
          { step: 1, label: 'só o conhecido', value: 0 },
          { step: 2, label: '10% de apostas', value: 0.1 },
          { step: 3, label: '20% de apostas', value: 0.2 },
          { step: 4, label: '40% de apostas', value: 0.4 },
          { step: 5, label: '60% de apostas', value: 0.6 },
        ],
      })
    })
  })
})

describe('header', () => {
  // Header

  // `tests/test_cabecalho.py`: the card header of each film, the IMDb link,
  // genres, poster, Portuguese title and synopsis. Presentation fields,
  // outside the Evidence. Bruno's top 5 in the fixture is As Horas Lentas,
  // Noite de Estreia, A Volta do Mar, A Casa das Marés and Vento Norte; Sal e
  // Ferrugem, with no IMDb rating, is the sixth.

  const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }

  const ask = (
    fixture: Fixture,
    vars = {},
    constraints: ConstraintRequest = {},
  ): Promise<Recommendation> =>
    engineRecommendation(fixture, { attendees: ['dono'], ...constraints }, vars)

  /** Every Candidate of the Dono, not the top five only. */
  const askAll = (fixture: Fixture, vars = {}): Promise<Recommendation> =>
    engineRecommendation(fixture, { attendees: ['dono'], count: 100 }, vars)

  const defaultHeader = suiteFixture((fixture) => ask(fixture))

  const recordedHeaders = suiteFixture((fixture) => askAll(fixture, TMDB))

  describe('IMDb links and genres', () => {
    test('a film with no IMDb genre has an empty list', async () => {
      expect(film(defaultHeader(), 'A Casa das Marés').genres).toEqual([])
    })
  })

  describe('TMDB posters', () => {
    test('a film with no poster, or one the TMDB does not find, has none and no warning', async () => {
      const out = recordedHeaders()

      expect(film(out, 'Sal & Ferrugem').poster).toBeNull() // found, no poster
      expect(film(out, 'Cidade de Vidro').poster).toBeNull() // not found
      expect(out.warnings).toEqual([])
    })
  })

  describe('the card header', () => {
    test('without the TMDB key the title is the Catálogo’s and the synopsis null', async () => {
      const out = await ask(useFixture(), { FILMES_GRAVACOES: RECORDINGS })

      expect(
        out.films.every((f) => f.originalTitle === null && f.synopsis === null),
      ).toBe(true)
      expect(film(out, 'A Casa das Marés').title).toBe('A Casa das Marés')
    })
  })

  const all = (fixture: Fixture, vars: Vars = {}) =>
    engineRecommendation(fixture, { attendees: ['dono'], count: 50 }, vars)

  const LIGHTHOUSE = ['Q9382302', 'Série do Farol'] as const

  /** Three films Bruno rated high, and As Horas Lentas, in one series. */
  const lighthouse = (fixture: Fixture) =>
    linkedFilms(fixture, 'serie', LIGHTHOUSE, [
      'tt9000101',
      'tt9000102',
      'tt9000103',
      'tt9000104',
    ])

  const seriesEvidence = suiteFixture(async (fixture) => {
    await lighthouse(fixture)
    return all(fixture)
  })

  /** Two films he rated high, and Noite de Estreia. */
  const seriesOfTwo = suiteFixture(async (fixture) => {
    await linkedFilms(fixture, 'serie', LIGHTHOUSE, [
      'tt9000201',
      'tt9000202',
      'tt9000203',
    ])
    return all(fixture)
  })

  const ofKind = (f: RecommendedFilm, kind: string) =>
    (f.evidence['bruno'] ?? []).filter((e) => e.kind === kind)

  const metadata = (out: Recommendation, title: string) => {
    const found = ofKind(film(out, title), 'metadata')
    expect(found).toHaveLength(1)
    return found[0]
  }

  describe('recommend for the Dono alone', () => {
    test('three high Notas on the same series give strong Evidence', async () => {
      const e = metadata(seriesEvidence(), 'As Horas Lentas')

      expect(e?.strength).toBe('strong')
      expect(e?.text).toContain('Série do Farol')
      expect(e?.source).toBe('Wikidata')
      expect(e?.factId).toBeTruthy()
    })

    test('two high Notas give moderate, one gives weak', async () => {
      expect(metadata(seriesOfTwo(), 'Noite de Estreia')?.strength).toBe(
        'moderate',
      )
      expect(metadata(seriesOfTwo(), 'Fronteira II')?.strength).toBe('weak')
    })

    test('an unknown Presente is an error', async () => {
      const outcome = await useFixture().run(
        recommend({ attendees: ['fulano'] }),
      )

      expect(outcome.exitCode).toBe(1)
      expect(outcome.output).toEqual({
        error: {
          code: 'unknown_person',
          message: "nenhuma Pessoa se chama 'fulano'",
        },
      })
    })
  })

  describe('the ruler reads a Nota by its percentile (#172)', () => {
    // Bruno has 11 Notas: 5 twice, 4,5 twice, 4 four times, 3,5, 2 and 1.
    // Below the minimum of 20 they are read on the fixture's MovieLens
    // population (`notas_movielens.csv`), which gives what the old absolute
    // ruler gave. With a minimum of 10, on his own Notas: 5 is his top 10%
    // (strong), 4,5 moderate, and 4, near his median, only weak.
    const own = (fixture: Fixture) =>
      weightsWith(fixture, 'min_ratings = 20', 'min_ratings = 10')

    test('the aggregated metadata counts only his high Notas', async () => {
      const fixture = useFixture()
      await lighthouse(fixture)
      const e = metadata(await all(fixture, own(fixture)), 'As Horas Lentas')

      expect([e?.text, e?.strength]).toEqual([
        'da série Série do Farol, como 2 filmes a que deu nota alta: O Farol de Areia (2012) e Maré Baixa (2015)',
        'moderate',
      ])
    })
  })

  // Candidates

  // Candidates and attendee resolution on the fixture database, through the
  // engine edge: the parts of `recomendar` (ported later) that read SQLite.

  const selection = Effect.gen(function* () {
    const { weights } = yield* Environment
    const sqlite = yield* Sqlite
    return yield* sqlite.read((db) =>
      Effect.all({
        selection: prepareSelection(db, weights),
        all: db.all(
          "SELECT id, votos, nota_imdb FROM filmes WHERE kind = 'film' ORDER BY id",
        ),
      }),
    )
  })

  describe('Candidates', () => {
    test('a Série de TV is never a Candidate, even over the IMDb floor (#507)', async () => {
      const fixture = useFixture()
      const { selection: chosen } = await fixture.ok(selection)

      // Vila Serena: 52,000 votes and 8.4 on the IMDb.
      expect([...chosen.films.keys()]).not.toContain('tt9050701')
      expect(chosen.popular).not.toContain('tt9050701')
    })

    test('the minimums come from the weights', async () => {
      const fixture = useFixture()
      const films = await fixture.ok(
        Effect.gen(function* () {
          const sqlite = yield* Sqlite
          return yield* sqlite.read((db) =>
            chooseCandidates(db, {
              catalog: { min_votes: 999, min_imdb_rating: 6.5 },
            }),
          )
        }),
      )

      expect(films.has('tt9000903')).toBe(true)
      expect(films.has('tt9003401')).toBe(true)
      expect(films.has('tt9000106')).toBe(false)
    })
  })

  const resolve = (...names: string[]) =>
    Effect.gen(function* () {
      const sqlite = yield* Sqlite
      return yield* sqlite.read((db) => resolveAttendees(db, names))
    })

  const change = (sql: string) =>
    Effect.gen(function* () {
      const sqlite = yield* Sqlite
      yield* sqlite.write((db) => db.run(sql))
    })

  describe('attendees', () => {
    test('"dono" with no Dono is unknown_person', async () => {
      const fixture = useFixture()
      await fixture.ok(change('UPDATE pessoas SET dono = 0'))

      expect(await fixture.run(resolve('dono'))).toEqual({
        exitCode: 1,
        output: {
          error: {
            code: 'unknown_person',
            message: 'nenhuma Pessoa tem dono: true no repo de dados',
          },
        },
      })
    })
  })

  test('Vetos to a tag group and to a genre', async () => {
    const fixture = useFixture()
    await fixture.ok(personCreate({ name: 'Lopo', slug: 'lopo' }))
    await fixture.ok(
      personVeto({
        person: 'lopo',
        text: 'não vê romance',
        target: 'Q1054574',
      }),
    )
    await fixture.ok(
      personVeto({
        person: 'bruno',
        text: 'não quer comédia boba',
        target: 'silly_comedy',
        group: true,
      }),
    )

    const out = await expectRanking(78, 'tt9001101', fixture, {
      attendees: ['dono', 'lopo'],
      count: 100,
    })
    expect(out.vetoes.map((v) => v.target)).toEqual([
      'silly_comedy',
      'Q1054574',
    ])
  })

  // Selection

  // `rank` with the Candidates prepared once (`avaliar`'s rounds): the
  // shortcut that skips the guesses that cannot reach the top gives the same
  // list as the full order.

  const both = (options: RankOptions) =>
    Effect.gen(function* () {
      const { weights } = yield* Environment
      return yield* (yield* Sqlite).read((db) =>
        Effect.gen(function* () {
          const selection = yield* prepareSelection(db, weights)
          return {
            prepared: yield* rank(db, { ...options, selection }),
            full: yield* rank(db, options),
          }
        }),
      )
    })

  test.each([
    { attendees: ['bruno'], count: 5 },
    { attendees: ['teo'], count: 8 },
    { attendees: ['bruno', 'iara'], count: 100, moods: ['leve'] },
  ])('the same films for $attendees, $count', async (options) => {
    const { prepared, full } = await useFixture().ok(both(options))

    expect(prepared.films).toEqual(full.films)
    expect(prepared.films.length).toBe(
      Math.min(options.count, full.films.length),
    )
  })

  describe('the slider Pedido ↔ Gosto', () => {
    test('has 5 steps from the request ×2 to ×0.25', async () => {
      const sliders = await useFixture().ok(panelSliders)

      expect(sliders.find((s) => s.name === 'request')).toEqual({
        name: 'request',
        label: 'Pedido ↔ Gosto',
        defaultStep: 3,
        steps: [
          { step: 1, label: 'mais o pedido', value: 2 },
          { step: 2, label: 'pedido', value: 1.5 },
          { step: 3, label: 'equilibrado', value: 1 },
          { step: 4, label: 'gosto', value: 0.5 },
          { step: 5, label: 'mais o gosto', value: 0.25 },
        ],
      })
    })
  })
})

describe('programs', () => {
  // Programs

  // Programa pessoal (#634): a Pessoa's own named Programas, saved in
  // filmes-dados under `programs/<slug>.json`, listed after the fixed ones of
  // `presets.toml`, read by the Leitura do pedido and seen only by her.

  const PRESETS = `
["Noite com as crianças"]
moods = ["leve"]
child = 0

[Encontro]
moods = ["romântico"]
unseen = true
`

  const FRIDAY: ProgramSaveInput = {
    name: 'Sexta com a Iara',
    fields: { noSad: true, maxDuration: 120, unseen: true, moods: ['Leve'] },
  }

  const useFixtureWithPresets = (toml = PRESETS): Fixture => {
    const fixture = useFixture()
    writeFileSync(join(fixture.config, 'presets.toml'), toml)
    return fixture
  }

  /** A request with only the Dono, as `recommend` gets one. */
  const ONLY_OWNER: RecommendSessionRequest = { attendees: ['dono'] }

  const asBruno = { owner: 'bruno' }

  const asVera = { owner: 'vera' }

  const save = (fixture: Fixture, program = FRIDAY, owner = asBruno) =>
    fixture.ok(programSave(program), {}, owner)

  describe('a personal Programa', () => {
    test('another Pessoa does not see it', async () => {
      const fixture = useFixtureWithPresets()
      await save(fixture)

      const hers = await fixture.ok(presets({ viewer: 'vera' }))
      const asOwner = await fixture.ok(presets(), {}, asVera)
      const nobody = await fixture.ok(presets({ viewer: null }), {}, asBruno)

      for (const list of [hers, asOwner, nobody])
        expect(list.map((p) => p.name)).toEqual([
          'Noite com as crianças',
          'Encontro',
        ])
    })

    test('another Pessoa cannot apply it', async () => {
      const fixture = useFixtureWithPresets()
      await save(fixture)

      const outcome = await fixture.run(
        withProgram('Sexta com a Iara', ONLY_OWNER),
        {},
        asVera,
      )

      expect(outcome).toMatchObject({
        exitCode: 1,
        output: { error: { code: 'unknown_program' } },
      })
    })
  })

  describe('a fixed Programa', () => {
    const DATE: ProgramSaveInput = {
      name: 'encontro',
      fields: { moods: ['tenso'], maxDuration: 100 },
    }

    test('another Pessoa still has the fixed one', async () => {
      const fixture = useFixtureWithPresets()
      await save(fixture, DATE)
      await fixture.ok(
        programRemove({ name: 'Noite com as crianças' }),
        {},
        asBruno,
      )

      const listed = await fixture.ok(presets(), {}, asVera)
      const request = await fixture.ok(
        withProgram('Encontro', ONLY_OWNER),
        {},
        asVera,
      )

      expect(listed).toEqual([
        {
          name: 'Noite com as crianças',
          fields: { moods: ['leve'], child: 0 },
          own: false,
        },
        {
          name: 'Encontro',
          fields: { moods: ['romântico'], unseen: true },
          own: false,
        },
      ])
      expect(request).toMatchObject({ moods: ['romântico'], unseen: true })
    })

    test('restored, her versions go and the hidden ones show', async () => {
      const fixture = useFixtureWithPresets()
      await save(fixture)
      await save(fixture, DATE)
      await fixture.ok(
        programRemove({ name: 'Noite com as crianças' }),
        {},
        asBruno,
      )

      const restored = await fixture.ok(programRestore(), {}, asBruno)
      const listed = await fixture.ok(presets(), {}, asBruno)
      const again = await fixture.ok(programRestore(), {}, asBruno)

      expect(restored).toEqual({
        restored: ['Noite com as crianças', 'Encontro'],
      })
      expect(listed.map((p) => [p.name, p.own])).toEqual([
        ['Noite com as crianças', false],
        ['Encontro', false],
        ['Sexta com a Iara', true],
      ])
      expect(again).toEqual({ restored: [] })
      expect(await fixture.ok(programChanges(), {}, asBruno)).toEqual({
        overridden: [],
        hidden: [],
      })
    })
  })

  // Presets

  // Programas (#402): `presets.toml` read and checked, and the Leitura do
  // pedido reading a Programa's name into its Climas and Restrições. The
  // cases write their own `presets.toml`, so the shipped one can change.

  const READING_PRESETS = `
["Noite com as crianças"]
moods = ["Leve", "pra rir"]
no_moods = ["assustador"]
child = 0
no_sad = true
max_duration = 110

[Encontro]
moods = ["romântico"]
unseen = true
since = 1990
language = "fr"
no_slow = true
no_violence = true
`

  describe('presets.toml', () => {
    test('the shipped child Programa leaves violent films out (#1103)', async () => {
      const presets = await useFixture().ok(readPresets)
      const child = presets.find((p) => p.fields.child !== undefined)

      expect(child?.fields.noViolence).toBe(true)
    })
  })

  describe('the Leitura do pedido reads a Programa', () => {
    test('a Clima of its own joins the Programa’s', async () => {
      const reading = await useFixtureWithPresets(READING_PRESETS).ok(
        readRequest({ text: 'encontro, algo tenso' }),
      )

      expect(reading.request.moods).toEqual(['romântico', 'tenso'])
    })
  })

  describe('panelSliders', () => {
    test('gives each slider with its 5 steps, the number of each and the default', async () => {
      const sliders = await useFixture().ok(panelSliders)

      expect(sliders.find((s) => s.name === 'popularity')).toEqual({
        name: 'popularity',
        label: 'Conhecido ↔ Desconhecido',
        defaultStep: 3,
        steps: [
          { step: 1, label: 'bem conhecido', value: 2 },
          { step: 2, label: 'conhecido', value: 1 },
          { step: 3, label: 'tanto faz', value: 0 },
          { step: 4, label: 'desconhecido', value: -1 },
          { step: 5, label: 'bem desconhecido', value: -2 },
        ],
      })
    })
  })

  describe('a broken panel.toml', () => {
    const PANEL = readFileSync(join(ROOT, 'config/panel.toml'), 'utf8')

    const POPULARITY = PANEL.slice(
      PANEL.indexOf('[popularity]'),
      PANEL.indexOf(
        ']\n',
        PANEL.indexOf('steps', PANEL.indexOf('[popularity]')),
      ) + 2,
    )

    const refusal = async (fixture: Fixture, text: string) => {
      writeFileSync(join(fixture.config, 'panel.toml'), text)
      const out = await fixture.run(panelSliders)
      expect(out.exitCode).not.toBe(0)
      return JSON.stringify(out)
    }

    test('refuses a missing slider', async () => {
      expect(
        await refusal(useFixture(), PANEL.replace(POPULARITY, '')),
      ).toContain("falta a régua 'popularity'")
    })
  })

  describe('a panel the engine does not have', () => {
    test.each([
      [{ popularity: 0 }, "a régua 'popularity' vai de 1 a 5, não 0"],
      [{ popularity: 2.5 }, "a régua 'popularity' vai de 1 a 5, não 2.5"],
      [{ loudness: 2 }, "o Painel não tem a régua 'loudness'"],
    ])('%o is invalid usage', async (panel, message) => {
      const out = await useFixture().run(
        recommend({
          attendees: ['dono'],
          panel: panel as RecommendRequest['panel'],
        }),
      )

      expect(out).toMatchObject({
        exitCode: 2,
        output: { error: { code: 'invalid_usage' } },
      })
      expect(JSON.stringify(out.output)).toContain(message)
    })
  })
})

describe('seed grid', () => {
  // Bruno's Notas of 5 (`LEIAME.md`): O Farol de Areia (2025) and Fronteira
  // (2019). Every film he gave a Nota to is one he has seen.
  const BRUNO_SEEN = [
    'tt9000101',
    'tt9000102',
    'tt9000103',
    'tt9000201',
    'tt9000202',
    'tt9000301',
    'tt9000303',
    'tt9000401',
    'tt9000402',
    'tt9000501',
    'tt9000503',
  ]

  describe('seedGrid', () => {
    test('never shows a film a Presente vetoed', async () => {
      const fixture = useFixture()
      const both = { attendees: ['bruno', 'iara'] }
      const before = await fixture.ok(seedGrid(both))
      const similar = before.tiles.find((t) => t.origin === 'similar')
      if (similar === undefined) throw new Error('no similar tile')
      await fixture.ok(
        personVeto({ person: 'iara', text: 'nunca', target: similar.id }),
      )
      const after = await fixture.ok(seedGrid(both))
      expect(after.tiles.map((t) => t.id)).not.toContain(similar.id)
    })

    test('a Presente without Notas gets the most-voted Candidatos', async () => {
      const fixture = useFixture()
      const grid = await fixture.ok(seedGrid({ attendees: ['teo'] }))
      expect(grid.tiles).toHaveLength(24)
      expect(new Set(grid.tiles.map((t) => t.origin))).toEqual(
        new Set(['popular']),
      )
      // The fixture's most-voted Candidatos: Pequenos Milagres (80,000 votes)
      // and Deserto Branco (70,000).
      expect(grid.tiles.slice(0, 2).map((t) => t.id)).toEqual([
        'tt9000601',
        'tt9000701',
      ])
      expect(grid.tiles.every((t) => t.newToThem)).toBe(true)
    })

    test('a watchlist film is a seed too', async () => {
      const fixture = useFixture()
      const watchlist =
        'Date,Name,Year,Letterboxd URI\n2024-10-01,Jardim Suspenso,2017,https://boxd.it/9b1\n'
      await fixture.ok(
        importLetterboxd({
          person: 'teo',
          original: 'letterboxd-teo.zip',
          content: zipOf([['watchlist.csv', watchlist]]),
          author: { name: 'Dono', email: 'dono@example.org' },
        }),
      )
      const grid = await fixture.ok(seedGrid({ attendees: ['teo'] }))
      expect(grid.tiles[0]).toMatchObject({
        id: 'tt9000301',
        origin: 'watchlist',
        newToThem: true,
      })
      expect(grid.tiles[1]).toMatchObject({
        origin: 'similar',
        seedOf: 'tt9000301',
      })
    })
  })

  describe('seedGrid filters (#1582)', () => {
    test('seen keeps only films a Presente has seen, and measures nothing new', async () => {
      const fixture = useFixture()
      const grid = await fixture.ok(
        seedGrid({ attendees: ['bruno', 'teo'], filters: { seen: 'seen' } }),
      )
      expect(grid.tiles.length).toBeGreaterThan(0)
      for (const tile of grid.tiles) {
        expect(tile.newToThem).toBe(false)
        expect(BRUNO_SEEN).toContain(tile.id)
      }
      expect(grid.tiles.some((t) => t.origin === 'similar')).toBe(false)
    })

    test('unseen keeps only films no Presente has seen', async () => {
      const fixture = useFixture()
      const grid = await fixture.ok(
        seedGrid({ attendees: ['bruno'], filters: { seen: 'unseen' } }),
      )
      expect(grid.tiles.length).toBeGreaterThan(0)
      for (const tile of grid.tiles) {
        expect(tile.newToThem).toBe(true)
        expect(BRUNO_SEEN).not.toContain(tile.id)
      }
    })
  })

  // The fixture's Séries de TV (#507): Vila Serena (52,000 votes), O Vale
  // Calado (18,000) and Estação Norte (9,000).
  const SHOWS = ['tt9050701', 'tt9050702', 'tt9050703']

  describe('seedGrid of Séries de TV (#531)', () => {
    test('with kind show, the tiles are Séries de TV only, the most voted first', async () => {
      const fixture = useFixture()
      const grid = await fixture.ok(
        seedGrid({ attendees: ['teo'], kind: 'show' }),
      )
      expect(grid.tiles.map((t) => t.id)).toEqual(SHOWS)
      expect(new Set(grid.tiles.map((t) => t.origin))).toEqual(
        new Set(['popular']),
      )
    })

    test('a Nota of a show seeds the grid of shows, never the one of films', async () => {
      const fixture = useFixture()
      await fixture.ok(
        personRate({
          person: 'teo',
          ratings: [{ film: 'tt9050703', rating: 10 }],
          author: { name: 'Dono', email: 'dono@example.org' },
        }),
      )
      expect(
        await fixture.ok(
          personRatingsOf({ person: 'teo', films: ['tt9050703'] }),
        ),
      ).toEqual({ tt9050703: 10 })

      const shows = await fixture.ok(
        seedGrid({ attendees: ['teo'], kind: 'show' }),
      )
      expect(shows.tiles[0]).toMatchObject({
        id: 'tt9050703',
        origin: 'rating',
        newToThem: false,
      })
      const films = await fixture.ok(seedGrid({ attendees: ['teo'] }))
      expect(films.tiles.map((t) => t.id)).not.toContain('tt9050703')
    })
  })

  describe('expandSeed', () => {
    test('opens 3 similar films the grid does not show', async () => {
      const fixture = useFixture()
      const grid = await fixture.ok(seedGrid({ attendees: ['bruno'] }))
      const shown = grid.tiles.map((t) => t.id)
      const opened = await fixture.ok(
        expandSeed({ attendees: ['bruno'], filmId: 'tt9000101', shown }),
      )
      expect(opened).toHaveLength(3)
      for (const tile of opened) {
        expect(shown).not.toContain(tile.id)
        expect(tile).toMatchObject({ origin: 'similar', seedOf: 'tt9000101' })
      }
    })

    test('opens 3 similar films after a tile of the Já vi grid (#1582)', async () => {
      const fixture = useFixture()
      const grid = await fixture.ok(
        seedGrid({ attendees: ['bruno'], filters: { seen: 'seen' } }),
      )
      const shown = grid.tiles.map((t) => t.id)
      expect(shown).toContain('tt9000101')
      const opened = await fixture.ok(
        expandSeed({ attendees: ['bruno'], filmId: 'tt9000101', shown }),
      )
      expect(opened).toHaveLength(3)
      for (const tile of opened) expect(shown).not.toContain(tile.id)
    })
  })
})

describe('watchlist', () => {
  // Watchlist

  // The watchlist [watchlist] as a Declarado in favour (#280): a film on a
  // Presente's Letterboxd, Trakt or Simkl (#299) watchlist. Teo has no Nota, so his only
  // Evidence on Jardim Suspenso (tt9000301) is the one his import gives.

  const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

  const HEADER = 'Date,Name,Year,Letterboxd URI\n'

  const JARDIM = '2024-10-01,Jardim Suspenso,2017,https://boxd.it/9b1\n'

  const letterboxdZip = (watchlist: string) =>
    zipOf([['watchlist.csv', HEADER + watchlist]])

  const traktWatchlist = (items: readonly object[], name = 'watchlist.json') =>
    zipOf([[`trakt-export/${name}`, JSON.stringify(items)]])

  const JARDIM_ON_TRAKT = {
    rank: 1,
    id: 7001,
    listed_at: '2025-03-10T21:00:00.000Z',
    notes: null,
    type: 'movie',
    movie: {
      title: 'Jardim Suspenso',
      year: 2017,
      ids: { trakt: 71, imdb: 'tt9000301', tmdb: 9008 },
    },
  }

  const simklBackup = (status: string) =>
    JSON.stringify({
      movies: [
        {
          added_to_watchlist_at: '2025-05-06T12:00:00Z',
          last_watched_at: null,
          user_rating: null,
          status,
          movie: {
            title: 'Jardim Suspenso',
            year: 2017,
            ids: { simkl: 9100301, imdb: 'tt9000301' },
          },
        },
      ],
    })

  const importSimklBackup = (fixture: Fixture, json: string) =>
    fixture.ok(
      importSimkl({
        person: 'teo',
        original: 'SimklBackup.json',
        content: new TextEncoder().encode(json),
        author: AUTHOR,
      }),
    )

  const importLetterboxdZip = (fixture: Fixture, content: Uint8Array) =>
    fixture.ok(
      importLetterboxd({
        person: 'teo',
        original: 'letterboxd-teo.zip',
        content,
        author: AUTHOR,
      }),
    )

  const importTraktZip = (fixture: Fixture, content: Uint8Array) =>
    fixture.ok(
      importTrakt({
        person: 'teo',
        original: 'trakt-teo.zip',
        content,
        author: AUTHOR,
      }),
    )

  const IMDB_WATCHLIST = readFileSync(
    join(ROOT, 'tests/fixture/imdb/teo-watchlist.csv'),
  )

  const importImdbCsv = (fixture: Fixture, content: Uint8Array | string) =>
    fixture.ok(
      importImdb({
        person: 'teo',
        original: 'WATCHLIST.csv',
        content:
          typeof content === 'string'
            ? new TextEncoder().encode(content)
            : content,
        author: AUTHOR,
      }),
    )

  /** Teo's Evidence on Jardim Suspenso, alone in the round. */
  const teoOnJardim = async (fixture: Fixture) =>
    film(
      await engineRecommendation(fixture, { attendees: ['teo'], count: 50 }),
      'Jardim Suspenso',
    ).evidence['teo']

  describe('the watchlist', () => {
    test('on both watchlists, the film gets one line: the latest', async () => {
      const fixture = useFixture()
      await importLetterboxdZip(fixture, letterboxdZip(JARDIM))
      await importTraktZip(fixture, traktWatchlist([JARDIM_ON_TRAKT]))

      expect((await teoOnJardim(fixture))?.map((e) => e.text)).toEqual([
        'está na lista do Trakt',
      ])
    })

    test('a Já visto of the film wins: a seen film is no longer wanted', async () => {
      const fixture = useFixture()
      await importLetterboxdZip(fixture, letterboxdZip(JARDIM))
      await importTraktZip(fixture, traktWatchlist([JARDIM_ON_TRAKT]))
      await fixture.ok(personSeen({ person: 'teo', film: 'tt9000301' }))

      expect((await teoOnJardim(fixture))?.map((e) => e.text)).toEqual([
        'já viu',
      ])
    })

    test('a Letterboxd export without a watchlist leaves the earlier one', async () => {
      const fixture = useFixture()
      await importLetterboxdZip(fixture, letterboxdZip(JARDIM))
      await importLetterboxdZip(
        fixture,
        zipOf([
          [
            'watched.csv',
            `${HEADER}2025-01-02,O Farol de Areia,2012,https://boxd.it/9a1\n`,
          ],
        ]),
      )

      expect((await teoOnJardim(fixture))?.map((e) => e.text)).toEqual([
        'está na lista do Letterboxd',
      ])
    })

    test('a new Trakt export replaces the watchlist of the earlier one', async () => {
      const fixture = useFixture()
      await importTraktZip(fixture, traktWatchlist([JARDIM_ON_TRAKT]))
      const report = await importTraktZip(fixture, traktWatchlist([]))

      expect(report.facts.watchlist).toBe(0)
      expect((await teoOnJardim(fixture))?.map((e) => e.text)).toEqual([
        'sem fato',
      ])
    })

    test('a new Simkl backup replaces the watchlist of the earlier one', async () => {
      const fixture = useFixture()
      await importSimklBackup(fixture, simklBackup('plantowatch'))
      await importSimklBackup(fixture, simklBackup('completed'))

      expect((await teoOnJardim(fixture))?.map((e) => e.text)).toEqual([
        'já viu',
      ])
    })

    test('a film on the IMDb Watchlist is the same Declarado, from IMDb', async () => {
      const fixture = useFixture()
      const report = await importImdbCsv(fixture, IMDB_WATCHLIST)

      expect(report.newFacts).toEqual({ ratings: 0, watchlist: 1 })
      expect(report.outsideCatalog).toEqual([
        { film: 'tt9028502', title: 'Cais' },
      ])
      const lines = await teoOnJardim(fixture)
      expect(lines).toHaveLength(1)
      expect(lines?.[0]).toMatchObject({
        text: 'está na lista do IMDb',
        source: 'IMDb de Teo',
        date: '2025-04-12',
        strength: 'moderate',
        kind: 'stated',
        contribution: 0.6,
      })
      expect(lines?.[0]?.factId).toMatch(/^imdb:/)
      expect((await fixture.ok(personImports('teo'))).imdb).toEqual({
        ratings: 0,
        watchlist: 1,
      })
    })

    test('a film on another CSV’s Watchlist is the same Declarado (#645)', async () => {
      const fixture = useFixture()
      await fixture.ok(
        importMappedCsv({
          person: 'teo',
          original: 'quero-ver.csv',
          content: new TextEncoder().encode(
            'Filme;Ano;Quando\nJardim Suspenso;2017;2025-05-01\n',
          ),
          mapping: {
            kind: 'watchlist',
            title: 'Filme',
            year: 'Ano',
            date: 'Quando',
          },
          author: AUTHOR,
        }),
      )
      const lines = await teoOnJardim(fixture)
      expect(lines).toHaveLength(1)
      expect(lines?.[0]).toMatchObject({
        text: 'está numa lista importada',
        source: 'CSV quero-ver.csv de Teo',
        date: '2025-05-01',
        strength: 'moderate',
        contribution: 0.6,
      })
    })

    test('a newer IMDb Watchlist without the film drops it', async () => {
      const fixture = useFixture()
      await importImdbCsv(fixture, IMDB_WATCHLIST)
      const header = IMDB_WATCHLIST.toString('utf8').split('\n')[0]
      await importImdbCsv(fixture, `${header}\n`)

      expect((await teoOnJardim(fixture))?.map((e) => e.text)).toEqual([
        'sem fato',
      ])
    })

    test('an IMDb Watchlist with a bad date is refused, naming the line', async () => {
      const fixture = useFixture()
      const outcome = await fixture.run(
        importImdb({
          person: 'teo',
          original: 'WATCHLIST.csv',
          content: new TextEncoder().encode(
            'Position,Const,Created,Title\n1,tt9000301,ontem,Jardim Suspenso\n',
          ),
          author: AUTHOR,
        }),
      )

      expect(outcome.output).toEqual({
        error: {
          code: 'invalid_file',
          message: 'WATCHLIST.csv, linha 2: data inválida em Created',
        },
      })
    })

    test('a Já visto wins over the IMDb Watchlist', async () => {
      const fixture = useFixture()
      await importImdbCsv(fixture, IMDB_WATCHLIST)
      await fixture.ok(personSeen({ person: 'teo', film: 'tt9000301' }))

      expect((await teoOnJardim(fixture))?.map((e) => e.text)).toEqual([
        'já viu',
      ])
    })
  })
})

describe('the predicted rating', () => {
  const bruno = (fixture: Fixture, vars: Vars) =>
    engineRecommendation(fixture, { attendees: ['bruno'], count: 50 }, vars)

  const neighbours = (out: Recommendation, title: string) =>
    (film(out, title).evidence['bruno'] ?? []).filter((e) =>
      e.text.includes('gosto parecido'),
    )

  test('comes from 1 or 2 neighbours too, with a low confidence and no Evidence (#1793)', async () => {
    const fixture = useFixture()
    const one = await bruno(fixture, tasteWeights(fixture, 1, 5))
    const two = await bruno(fixture, tasteWeights(fixture, 2, 5))

    const of = (out: Recommendation) =>
      film(out, 'Pequenos Milagres').predictedRating?.['bruno']
    expect(of(one)?.raters).toBe(1)
    expect(of(two)?.raters).toBe(2)
    // One or two neighbours who agree say no more than the prior: the spread is read as at least `prior_deviation` (2). One:
    // √((4 + 4) / 2) = 2, erf(1 / (2√2)) = 0,38; two: √((8 + 4) / 3 / 2) = 1,41, 0,52. Three who spread that much would read
    // 1,15 and 0,61.
    expect(of(one)?.confidence).toBe(0.38)
    expect(of(two)?.confidence).toBe(0.52)
    // The Evidence of the neighbours still asks for 3.
    expect(neighbours(one, 'Pequenos Milagres')).toEqual([])
    expect(neighbours(two, 'Pequenos Milagres')).toEqual([])
  })
})
