import { describe, expect, test } from 'vite-plus/test'
import {
  answerBillboard,
  compareStats,
  createHousehold,
  groupStats,
  householdHistory,
  importLetterboxd,
  joinSession,
  personCompatibility,
  personCreate,
  personSeen,
  personStats,
  publicStats,
  publicYearInReview,
  rebuild,
  recommendSession,
  type RecommendSessionRequest,
  recordFeedback,
  type RunOptions,
  satisfactionNow,
  setProfilePublic,
  signIn,
  type Vars,
  browseCatalog,
  markEpisodes,
  personRate,
  reloadData,
  yearInReview,
  yearsInReview,
  importTrakt,
  browseCount,
  claimByLink,
  createClaimLink,
  listCreate,
  groupYearInReview,
  groupYearsInReview,
  type FeedbackRequest,
} from '../../src/index.ts'
import { watch, legacyEntry, type LegacyEntry } from '../social/watch.ts'
import { doc, useFixture, type Fixture } from '../fixture.ts'
import { weightsWith } from '../recommendation/support.ts'
import { zipOf } from '../imports/zip.ts'
import { RECORDINGS } from '../sources/support.ts'

describe('group stats', () => {
  const AS_BRUNO = { owner: 'bruno' }

  // Group over time

  // Group stats over time (#613, map #586): for the Pessoas asked, the
  // Satisfação of each after every Session of the group with Feedback (what
  // the next Recomendação of the group would weigh then), the Aposta hit rate
  // of each from the Histórico de apostas, and the Compatibilidade of each
  // pair.

  const BET_FILM = 'tt9000105'

  /** A Session of Iara and Bruno whose 5th place was an Aposta. */
  const pastBet = (fixture: Fixture, id: string, facts = '') => {
    fixture.docs.write(
      doc('sessions', `${id}.md`),
      `---
date: 2026-11-19
owner: bruno
attendees: [iara, bruno]
rule: {name: default}
recommendation: [{position: 1, id: tt9000101}, {position: 5, id: ${BET_FILM}, bet: true}]
${facts}
---
`,
    )
  }

  test('the Aposta hit rate of each, by the Histórico de apostas', async () => {
    const fixture = useFixture()
    pastBet(
      fixture,
      'said-no',
      `votes: [{person: bruno, film: ${BET_FILM}, vote: 'no', date: 2026-11-19}]`,
    )
    pastBet(
      fixture,
      'liked-it',
      `chosen: ${BET_FILM}
feedback:
  recorded_on: 2026-11-20
  reactions: [{person: bruno, kind: report, reaction: liked}, {person: iara, kind: report, reaction: liked}]`,
    )
    pastBet(fixture, 'seen-swap')
    pastBet(fixture, 'owner-swap')
    const answer = (id: string, marks: string) =>
      fixture.ok(
        answerBillboard({
          session: id,
          text: `#cartaz ${id} v1\n5 ${BET_FILM} · ${marks}`,
        }),
        undefined,
        AS_BRUNO,
      )
    // The Trocar a Já vi marked is not a failure; the Dono's own is.
    await answer('seen-swap', 'já vi: bruno · trocar: já vi')
    await answer('owner-swap', 'trocar')
    await fixture.ok(rebuild)

    const stats = await fixture.ok(
      groupStats({ people: ['iara', 'bruno'] }),
      undefined,
      AS_BRUNO,
    )

    expect(stats.bets).toEqual([
      { person: 'iara', successes: 1, failures: 0, rate: 1 },
      { person: 'bruno', successes: 1, failures: 2, rate: 0.3333 },
    ])
  })

  // Household stats

  // A Casa's stats (#626, map #586): `groupStats` with a Casa takes its
  // members and the Sessions started from it, and its Satisfação reads the
  // Casa's own window (#492). Bruno and Quim are in two Casas: in the Casa do
  // Vôlei Bruno hated the film and Quim loved it, in the Casa da Praia the
  // other way round, and a night of the two with no Casa counts in neither.

  const recommend = async (
    fixture: Fixture,
    request: RecommendSessionRequest,
  ) =>
    fixture.ok(recommendSession({ count: 5, ...request }), undefined, AS_BRUNO)

  const householdStatsTold = async (
    fixture: Fixture,
    request: RecommendSessionRequest,
    ratings: string[],
  ) => {
    const { session } = await recommend(fixture, request)
    await fixture.ok(
      recordFeedback({
        session: session.id,
        film: 'Pequenos Milagres',
        ratings,
      }),
      undefined,
      AS_BRUNO,
    )
    return session.id
  }

  const casa = async (fixture: Fixture, name: string) =>
    (
      await fixture.ok(
        createHousehold({ name, members: ['quim'] }),
        undefined,
        AS_BRUNO,
      )
    ).household

  const twoCasas = async (fixture: Fixture) => {
    const volei = await casa(fixture, 'Casa do Vôlei')
    const praia = await casa(fixture, 'Casa da Praia')
    const voleiNight = await householdStatsTold(
      fixture,
      { attendees: [], household: volei },
      ['bruno=1', 'quim=5'],
    )
    const praiaNight = await householdStatsTold(
      fixture,
      { attendees: [], household: praia },
      ['bruno=5', 'quim=1'],
    )
    return { volei, praia, voleiNight, praiaNight }
  }

  test('a Filme escolhido names the Climas and the Restrições its Session asked (#3196)', async () => {
    const fixture = useFixture()
    const { session } = await recommend(fixture, {
      attendees: ['iara', 'bruno'],
      moods: ['tenso'],
      maxDuration: 110,
    })
    await fixture.ok(
      recordFeedback({ session: session.id, film: 'Pequenos Milagres' }),
      undefined,
      AS_BRUNO,
    )

    const stats = await fixture.ok(
      groupStats({ people: ['iara', 'bruno'] }),
      undefined,
      AS_BRUNO,
    )

    const [chosen] = stats.chosen
    expect(chosen?.moods).toEqual(['tenso'])
    expect(chosen?.constraints).toHaveLength(1)
    // The names the stats count them by.
    expect(stats.moods).toEqual([{ name: 'tenso', count: 1 }])
    expect(stats.constraints.map(({ name }) => name)).toEqual(
      chosen?.constraints,
    )
  })

  test('a member whose Conta sees not every other member still reads the Casa', async () => {
    const fixture = useFixture()
    const household = (
      await fixture.ok(
        createHousehold({
          name: 'Casa Nova',
          members: ['quim', 'iara', 'teo'],
        }),
        undefined,
        AS_BRUNO,
      )
    ).household
    // Iara claims her Pessoa: her Conta sees only herself, not Bruno.
    const iara = await fixture.ok(
      signIn({ sub: 'g-iara', email: 'iara@example.org', name: 'Iara' }),
    )
    if (iara.kind !== 'account') throw new Error('no account')

    const stats = await fixture.ok(groupStats({ household }), undefined, {
      account: iara.account,
      owner: iara.login.person,
    })

    expect(stats.people).toEqual(['bruno', 'quim', 'iara', 'teo'])
    expect(stats.sessions).toBe(0)
  })

  describe('the Satisfação of a Session with a Casa', () => {
    test('the satisfaction now of a Session reads its Casa', async () => {
      const fixture = useFixture()
      const { volei } = await twoCasas(fixture)
      const { session } = await recommend(fixture, {
        attendees: [],
        household: volei,
      })
      const now = (id?: string) =>
        fixture.ok(satisfactionNow(['bruno', 'quim'], id), undefined, AS_BRUNO)

      expect((await now(session.id)).people.map((p) => p.satisfaction)).toEqual(
        [0.1111, 1],
      )
      expect((await now(session.id)).people[0]?.line).toBe(
        'Nas últimas noites, você gostou menos (deu 2 de 10 a Pequenos Milagres). A escolha puxa para o seu lado.',
      )
      expect((await now()).people.map((p) => p.satisfaction)).toEqual([
        0.5556, 0.5556,
      ])
    })
  })

  describe('the Casa’s history', () => {
    test('a Casa with no told Session has no Satisfação, and another Dono does not see it', async () => {
      const fixture = useFixture()
      const nova = await casa(fixture, 'Casa Nova')
      await householdStatsTold(fixture, { attendees: ['bruno', 'quim'] }, [
        'bruno=1',
        'quim=5',
      ])

      const history = await fixture.ok(
        householdHistory({ household: nova }),
        undefined,
        AS_BRUNO,
      )

      expect(history.sessions).toEqual([])
      expect(history.satisfaction).toEqual([
        { person: 'bruno', satisfaction: null, sessions: 0 },
        { person: 'quim', satisfaction: null, sessions: 0 },
      ])
      const refused = await fixture.run(
        householdHistory({ household: nova }),
        undefined,
        { owner: 'vera' },
      )
      expect(refused.exitCode === 0 ? null : refused.output.error.code).toBe(
        'unknown_household',
      )
    })
  })

  // Compare

  // The taste comparison of two Pessoas (#622, map #586): their
  // Compatibilidade as her page gives it, the films both saw, the ones both
  // rated high on her own Escala, and each one's spread, genres, decades and
  // directors side by side.
  //
  // Every Pessoa of the fixture has fewer Notas than `[rating_percentile]
  // min_ratings`, so each Nota is read on the MovieLens population: 3,5 is
  // 0,59, 4 is 0,77, 4,5 is 0,92 and 5 is 0,98 (compatibility.test.ts).

  const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

  const MIN_SHARED = 'min_shared = 10\nfilms = 3'

  const LOW_MIN = 'min_shared = 2\nfilms = 3'

  // compareStats:
  test('the shared films and disagreements are the ones of her Compatibilidade', async () => {
    const fixture = useFixture()
    const weights = weightsWith(fixture, MIN_SHARED, LOW_MIN)

    const compared = await fixture.ok(
      compareStats({ a: 'bruno', b: 'quim' }),
      weights,
    )
    const { others } = await fixture.ok(
      personCompatibility({ person: 'bruno' }),
      weights,
    )

    const quim = others.find((o) => o.person === 'quim')
    expect(compared.minShared).toBe(2)
    expect(compared.shared).toBe(quim?.shared)
    expect(compared.agreement).toBe(quim?.agreement)
    expect(compared.disagreements).toEqual(quim?.diverge)
  })

  test('the films both saw count each Já visto of the two, rated or not', async () => {
    const fixture = useFixture()
    await fixture.ok(personCreate({ name: 'Olga' }))
    await fixture.ok(personCreate({ name: 'Pia' }))
    for (const film of ['tt9000201', 'tt9001902'])
      await fixture.ok(personSeen({ person: 'olga', film, author: AUTHOR }))
    for (const film of ['tt9000201', 'tt9003501'])
      await fixture.ok(personSeen({ person: 'pia', film, author: AUTHOR }))

    const compared = await fixture.ok(compareStats({ a: 'olga', b: 'pia' }))

    expect(compared.bothSeen).toBe(1)
    expect(compared.shared).toBe(0)
    expect(compared.bothLoved).toEqual([])
  })

  test("each one's side is her all-time stats", async () => {
    const fixture = useFixture()

    const compared = await fixture.ok(compareStats({ a: 'bruno', b: 'quim' }))

    const [bruno, quim] = compared.people
    expect([bruno.person, bruno.name, quim.person, quim.name]).toEqual([
      'bruno',
      'Bruno',
      'quim',
      'Quim',
    ])
    for (const side of compared.people) {
      const stats = await fixture.ok(
        personStats({ person: side.person, period: 'all' }),
      )
      expect(side.films).toBe(stats.totals.films)
      expect(side.ratings).toEqual(stats.ratings)
      expect(side.decades).toEqual(stats.decades)
      expect(side.genres).toEqual(stats.genres)
      expect(side.directors).toEqual(stats.crew.directors)
    }
  })

  test('a Pessoa with herself is invalid usage', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(compareStats({ a: 'bruno', b: 'Bruno' }))

    expect(outcome.output).toMatchObject({ error: { code: 'invalid_usage' } })
  })

  // Public stats

  // The Estatísticas and the Retrospectiva on her Perfil (#627, map #586):
  // anyone who may see her Perfil sees her own sections and her story of the
  // year, without her private Diário entries, her watchlist or anything of a
  // Session or of another Pessoa. A Perfil not public is `not_found`.

  const PUBLIC_STATS_AUTHOR = { name: 'Teste', email: 'teste@example.org' }

  const TMDB_ON: Vars = {
    FILMES_TMDB_CHAVE: 'chave-de-teste',
    FILMES_GRAVACOES: RECORDINGS,
  }

  /** A new Conta and her own Pessoa. */
  const signUp = async (fixture: Fixture, sub: string, name: string) => {
    const result = await fixture.ok(
      signIn({ sub, email: `${sub}@example.org`, name }),
    )
    if (result.kind !== 'account') throw new Error('no account')
    const as: RunOptions = {
      account: result.account,
      owner: result.login.person,
    }
    return { person: result.login.person, as }
  }

  /** `ok`, or the error's code. */
  const codeOf = async (outcome: ReturnType<Fixture['run']>) => {
    const done = await outcome
    return done.exitCode === 0 ? 'ok' : done.output.error.code
  }

  /** Ana with a Letterboxd diary of 2025, a public and a private Diário
   * entry, and a Session with her kid Lia. */
  const withAna = async (fixture: Fixture) => {
    const ana = await signUp(fixture, 'ana', 'Ana')
    await fixture.ok(
      importLetterboxd({
        person: 'ana',
        original: 'letterboxd-ana.zip',
        content: zipOf([
          [
            'diary.csv',
            'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n' +
              '2025-03-01,Linha Cruzada,2024,https://boxd.it/a1,5,,,2025-03-01\n',
          ],
        ]),
        author: PUBLIC_STATS_AUTHOR,
      }),
      TMDB_ON,
      ana.as,
    )
    await fixture.ok(
      watch(ana.person, {
        film: 'tt9000101',
        watched: '2026-11-18',
        rating: 9,
      }),
      {},
      ana.as,
    )
    await fixture.ok(
      watch(ana.person, {
        film: 'tt9000102',
        watched: '2026-11-19',
        rating: 2,
        private: true,
      }),
      {},
      ana.as,
    )
    await fixture.ok(
      personCreate({ name: 'Lia', author: PUBLIC_STATS_AUTHOR }),
      {},
      ana.as,
    )
    const opened = await fixture.ok(
      recommendSession({ attendees: ['ana', 'lia'], count: 3 }),
      {},
      ana.as,
    )
    return { fixture, ana, session: opened.session.id }
  }

  test('a guest, a kid, a closed Perfil and an unknown handle are not found', async () => {
    const { fixture, ana, session } = await withAna(useFixture())
    const guest = await fixture.ok(joinSession({ session, name: 'Marina' }))
    await fixture.ok(
      setProfilePublic({
        person: 'ana',
        public: false,
        author: PUBLIC_STATS_AUTHOR,
      }),
      {},
      ana.as,
    )

    for (const handle of ['ana', 'lia', guest.person, 'bruno', 'ninguem'])
      expect(
        await codeOf(
          fixture.run(publicStats({ handle, viewer: null, period: 'all' })),
        ),
      ).toBe('not_found')
  })

  test('a year counts her public entry and not the private one', async () => {
    const { fixture } = await withAna(useFixture())

    const stats = await fixture.ok(
      publicStats({ handle: 'ana', viewer: null, period: { year: 2026 } }),
    )

    // Both entries have a watch day in 2026 (#630); only the public one shows.
    expect(stats.totals.films).toBe(1)
    expect(stats.calendar.days.map((d) => d.date)).toEqual(['2026-11-18'])
    // The month's bar opens only the public entry's film too (#1724).
    expect(stats.calendar.titles.months['2026-11']).toHaveLength(1)
    expect(Object.values(stats.calendar.titles.months).flat()).toHaveLength(1)
  })

  // publicYearInReview:
  test('her story of the year, without her Sessions', async () => {
    const { fixture, session } = await withAna(useFixture())

    const review = await fixture.ok(
      publicYearInReview({ handle: 'ana', viewer: null, year: 2025 }),
    )

    expect(review).toMatchObject({ handle: 'ana', name: 'Ana', year: 2025 })
    expect(review.totals).toMatchObject({ films: 1, viewings: 1 })
    expect(review.top.map((f) => f.title)).toEqual(['Linha Cruzada'])
    expect(Object.keys(review)).not.toContain('sessions')
    expect(Object.keys(review)).not.toContain('favouriteChoice')
    const serialized = JSON.stringify(review)
    expect(serialized).not.toContain('lia')
    expect(serialized).not.toContain(session)
  })
})

describe('person stats', () => {
  const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

  const TMDB_ON: Vars = {
    FILMES_TMDB_CHAVE: 'chave-de-teste',
    FILMES_GRAVACOES: RECORDINGS,
  }

  // Person stats

  // The Estatísticas [stats] of a Pessoa (#610, map #586): sections over the
  // films of a period. All time, the set is her distinct Já vistos. The
  // expected values are counted by hand in tests/fixture/LEIAME.md
  // ("Estatísticas").

  /** Olga's diary: O Farol de Areia twice, Maré Baixa with Rewatch=Yes, and
   * Cidade de Vidro only in watched.csv. */
  const olgaExport = () =>
    zipOf([
      [
        'watched.csv',
        'Date,Name,Year,Letterboxd URI\n' +
          '2024-03-12,Cidade de Vidro,2018,https://boxd.it/w2\n',
      ],
      [
        'diary.csv',
        'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n' +
          '2024-01-11,O Farol de Areia,2012,https://boxd.it/d1,4.5,,,2024-01-10\n' +
          '2024-03-06,O Farol de Areia,2012,https://boxd.it/d2,,,,2024-03-05\n' +
          '2024-02-12,Maré Baixa,2015,https://boxd.it/d3,2,Yes,,2024-02-11\n',
      ],
    ])

  test('totals: a later viewing adds its runtime again, a rewatch mark alone does not; a film without one counts apart', async () => {
    const fixture = useFixture()
    await fixture.ok(personCreate({ name: 'Olga' }))
    await fixture.ok(
      importLetterboxd({
        person: 'olga',
        original: 'letterboxd-olga.zip',
        content: olgaExport(),
        author: AUTHOR,
      }),
      TMDB_ON,
    )
    // Rolo Perdido (tt9061001) has no runtime.
    await fixture.ok(
      personSeen({ person: 'olga', film: 'tt9061001', author: AUTHOR }),
    )

    const { totals } = await fixture.ok(
      personStats({ person: 'olga', period: 'all' }),
    )

    expect(totals.films).toBe(4)
    // O Farol de Areia twice; Maré Baixa, a Reprise with one viewing, once.
    expect(totals.viewings).toBe(5)
    // 112 + 98 + 121 once each, and 112 again.
    expect(totals.minutes).toBe(443)
    expect(totals.withoutDuration).toBe(1)
  })

  test('a Pessoa without Já vistos has empty sections', async () => {
    const fixture = useFixture()

    const stats = await fixture.ok(
      personStats({ person: 'teo', period: 'all' }),
    )

    expect(stats.totals).toEqual({
      films: 0,
      viewings: 0,
      minutes: 0,
      withoutDuration: 0,
      directors: 0,
      countries: 0,
    })
    expect(stats.ratings).toEqual({
      count: 0,
      mean: null,
      buckets: [],
      showRatings: 0,
    })
    expect(stats.decades).toEqual([])
  })

  test('a Série de TV is left out: her Nota of a show is no film', async () => {
    const fixture = useFixture()
    await fixture.ok(
      personRate({
        person: 'teo',
        ratings: [{ film: 'tt9050701', rating: 9 }],
        author: AUTHOR,
      }),
    )

    const stats = await fixture.ok(
      personStats({ person: 'teo', period: 'all' }),
    )

    expect(stats.totals.films).toBe(0)
    expect(stats.ratings.count).toBe(0)
    // Counted apart, so the page says why Avaliar counts one more (#1106).
    expect(stats.ratings.showRatings).toBe(1)
    expect(stats.decades).toEqual([])
    // A Nota of a show and no episode: no Séries tab (#1106).
    expect(stats.tabs.shows).toBe(false)
  })

  test('a name of no one is unknown_person, as on her page', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(
      personStats({ person: 'ninguém', period: 'all' }),
    )

    expect(outcome.exitCode).toBe(1)
    expect(outcome.output).toMatchObject({ error: { code: 'unknown_person' } })
  })

  test('a Pessoa without Já vistos has no themes', async () => {
    const fixture = useFixture()
    await fixture.ok(personCreate({ name: 'Olga' }))

    const { themes } = await fixture.ok(
      personStats({ person: 'olga', period: 'all' }),
    )

    expect(themes).toEqual({
      tags: { mostWatched: [], highestRated: [] },
      moods: { mostWatched: [], highestRated: [] },
    })
  })

  // Shows stats

  // Séries de TV in the Estatísticas and the Retrospectiva (#629, map #586):
  // her episode history (#513), apart from the films.

  // Vila Serena (2019–2022, by Q9050901): T1E1 44min, T1E2 46, T2E1 47,
  // T2E2 45, T3E1 52 (its last numbered), the special T0E1 60.
  const VILA = 'tt9050701'

  // O Vale Calado: T1E1 58min. Estação Norte (by Q9050901 too, no runtime
  // of its own): T1E1 29min.
  const VALE = 'tt9050702'

  const ESTACAO = 'tt9050703'

  const mark = (
    fixture: Fixture,
    show: string,
    episodes: ReadonlyArray<string>,
    date?: string,
  ) =>
    fixture.ok(
      markEpisodes({
        person: 'olga',
        show,
        episodes: [...episodes],
        ...(date === undefined ? {} : { date }),
      }),
    )

  /** Olga watched all of Vila Serena in 2025, its special without a day,
   * the first episode of Estação Norte in 2024 and of O Vale Calado in
   * 2025. */
  const withOlgaShows = async (fixture: Fixture) => {
    await fixture.ok(personCreate({ name: 'Olga' }))
    await mark(fixture, ESTACAO, ['tt9050731'], '2024-12-30')
    await mark(fixture, VILA, ['tt9050711'], '2025-01-05')
    await mark(fixture, VILA, ['tt9050712', 'tt9050713'], '2025-02-10')
    await mark(fixture, VILA, ['tt9050714'], '2025-03-01')
    await mark(fixture, VILA, ['tt9050715'], '2025-03-02')
    await mark(fixture, VILA, ['tt9050716'])
    await mark(fixture, VALE, ['tt9050721'], '2025-06-01')
    return fixture
  }

  test('all time counts every episode, the special without a day too, and her years', async () => {
    const fixture = await withOlgaShows(useFixture())

    const stats = await fixture.ok(
      personStats({ person: 'olga', period: 'all' }),
    )

    expect(stats.shows).toMatchObject({
      shows: 3,
      episodes: 8,
      minutes: 234 + 60 + 29 + 58,
      started: 3,
      months: [],
      years: [
        { year: 2024, episodes: 1 },
        { year: 2025, episodes: 6 },
      ],
    })
    expect(stats.shows.finished.map((f) => f.showId)).toEqual([VILA])
    expect(
      stats.shows.creators.mostWatched.map((c) => [c.key, c.films]),
    ).toEqual([['Q9050901', 2]])
  })

  test('the Retrospectiva is offered for a year with episodes only, and tells her shows', async () => {
    const fixture = await withOlgaShows(useFixture())
    const december = { FILMES_HOJE: '2026-12-02' }

    expect(
      await fixture.ok(yearsInReview({ person: 'olga' }), december),
    ).toEqual([2025, 2024])
    const review = await fixture.ok(
      yearInReview({ person: 'olga', year: 2025 }),
      december,
    )
    expect(review.totals.films).toBe(0)
    expect(review.shows).toMatchObject({ shows: 2, episodes: 6, started: 2 })
    expect(review.shows.finished.map((f) => f.showId)).toEqual([VILA])
  })

  test('her Perfil shows her shows too', async () => {
    const fixture = useFixture()
    const signed = await fixture.ok(
      signIn({ sub: 'ana', email: 'ana@example.org', name: 'Ana' }),
    )
    if (signed.kind !== 'account') throw new Error('no account')
    await fixture.ok(
      markEpisodes({
        person: 'ana',
        show: VILA,
        episodes: ['tt9050711'],
        date: '2025-01-05',
      }),
    )

    const stats = await fixture.ok(
      publicStats({ handle: 'ana', viewer: null, period: { year: 2025 } }),
    )

    expect(stats.shows).toMatchObject({ shows: 1, episodes: 1, minutes: 44 })
  })

  test('the Galeria of a creator includes her shows', async () => {
    const fixture = useFixture()
    const result = await fixture.ok(
      browseCatalog({ kind: 'show', include: { people: ['Q9050901'] } }),
    )
    expect(result.films.map((f) => f.id).sort()).toEqual([VILA, ESTACAO])
  })

  // Diary viewings

  // Diário entries as Assistidas (#630, map #586), as the watches of the Histórico they became (#1744): an entry with a
  // watch day is an Assistida on that day, its Revisão a Reprise; "não lembro" is a Já visto only. A private entry counts in
  // her own stats, not in the public ones.

  const DIARY_VIEWINGS_AUTHOR = { name: 'Ana', email: 'ana@example.org' }

  /** A new Conta and her own Pessoa. */
  const signUp = async (fixture: Fixture, sub: string, name: string) => {
    const result = await fixture.ok(
      signIn({ sub, email: `${sub}@example.org`, name }),
    )
    if (result.kind !== 'account') throw new Error('no account')
    const as: RunOptions = {
      account: result.account,
      owner: result.login.person,
    }
    return { person: result.login.person, as }
  }

  /** Ana's Diário: O Farol de Areia on 2024-01-01 and again, a Revisão, on
   * 2024-03-05; Maré Baixa privately on 2024-01-09; Cidade de Vidro without a
   * day. */
  const withAnaDiary = async (fixture: Fixture) => {
    const ana = await signUp(fixture, 'ana', 'Ana')
    const add = (id: string, fields: LegacyEntry) =>
      legacyEntry(fixture.docs, ana.person, id, fields)
    add('2024-01-01-1', { film: 'tt9000101', watched: '2024-01-01', rating: 8 })
    add('2024-03-05-1', {
      film: 'tt9000101',
      watched: '2024-03-05',
      rewatched: true,
    })
    add('2024-01-09-1', {
      film: 'tt9000102',
      watched: '2024-01-09',
      private: true,
    })
    add('2024-01-10-1', { film: 'tt9000103', watched: null })
    await fixture.ok(reloadData)
    return { fixture, person: ana.person }
  }

  test('a private Diário entry is out of the public stats', async () => {
    const { fixture, person } = await withAnaDiary(useFixture())

    const year = await fixture.ok(
      personStats({ person, period: { year: 2024 }, audience: 'public' }),
    )
    const all = await fixture.ok(
      personStats({ person, period: 'all', audience: 'public' }),
    )

    expect(year.calendar.days).toEqual([
      { date: '2024-01-01', viewings: 1 },
      { date: '2024-03-05', viewings: 1 },
    ])
    expect(year.totals).toMatchObject({ films: 1, minutes: 112 * 2 })
    expect(year.calendar.years).toEqual([2024])
    // Maré Baixa is a Já visto only through the private entry.
    expect(all.totals.films).toBe(2)
  })

  /** Ana's Letterboxd diary: O Farol de Areia on 2024-01-10 and Maré Baixa on
   * 2024-02-11. */
  const anaLetterboxd = () =>
    zipOf([
      [
        'diary.csv',
        'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n' +
          '2024-01-11,O Farol de Areia,2012,https://boxd.it/a1,4.5,,,2024-01-10\n' +
          '2024-02-12,Maré Baixa,2015,https://boxd.it/a2,2,,,2024-02-11\n',
      ],
    ])

  test('a former Diário entry on another day is another viewing, as the Histórico lists it (#2959)', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await fixture.ok(
      importLetterboxd({
        person: ana.person,
        original: 'letterboxd-ana.zip',
        content: anaLetterboxd(),
        author: DIARY_VIEWINGS_AUTHOR,
      }),
      TMDB_ON,
      ana.as,
    )
    const add = async (id: string, fields: LegacyEntry) => {
      legacyEntry(fixture.docs, ana.person, id, fields)
      await fixture.ok(reloadData)
    }
    // She rated both in the Diário on another day, without the Revisão.
    await add('2026-11-20-1', {
      film: 'tt9000101',
      watched: '2026-11-20',
      rating: 9,
    })
    await add('2026-11-20-2', {
      film: 'tt9000102',
      watched: '2026-11-20',
      rating: 5,
    })

    const all = await fixture.ok(
      personStats({ person: ana.person, period: 'all' }),
    )
    expect(all.calendar.repeats).toEqual({ first: 2, repeats: 2 })
    expect(all.totals).toMatchObject({
      films: 2,
      viewings: 4,
      minutes: (112 + 98) * 2,
    })

    await add('2026-11-20-3', {
      film: 'tt9000101',
      watched: '2024-06-01',
      rewatched: true,
      created: '2026-11-20',
    })
    const again = await fixture.ok(
      personStats({ person: ana.person, period: 'all' }),
    )
    expect(again.calendar.repeats).toEqual({ first: 2, repeats: 3 })
    expect(
      again.mostWatchedFilms.map((film) => [film.filmId, film.viewings]),
    ).toEqual([
      ['tt9000101', 3],
      ['tt9000102', 2],
    ])
  })
})

describe('progress', () => {
  const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

  const DECEMBER: Vars = { FILMES_HOJE: '2026-12-02' }

  test('the watchlist: films on it now, and how many of the listed she saw', async () => {
    const fixture = useFixture()
    const item = (imdb: string, title: string, year: number) => ({
      listed_at: '2025-03-10T21:00:00.000Z',
      type: 'movie',
      movie: { title, year, ids: { imdb } },
    })
    await fixture.ok(
      importTrakt({
        person: 'teo',
        original: 'trakt-teo.zip',
        content: zipOf([
          [
            'trakt-export/watchlist.json',
            JSON.stringify([
              item('tt9000301', 'Jardim Suspenso', 2017),
              item('tt9016501', 'Cais', 2010),
            ]),
          ],
        ]),
        author: AUTHOR,
      }),
    )
    await fixture.ok(
      personSeen({ person: 'teo', film: 'tt9016501', author: AUTHOR }),
    )

    const { progress } = await fixture.ok(
      personStats({ person: 'teo', period: 'all' }),
    )

    expect(progress.watchlist).toMatchObject({
      current: 1,
      listed: 2,
      seen: 1,
      titles: [
        { title: 'Jardim Suspenso', seen: false },
        { title: 'Cais', seen: true },
      ],
    })
  })

  // List progress

  // Progress on her own Listas (#631, map #586): seen / total for each Lista
  // she made and each one of whom she follows, and `personStats` narrowed to
  // a Lista, whose set is its films she saw. A Lista counts only when she and
  // whoever asks may both see it. Maré Baixa (102) is Drama and Romance, O
  // Farol de Areia (101) and Cidade de Vidro (103) Drama (tests/fixture/
  // LEIAME.md, "Estatísticas").

  /** A new Conta and her own Pessoa. */
  const signUp = async (fixture: Fixture, sub: string, name: string) => {
    const result = await fixture.ok(
      signIn({ sub, email: `${sub}@example.org`, name }),
    )
    if (result.kind !== 'account') throw new Error('no account')
    const as: RunOptions = {
      account: result.account,
      owner: result.login.person,
    }
    return { person: result.login.person, as }
  }

  const saw = async (
    fixture: Fixture,
    person: string,
    films: ReadonlyArray<string>,
  ) => {
    for (const film of films)
      await fixture.ok(personSeen({ person, film, author: AUTHOR }))
  }

  const items = (films: ReadonlyArray<string>) =>
    films.map((film) => ({ film }))

  test('a keeper never sees her private Lista in her stats', async () => {
    const fixture = useFixture()
    const vera = await fixture.ok(
      signIn({ sub: 'g-vera', email: 'vera@example.org', name: null }),
    )
    if (vera.kind !== 'account') throw new Error('no account')
    const asVera: RunOptions = { account: vera.account, owner: 'vera' }
    const { token } = await fixture.ok(
      createClaimLink({ person: 'teo' }),
      {},
      asVera,
    )
    const teo = await fixture.ok(
      claimByLink({
        token,
        identity: { sub: 'g-teo', email: 'teo@example.org', name: null },
      }),
    )
    if (teo.kind !== 'account') throw new Error('no account')
    const asTeo: RunOptions = { account: teo.account, owner: 'teo' }
    const secret = await fixture.ok(
      listCreate({
        title: 'Segredo',
        items: items(['tt9000101']),
        visibility: 'private',
      }),
      {},
      asTeo,
    )

    const his = await fixture.ok(
      personStats({ person: 'teo', period: 'all' }),
      {},
      asTeo,
    )
    expect(his.progress.filmLists.map((l) => l.title)).toEqual(['Segredo'])

    const kept = await fixture.ok(
      personStats({ person: 'teo', period: 'all' }),
      {},
      asVera,
    )
    expect(kept.progress.filmLists).toEqual([])
    const narrowed = await fixture.run(
      personStats({ person: 'teo', period: 'all', list: secret.id }),
      {},
      asVera,
    )
    expect(narrowed.output).toMatchObject({ error: { code: 'not_found' } })
  })

  test('Galeria shows the missing films of a Lista only to someone who can see it', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    await saw(fixture, ana.person, ['tt9000101'])
    const list = await fixture.ok(
      listCreate({
        title: 'Minha lista',
        visibility: 'private',
        items: items(['tt9000101', 'tt9000102']),
      }),
      {},
      ana.as,
    )
    const request = { filmList: list.id, seen: 'unseen' } as const
    const page = await fixture.ok(browseCatalog(request), {}, ana.as)
    expect(page.films.map((f) => f.id)).toEqual(['tt9000102'])
    expect(await fixture.ok(browseCount(request), {}, ana.as)).toEqual({
      total: 1,
    })
    const denied = await fixture.run(
      browseCatalog({ filmList: list.id }),
      {},
      beto.as,
    )
    expect(denied.output).toMatchObject({ error: { code: 'not_found' } })
  })

  // Year in review

  // The Retrospectiva [year in review] of a Pessoa (#624, map #586): her year
  // told as a story, from her Assistidas of the year and the Sessions she was
  // among the Presentes of. Offered for a past year always, and for the
  // current one from December 1st.

  const TMDB_ON: Vars = {
    FILMES_TMDB_CHAVE: 'chave-de-teste',
    FILMES_GRAVACOES: RECORDINGS,
  }

  /** The six films her diary resolves, with her rating (0,5 to 5) on the
   * first entry of each. */
  const FILMS = [
    ['Linha Cruzada', 2024, '5'],
    ['O Farol de Areia', 2012, '4.5'],
    ['Maré Baixa', 2015, '2'],
    ['Cidade de Vidro', 2018, '4'],
    ["Noite d'Estreia", 2022, '3.5'],
    ['Jardim Suspenso', 2017, '3'],
  ] as const

  const day = (offset: number) =>
    new Date(Date.UTC(2025, 0, 1 + offset)).toISOString().slice(0, 10)

  /** 101 days in a row from 2025-01-01, one film a day, the six in turn,
   * one film in 2024 and one in 2026. */
  const olgaYear = () => {
    const rows = Array.from({ length: 101 }, (_, i) => {
      const [name, year, rating] = FILMS[i % FILMS.length]!
      return `${day(i)},${name},${year},https://boxd.it/r${i},${i < 6 ? rating : ''},,,${day(i)}`
    })
    rows.push(
      '2024-06-01,O Farol de Areia,2012,https://boxd.it/old,,,,2024-06-01',
      '2026-03-01,Cidade de Vidro,2018,https://boxd.it/new,,,,2026-03-01',
    )
    return zipOf([
      [
        'diary.csv',
        'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n' +
          rows.join('\n') +
          '\n',
      ],
    ])
  }

  const withOlgaYear = async (fixture: Fixture) => {
    await fixture.ok(personCreate({ name: 'Olga' }))
    await fixture.ok(
      importLetterboxd({
        person: 'olga',
        original: 'letterboxd-olga.zip',
        content: olgaYear(),
        author: AUTHOR,
      }),
      TMDB_ON,
    )
    return fixture
  }

  test('nobody seen twice: no director nor actor, not the first of a tie at 1 (#1106)', async () => {
    const fixture = await withOlgaYear(useFixture())

    // 2024 has one film of hers, O Farol de Areia: everyone in it is at 1.
    const review = await fixture.ok(
      yearInReview({ person: 'olga', year: 2024 }),
    )

    expect(review.totals.films).toBe(1)
    expect(review.director).toBeNull()
    expect(review.actor).toBeNull()
  })

  test('the Sessions she was in and the Filme escolhido she liked most', async () => {
    const fixture = useFixture()
    const tell = async (rating: string) => {
      const { session, films } = await fixture.ok(
        recommendSession({ attendees: ['bruno', 'iara'] }),
        DECEMBER,
        {
          owner: 'bruno',
        },
      )
      await fixture.ok(
        recordFeedback({
          session: session.id,
          film: films[0]!.id,
          ratings: [`bruno=${rating}`, 'iara=3'],
        }),
        DECEMBER,
        { owner: 'bruno' },
      )
      return { session: session.id, film: films[0]!.id }
    }
    const loved = await tell('4.5')
    await tell('3.5')

    const review = await fixture.ok(
      yearInReview({ person: 'bruno', year: 2026 }),
      DECEMBER,
      { owner: 'bruno' },
    )

    expect(review.sessions).toBe(2)
    expect(review.favouriteChoice).toMatchObject({
      session: loved.session,
      film: loved.film,
      rating: 9,
    })
  })

  test('a name of no one is unknown_person', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(
      yearInReview({ person: 'ninguem', year: 2025 }),
    )

    expect(outcome.output).toMatchObject({ error: { code: 'unknown_person' } })
  })

  // yearsInReview:
  test('her years with an Assistida, the current one only from December 1st', async () => {
    const fixture = await withOlgaYear(useFixture())

    expect(await fixture.ok(yearsInReview({ person: 'olga' }))).toEqual([
      2025, 2024,
    ])
    expect(
      await fixture.ok(yearsInReview({ person: 'olga' }), DECEMBER),
    ).toEqual([2026, 2025, 2024])
  })

  // Year in review group

  // The Retrospectiva of a Casa or a group (#625, map #586): their year
  // together, over a Casa's own Sessions (`household:`) or the Sessions
  // every Pessoa asked was in. Bruno and Quim have the Casa do Vôlei, where
  // Bruno hated the first night and both liked the second, the Casa da
  // Praia, and one night without a Casa.

  const AS_BRUNO = { owner: 'bruno' }

  const told = async (
    fixture: Fixture,
    request: RecommendSessionRequest,
    reaction: Omit<FeedbackRequest, 'session' | 'film'>,
  ) => {
    const { session } = await fixture.ok(
      recommendSession({ count: 5, ...request }),
      undefined,
      AS_BRUNO,
    )
    await fixture.ok(
      recordFeedback({
        session: session.id,
        film: 'Pequenos Milagres',
        ...reaction,
      }),
      undefined,
      AS_BRUNO,
    )
    return session.id
  }

  const casa = async (fixture: Fixture, name: string) =>
    (
      await fixture.ok(
        createHousehold({ name, members: ['quim'] }),
        undefined,
        AS_BRUNO,
      )
    ).household

  const year = async (fixture: Fixture) => {
    const volei = await casa(fixture, 'Casa do Vôlei')
    const praia = await casa(fixture, 'Casa da Praia')
    const divided = await told(
      fixture,
      { attendees: [], household: volei },
      { ratings: ['bruno=1', 'quim=5'] },
    )
    await told(
      fixture,
      { attendees: [], household: praia },
      { ratings: ['bruno=5', 'quim=5'] },
    )
    const liked = await told(
      fixture,
      { attendees: [], household: volei },
      { ratings: ['bruno=4', 'quim=4'] },
    )
    const alone = await told(
      fixture,
      { attendees: ['bruno', 'quim'] },
      { ratings: ['bruno=3', 'quim=3'] },
    )
    return { volei, divided, liked, alone }
  }

  const review = (
    fixture: Fixture,
    request: Parameters<typeof groupYearInReview>[0],
  ) => fixture.ok(groupYearInReview(request), DECEMBER, AS_BRUNO)

  test('a group’s year: every Session they were all in, Casa or not', async () => {
    const fixture = useFixture()
    const { alone } = await year(fixture)

    const story = await review(fixture, {
      people: ['quim', 'bruno'],
      year: 2026,
    })

    expect(story.household).toBeNull()
    expect(story.people).toEqual(['quim', 'bruno'])
    expect(story.sessions).toBe(4)
    expect(story.satisfaction?.session).toBe(alone)
    // The Praia night: 10 and 10 of 10, the latest of a tie.
    expect(story.mostLiked).toMatchObject({ liking: 1 })
  })

  test('the years on offer: with a Session, the current one from December 1st', async () => {
    const fixture = useFixture()
    const { volei } = await year(fixture)
    const years = (vars?: Vars) =>
      fixture.ok(groupYearsInReview({ household: volei }), vars, AS_BRUNO)

    const november = await fixture.run(
      groupYearInReview({ household: volei, year: 2026 }),
      undefined,
      AS_BRUNO,
    )

    const history = (vars?: Vars) =>
      fixture.ok(householdHistory({ household: volei }), vars, AS_BRUNO)

    expect(await years()).toEqual([])
    expect(await years(DECEMBER)).toEqual([2026])
    // The Casa's page links them.
    expect((await history()).reviewYears).toEqual([])
    expect((await history(DECEMBER)).reviewYears).toEqual([2026])
    expect(november.output).toMatchObject({ error: { code: 'invalid_usage' } })
    expect(
      await fixture.ok(
        groupYearsInReview({ people: ['bruno', 'iara'] }),
        DECEMBER,
        AS_BRUNO,
      ),
    ).toEqual([])
  })
})
