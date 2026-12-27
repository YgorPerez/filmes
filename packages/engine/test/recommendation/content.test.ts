import {
  readFileSync,
  writeFileSync,
  appendFileSync,
  cpSync,
  existsSync,
} from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  choiceSettingsSet,
  personState,
  pyRound,
  recommend,
  CREDITS,
  firstSentence,
  billboardModel,
  rebuild,
  recommendSession,
  panelSliders,
  type Recommendation,
  importImdb,
  shelfPage,
  shelves,
  type Shelf,
  type Shelves,
  tip,
  TIP_POOL,
  type Tip,
  type TipRequest,
  type RecommendRequest,
  recordFeedback,
  answerBillboard,
  type SessionRecommendation,
  personVeto,
  popularTags,
  searchTags,
  sessionRedoRequest,
  expandSeed,
  consult,
  personCreate,
  answerPairwise,
  decidePairwise,
  pairwiseQuestions,
  type Vars,
  personView,
  browseCatalog,
  predictionBreakdown,
  type BrowseFilm,
  evidenceToJson,
  KINDS,
  makeEvidence,
  requestLine,
  RULE_NAMES,
  STRENGTHS,
  withoutFact,
  type Weights,
  ratingPercentile,
  ratingScale,
  ratingStrength,
  type RatingPercentile,
  ratingAtPercentile,
  tasteNeighborsStrength,
} from '../../src/index.ts'
import { suiteFixture, useFixture, type Fixture, ROOT } from '../fixture.ts'
import {
  engineRecommendation,
  evidenceOf,
  film,
  weightsWith,
  titles,
  addModelTags,
  withoutPosterWarning,
  tasteWeights,
} from './support.ts'
import { makeAnime } from '../make-anime.ts'
import { titledCatalog } from '../titled-catalog.ts'
import { RECORDED } from '../sources/support.ts'
import { Effect } from 'effect'
import * as names from '../python-names.ts'

describe('content', () => {
  const all = (fixture: Fixture, count = 100, vars = {}) =>
    engineRecommendation(fixture, { attendees: ['dono'], count }, vars)

  describe('the content path', () => {
    test('a predicate left out of the weights is no path', async () => {
      const fixture = useFixture()
      const engine = weightsWith(fixture, '\nwriter = 0.8\n', '\n')

      expect(
        evidenceOf(await all(fixture, 100, engine), 'Maré Cheia', 'bruno'),
      ).toEqual([['sem fato', 'weak', 'guess', 0]])
    })

    test('a predicate the path cannot word is invalid config', async () => {
      // Python's message named `[caminho.peso]` (a decision of #90).
      const fixture = useFixture()
      const weights = join(fixture.root, 'weights-test.toml')
      const text = readFileSync(join(fixture.config, 'weights.toml'), 'utf8')
      writeFileSync(
        weights,
        text.replace('\nwriter = 0.8\n', '\nwriter = 0.8\npais = 0.1\n'),
      )

      const outcome = await fixture.run(recommend({ attendees: ['dono'] }), {
        FILMES_PESOS: weights,
      })
      expect(outcome.output).toEqual({
        error: {
          code: 'invalid_config',
          message:
            '[path.weight] pais: o caminho de conteúdo não sabe redigir esse predicado',
        },
      })
    })
  })

  /** Bruno's cast weight of Como o app escolhe (#1300); the default is 0.5. */
  const castWeight = (fixture: Fixture, cast?: number) =>
    fixture.ok(
      choiceSettingsSet({
        person: 'bruno',
        settings: cast === undefined ? {} : { links: { cast } },
      }),
    )

  describe('her weight of a link', () => {
    test('Voltar ao padrão undoes it', async () => {
      const fixture = useFixture()
      await castWeight(fixture, 0)
      await castWeight(fixture)

      expect(
        evidenceOf(await all(fixture, 60), 'Voo Noturno', 'bruno')[0]?.[1],
      ).toBe('moderate')
    })
  })

  describe('every Evidence counts, with diminishing returns', () => {
    // #997: sorted by magnitude, the i-th contribution weighs decay^(i − 1);
    // the Já visto stays outside and counts whole.
    const sigmoid = (sum: number) => pyRound(1 / (1 + Math.exp(-sum)), 4)

    const defaultUtility = suiteFixture((fixture) => all(fixture, 60))

    test('a weaker Evidence still raises the utility', () => {
      const f = film(defaultUtility(), 'As Horas Lentas')
      const contributions = (f.evidence['bruno'] ?? []).map(
        (e) => e.contribution,
      )
      const [strongest] = [...contributions].sort(
        (a, b) => Math.abs(b) - Math.abs(a),
      )

      expect(f.utility['bruno']).toBeGreaterThan(sigmoid(strongest ?? 0))
    })
  })

  describe('a link with no genre in common', () => {
    const lowVotes = async (fixture: Fixture) =>
      all(
        fixture,
        200,
        weightsWith(fixture, 'min_votes = 1000', 'min_votes = 900'),
      )

    const strengths = (out: Awaited<ReturnType<typeof all>>, title: string) =>
      evidenceOf(out, title, 'bruno')
        .filter(([text]) => text.includes('Helena Prado'))
        .map(([, strength]) => strength)

    const lowVotesContent = suiteFixture(lowVotes)

    test('keeps the link ceiling on a film that shares a genre with the seed', () => {
      const out = lowVotesContent()
      expect(strengths(out, 'Ensaio Aberto')).toContain('strong')
    })

    test("caps a director's documentary at weak when the seeds are dramas", () => {
      const out = lowVotesContent()
      const found = strengths(out, 'Bastidores do Farol')
      expect(found.length).toBeGreaterThan(0)
      expect(new Set(found)).toEqual(new Set(['weak']))
    })
  })

  describe('genre labels in the content path', () => {
    /** Poeira's genre as `label`, with only an English label on Wikidata. */
    const englishGenre = async (fixture: Fixture, label: string) => {
      const read = (name: string) =>
        readFileSync(join(ROOT, 'tests/fixture/catalogo', name), 'utf8')
      return titledCatalog(fixture, {
        files: {
          'entidades.csv': read('entidades.csv').replace(
            'Q9001904,faroeste',
            `Q9001904,${label}`,
          ),
          'rotulos_wikidata.csv': `${read('rotulos_wikidata.csv')}Q9001904,,${label},,\n`,
        },
      })
    }

    const acidWestern = suiteFixture(async (fixture) => {
      const before = film(await all(fixture), 'Poeira')
      const vars = await englishGenre(fixture, 'acid western film')
      const after = film(await all(fixture, 100, vars), 'Poeira')
      await fixture.ok(
        personState({
          person: 'bruno',
          text: 'adoro esses faroestes',
          target: 'Q9001904',
          reaction: 'like',
        }),
        vars,
      )

      const declared = evidenceOf(
        await all(fixture, 100, vars),
        'Poeira',
        'bruno',
      )
      return { before, after, declared }
    })

    test('a genre with no Portuguese words still counts, with no line (#1058)', () => {
      const { before, after } = acidWestern()

      expect(before.evidence['bruno']?.[0]?.text).toMatch(
        /^do gênero faroeste/u,
      )
      expect(after.evidence['bruno']).toEqual([])
      expect(after.utility['bruno']).toBe(before.utility['bruno'])
    })

    test('a Declarado about a genre with no Portuguese words leaves the genre out (#1058)', () => {
      const [line] = acidWestern().declared

      expect(line?.[0]).toBe('disse "adoro esses faroestes"')
    })
  })

  // #3811: a Declarado reaches every credit of the person, the editor,
  // the costume designer and the production designer among them.
  test('a Declarado names the new crew roles in words, after the roles from before', async () => {
    const fixture = useFixture()
    const read = (name: string) =>
      readFileSync(join(ROOT, 'tests/fixture/catalogo', name), 'utf8')
    const edge = (film: string, role: string) =>
      `${film},${role},Q9381101,Wikidata,2026-11-20\n`
    const vars = await titledCatalog(fixture, {
      files: {
        'entidades.csv': `${read('entidades.csv')}Q9381101,Lia Moura\n`,
        'arestas.csv':
          read('arestas.csv') +
          edge('tt9001904', 'diretor_de_arte') +
          edge('tt9001902', 'figurinista') +
          edge('tt9001902', 'roteiro'),
      },
    })
    await fixture.ok(
      personState({
        person: 'bruno',
        text: 'adoro a Lia Moura',
        target: 'Q9381101',
        reaction: 'like',
      }),
      vars,
    )

    const out = await all(fixture, 100, vars)
    const lines = (title: string) =>
      evidenceOf(out, title, 'bruno')
        .map(([text]) => text)
        .filter((text) => text.includes('Lia Moura'))

    expect(lines('Poeira')).toEqual([
      'disse "adoro a Lia Moura"; direção de arte: Lia Moura',
    ])
    expect(lines('Voo Noturno')).toEqual([
      'disse "adoro a Lia Moura"; roteiro: Lia Moura',
    ])
  })

  // Credits

  // The credits page's list (#292): every source the engine reads, with the
  // wording its terms require, once, so the cards carry none.

  const named = (source: string) => {
    const credit = CREDITS.find((c) => c.source === source)
    if (!credit) throw new Error(`no credit for ${source}`)
    return credit
  }

  describe('the credits', () => {
    test('OMDb and MovieLens get what their licenses ask', () => {
      expect(named('OMDb').notice).toContain('CC BY-NC 4.0')
      expect(named('Wikipedia').notice).toContain('CC BY-SA 4.0')
      expect(named('MovieLens').notice).toContain('não endossa')
      expect(named('Wikidata').notice).toContain('CC0')
      expect(named('Letterboxd').notice).toBeNull()
    })

    // #2537: the playback sources. IMDb's line is the statement its
    // non-commercial licence asks for, word for word; DeepL's terms ask
    // the translation to name it and not to make it answer for the text.
    test('IMDb, DeepL and the subtitle sources get what their terms ask', () => {
      expect(named('IMDb').notice).toBe(
        'Information courtesy of IMDb (https://www.imdb.com). Used with permission.',
      )
      expect(named('DeepL').notice).toContain('traduzida · DeepL')
      expect(named('DeepL').notice).toContain('não responde')
      // Map #2650: the credit a free OpenSubtitles.com key must show.
      expect(named('OpenSubtitles').notice).toBe(
        'Subtitles provided by OpenSubtitles.com',
      )
      expect(named('OpenSubtitles').url).toBe('https://opensubtitles.com')
      expect(named('Subdl').url).toBe('https://subdl.com')
      expect(named('SubSource').url).toBe('https://subsource.net')
      expect(named('SkipTheFiller').notice).toContain('CC BY 4.0')
      expect(named('AniSkip').notice).toContain('ODbL 1.0')
      expect(named('IntroDB').notice).toContain('introdb.app')
    })
  })

  // Edges

  // Pieces of the pipeline with cases the fixture does not reach: the first
  // sentence of a synopsis and the order of Sessions on the same day.

  test.each([
    [null, null],
    ['', null],
    ['Sem ponto final', 'Sem ponto final'],
    ['Uma frase. Outra.', 'Uma frase.'],
    ['O Sr. Lemos chega. Depois sai.', 'O Sr. Lemos chega.'],
    [
      'A história do físico J. Robert Oppenheimer. Ele cria a bomba.',
      'A história do físico J. Robert Oppenheimer.',
    ],
    [
      'A vida de J.R.R. Tolkien. Depois, a guerra.',
      'A vida de J.R.R. Tolkien.',
    ],
    [
      'Um filme (A. Hitchcock dirige). Outra.',
      'Um filme (A. Hitchcock dirige).',
    ],
    ['Nos EUA. Outra.', 'Nos EUA.'],
    ['Ele disse "chega!" e saiu.', 'Ele disse "chega!"'],
    ['Fim… e mais', 'Fim…'],
    ['Versão 2.0 saiu. Ok', 'Versão 2.0 saiu.'],
    ['. começa com ponto', '.'],
    ['Dr.\u{2003}Lemos chega.', 'Dr.\u{2003}Lemos chega.'],
    ['Termina na quebra.\n', 'Termina na quebra.'],
  ])('the first sentence of %j is %j', (text, sentence) => {
    expect(firstSentence(text)).toBe(sentence)
  })
})

describe('critics', () => {
  const request = { attendees: ['teo'], since: 2025, count: 3 }

  // Critics

  // The critics' score (#282): Rotten Tomatoes and Metacritic, read from the
  // OMDb answer of a film in the top `[constraints] on_demand_reach`, show as
  // film lines and add a bonus that reorders only within that top.

  // Only the three films of `tests/fixture/critics` are from 2025: by votes,
  // Meia-Luz, Os Telhados and Rua Larga, all "só palpites" for Teo.

  /** Adds the critics' films to a private catalog copy, so the
   * recorded recommendations keep their inputs. */
  const addCriticsFilms = async (fixture: Fixture): Promise<void> => {
    const catalog = join(fixture.root, 'catalog')
    cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
    const csv = readFileSync(
      join(ROOT, 'tests/fixture/critics/filmes.csv'),
      'utf8',
    )
    appendFileSync(
      join(catalog, 'filmes.csv'),
      csv.slice(csv.indexOf('\n') + 1),
    )
    await fixture.ok(rebuild, { FILMES_CATALOGO: catalog })
  }

  const criticsOf = (item: {
    filmLines: ReadonlyArray<{ source: string | null }>
  }) => item.filmLines.filter((line) => line.source === 'OMDb')

  describe("the critics' score", () => {
    test('a recorded OMDb answer gives the lines and moves the film up', async () => {
      const fixture = useFixture()
      await addCriticsFilms(fixture)

      const out = await fixture.ok(recommendSession(request), RECORDED)

      expect(titles(out)).toEqual(['Rua Larga', 'Meia-Luz', 'Os Telhados'])
      const scored = film(out, 'Rua Larga')
      expect(criticsOf(scored)).toMatchObject([
        {
          person: null,
          text: '93% no Rotten Tomatoes',
          date: '2026-11-20',
          contribution: 0.0465,
        },
        { person: null, text: 'nota 81 no Metacritic', contribution: 0.0405 },
      ])
      expect(scored.onlyGuesses).toBe(true)
      expect(scored.utility.teo).toBeNull()
      // No score, never a penalty: an answer without one, and no answer.
      expect(criticsOf(film(out, 'Os Telhados'))).toEqual([])
      expect(criticsOf(film(out, 'Meia-Luz'))).toEqual([])
      expect(out.warnings).toEqual([])

      const model = await fixture.ok(
        billboardModel({ session: out.session.id }),
      )
      const cardOf = (id: string) => model.films.find((card) => card.id === id)
      expect(cardOf(scored.id)?.critics).toEqual([
        '93% no Rotten Tomatoes',
        'nota 81 no Metacritic',
      ])
      expect(cardOf(film(out, 'Meia-Luz').id)?.critics).toBeUndefined()
    })
  })

  describe('the slider Aclamado ↔ Tanto faz', () => {
    test('has 5 steps from the acclaim ×2 to nothing', async () => {
      const sliders = await useFixture().ok(panelSliders)

      expect(sliders.find((s) => s.name === 'acclaim')).toEqual({
        name: 'acclaim',
        label: 'Aclamado ↔ Tanto faz',
        defaultStep: 3,
        steps: [
          { step: 1, label: 'bem aclamado', value: 2 },
          { step: 2, label: 'mais aclamado', value: 1.5 },
          { step: 3, label: 'normal', value: 1 },
          { step: 4, label: 'menos aclamado', value: 0.5 },
          { step: 5, label: 'tanto faz', value: 0 },
        ],
      })
    })
  })

  // Popularity mood

  // The Climas conhecido and desconhecido (#387): the pull comes from the
  // film's IMDb votes, on a log scale from 1,000 to 1,000,000 votes centred at
  // 31,623 (#386). In the fixture, Pequenos Milagres has 80,000 votes, Maré
  // Baixa 32,000, Dia de Feira 13,000 and Mar Aberto 1,000.

  const popularityMoodAsk = (
    fixture: Fixture,
    moods: string[],
  ): Promise<Recommendation> =>
    engineRecommendation(fixture, { attendees: ['dono'], count: 100, moods })

  const moodLines = (out: Recommendation, title: string) =>
    film(out, title).filmLines.filter((l) => l.text.startsWith('Clima'))

  describe('the Clima conhecido', () => {
    test('a film below 31,623 votes gets no line, one just above a small one', async () => {
      const out = await popularityMoodAsk(useFixture(), ['conhecido'])

      expect(moodLines(out, 'Dia de Feira')).toEqual([])
      // (log10(32,000) − 3) / 3 = 0.5017; 2 × 0.5017 − 1 = 0.0034; × 0.1.
      expect(moodLines(out, 'Maré Baixa')[0]?.contribution).toBe(0.0003)
    })
  })

  describe('the Clima desconhecido', () => {
    test('a film with few votes gets the line, one with many none', async () => {
      const out = await popularityMoodAsk(useFixture(), ['desconhecido'])

      expect(moodLines(out, 'Mar Aberto')).toMatchObject([
        {
          text: 'Clima desconhecido: 1.000 votos no IMDb',
          strength: 'strong',
          kind: 'metadata',
          contribution: 0.1,
        },
      ])
      // (log10(13,000) − 3) / 3 = 0.371; 1 − 2 × 0.371 = 0.257; × 0.1.
      expect(moodLines(out, 'Dia de Feira')[0]?.contribution).toBeCloseTo(
        0.0257,
        4,
      )
      expect(moodLines(out, 'Pequenos Milagres')).toEqual([])
    })
  })

  describe('a Clima of popularity', () => {
    test('pulls the order, removes no film and is no Fact', async () => {
      const fixture = useFixture()
      const without = await popularityMoodAsk(fixture, [])
      const unknown = await popularityMoodAsk(fixture, ['desconhecido'])

      expect(titles(unknown).sort()).toEqual(titles(without).sort())
      expect(titles(unknown).indexOf('Mar Aberto')).toBeLessThan(
        titles(without).indexOf('Mar Aberto'),
      )
      // Dono has no Fact about Mar Aberto: it stays "só palpites".
      expect(film(unknown, 'Mar Aberto').onlyGuesses).toBe(true)
    })
  })
})

describe('discovery', () => {
  const top = async (
    fixture: Fixture,
    request: Parameters<typeof recommend>[0],
  ) => (await fixture.ok(recommend(request))).films.map((f) => f.id)

  // Shelves

  // The Prateleiras [shelves] (#653): what one Pessoa can browse outside a
  // Session, each a Recomendação with her alone as Presente and `unseen` on.
  // Bruno has Notas (the fixture's LEIAME), so each of them is a Já visto of
  // his; Teo's watchlist comes from a Letterboxd or an IMDb import, as in
  // watchlist.test.ts.

  const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

  const shelvesOf = async (fixture: Fixture, person: string) =>
    JSON.parse(JSON.stringify(await fixture.ok(shelves({ person })))) as Shelves

  const shelf = (out: Shelves, key: string, mood?: string): Shelf | undefined =>
    out.shelves.find(
      (s) => s.key === key && (mood === undefined || s.mood === mood),
    )

  const ids = (s: Shelf | undefined) => s?.films.map((film) => film.id) ?? []

  /** Teo's IMDb watchlist with these films, as the export writes it. */
  const imdbWatchlist = (films: ReadonlyArray<string>) =>
    new TextEncoder().encode(
      [
        'Position,Const,Created,Title Type',
        ...films.map((id, i) => `${i + 1},${id},2025-04-12,Movie`),
      ].join('\n') + '\n',
    )

  /** The first films of the fixture's Catálogo with more than 1,000 votes. */
  const WATCHLISTED = [
    'tt9000101',
    'tt9000102',
    'tt9000103',
    'tt9000104',
    'tt9000105',
    'tt9000201',
    'tt9000202',
    'tt9000203',
    'tt9000301',
    'tt9000302',
    'tt9000303',
    'tt9000401',
    'tt9000402',
    'tt9000403',
    'tt9000501',
    'tt9000502',
    'tt9000503',
    'tt9000601',
    'tt9000602',
    'tt9000701',
  ]

  const forBruno = suiteFixture((fixture) => shelvesOf(fixture, 'bruno'))

  describe('the shelves', () => {
    test('Para você is the plain Regra order with her alone and unseen', async () => {
      const fixture = useFixture()
      const out = forBruno()
      const plain = await fixture.ok(
        recommend({ attendees: ['bruno'], count: 12, unseen: true }),
      )

      expect(ids(shelf(out, 'for_you'))).toEqual(plain.films.map((f) => f.id))
    })

    test('with no Session, the Clima shelves are leve, tenso and pra pensar', async () => {
      const out = forBruno()

      expect(
        out.shelves.filter((s) => s.key === 'mood').map((s) => s.mood),
      ).toEqual(expect.arrayContaining(['leve']))
      for (const s of out.shelves.filter((s) => s.key === 'mood'))
        expect(['leve', 'tenso', 'pra pensar']).toContain(s.mood)
    })

    test('Da sua lista only has her watchlist, without what Para você shows', async () => {
      const fixture = useFixture()
      await fixture.ok(
        importImdb({
          person: 'teo',
          original: 'WATCHLIST.csv',
          content: imdbWatchlist(WATCHLISTED),
          author: AUTHOR,
        }),
      )

      const out = await shelvesOf(fixture, 'teo')
      const listed = ids(shelf(out, 'watchlist'))

      expect(shelf(out, 'watchlist')?.title).toBe('Da sua lista')
      expect(listed.length).toBeGreaterThan(0)
      expect(listed.filter((id) => !WATCHLISTED.includes(id))).toEqual([])
      const forYou = new Set(ids(shelf(out, 'for_you')))
      expect(listed.filter((id) => forYou.has(id))).toEqual([])
    })

    test('an unknown Pessoa is an error', async () => {
      const outcome = await useFixture().run(shelves({ person: 'ninguem' }))

      expect(outcome.exitCode).not.toBe(0)
    })
  })

  describe('the shelf pages (#1479)', () => {
    test('a shelf she has none of, or a page of another size, is refused', async () => {
      const fixture = useFixture()

      const unknown = await fixture.run(
        shelfPage({ person: 'bruno', shelf: 'nenhuma' }),
      )
      const size = await fixture.run(
        shelfPage({ person: 'bruno', shelf: 'para-voce', size: 13 }),
      )

      const codeOf = (outcome: { output: unknown }) =>
        (outcome.output as { error: { code: string } }).error.code
      expect(codeOf(unknown)).toBe('not_found')
      expect(codeOf(size)).toBe('invalid_usage')
    })
  })

  // Tip

  // The Dica (#1179): one film for one Pessoa outside a Session, drawn among
  // the first positions of her Recomendação alone with `unseen`. The draw is
  // seeded by her slug, Hoje and the films already drawn, so the same
  // question gives the same film and nothing is written. The TMDB offers are
  // the recorded ones of only-ours.test.ts: As Horas Lentas is on Netflix.

  /** Draws with "Outra" until nothing is left, on one engine. */
  const drawAll = (request: TipRequest) =>
    Effect.gen(function* () {
      const draws: Tip[] = []
      for (;;) {
        const out = yield* tip({
          ...request,
          after: draws.map((d) => d.film!.id),
        })
        if (out.film === null) return draws
        draws.push(out)
      }
    })

  const brunoTips = suiteFixture((fixture) =>
    fixture.ok(drawAll({ person: 'bruno' })),
  )

  describe('the Dica', () => {
    test('"Outra" never repeats a film and ends with none', async () => {
      const fixture = useFixture()
      const first = await top(fixture, {
        attendees: ['bruno'],
        count: TIP_POOL,
        unseen: true,
      })

      const draws = brunoTips()

      const films = draws.map((d) => d.film!.id)
      expect(new Set(films).size).toBe(films.length)
      expect(films.toSorted()).toEqual(first.toSorted())
      expect(draws.map((d) => d.left)).toEqual(
        first.map((_, i) => first.length - 1 - i),
      )
    })
  })

  describe('what the Dica is asked for', () => {
    test('an anime is one of the kind asked (#3189)', async () => {
      const fixture = useFixture()
      const plain = await fixture.ok(tip({ person: 'bruno' }))
      makeAnime(fixture, 'tt9050701', plain.film!.id)
      const asked = { person: 'bruno', anime: true } as const

      const film = await fixture.ok(tip(asked))
      const show = await fixture.ok(tip({ ...asked, kind: 'show' }))

      expect([film.film?.id, film.left]).toEqual([plain.film!.id, 0])
      expect([show.film?.id, show.left]).toEqual(['tt9050701', 0])
    })

    test('an unknown Clima is refused', async () => {
      const out = await useFixture().run(tip({ person: 'bruno', mood: 'azul' }))

      expect(out).toMatchObject({ exitCode: 2 })
    })
  })

  describe('the Dica, its Motivo’s title (#1348)', () => {
    test('says "gosta de" only through a link that lets it, else the link alone', async () => {
      const draws = brunoTips()
      const titles = new Map(draws.map((d) => [d.reason?.name, d.reasonTitle]))

      // A director she loves; a writer is a link capped below strong.
      expect(titles.get('Helena Prado')).toBe(
        'Porque você gosta de Helena Prado',
      )
      expect(titles.get('Ana Ruiz')).toBe('Escrito por Ana Ruiz')
      expect(titles.get('Fronteira (2008)')).toBe(
        'Porque você gostou de Fronteira (2008)',
      )
    })
  })
})

describe('group', () => {
  // Group

  // `tests/test_grupo.py`: a recommendation for several Presentes and the
  // Regra de escolha. Besides Bruno: Iara gave 3 to O Farol de Areia (Helena
  // Prado) and 4 to Fronteira (Rui Tavares); Teo has no Nota.

  const ask = (fixture: Fixture, request: RecommendRequest) =>
    engineRecommendation(fixture, request)

  const brunoAndIara = suiteFixture((fixture) =>
    ask(fixture, { attendees: ['dono', 'iara'], count: 50 }),
  )

  const WITHOUT_FACT = {
    text: 'sem fato',
    source: null,
    date: null,
    strength: 'weak',
    kind: 'guess',
    factId: null,
    contribution: 0,
  }

  describe('several Presentes', () => {
    test('a Presente with no Fact on the film has an unknown utility and the "sem fato" line', async () => {
      const f = film(brunoAndIara(), 'Noite de Estreia')

      expect(f.utility['iara']).toBeNull()
      expect(f.evidence['iara']).toEqual([{ person: 'iara', ...WITHOUT_FACT }])
    })
  })

  describe('the Regra de escolha', () => {
    test.each([
      {
        name: 'the rule of someone not among the Presentes',
        request: { attendees: ['dono'], rule: 'by', by: 'iara' },
        message: '--de iara: iara não está entre os Presentes',
      },
      {
        name: 'the "by" rule without saying whose',
        request: { attendees: ['dono', 'iara'], rule: 'by' },
        message: '--regra de precisa de --de com a Pessoa cujo gosto ordena',
      },
      {
        name: 'a Pessoa with another rule',
        request: { attendees: ['dono', 'iara'], rule: 'average', by: 'iara' },
        message: '--de só vale com --regra de, não com --regra average',
      },
    ] as const)('$name is invalid usage', async ({ request, message }) => {
      const outcome = await useFixture().run(recommend(request))

      expect(outcome).toEqual({
        exitCode: 2,
        output: { error: { code: 'invalid_usage', message } },
      })
    })
  })

  // Lia Moura, Tomás Reis, Beatriz Sá and Jorge Amaral link to no Nota of the
  // fixture: their films are Candidates with guesses only. Mar Aberto too.
  const ONLY_GUESSES = new Set([
    'Pequenos Milagres',
    'Casa Cheia',
    'Deserto Branco',
    'A Última Estação',
    'Café Amargo',
    'Linha Cruzada',
    'Os Inquilinos',
    'Fim de Tarde',
    'Porão Escuro',
    'A Casa do Fim',
    'Risos de Domingo',
    'Carta de Amor',
    'Amor em Paris',
    'Casar de Novo',
    'Baile de Formatura',
    'Mar Aberto',
    'Turma do Recreio',
    'Piada Pronta',
    'Riso Contido',
    'Drama Juvenil',
    'Obra-Prima',
    'Ensaio Geral',
    'Bastidores',
    'Ato Final',
    'Coxia',
    'Casa Vazia',
    'Último Verão',
    'Aliança Partida',
    'Escrever Cartas',
    'Estrada Afora',
    'Mesa de Domingo',
    'Rascunho',
    'Pé na Estrada',
    'Tinta e Papel',
    'Ponto de Partida',
    'Mesmo Elenco',
    'Mesma Diretora',
    'Reprise',
    'Bis',
    // #165's films, but Cais 2 and Cais 3, which neither has seen the film
    // before (the Série na ordem).
    'Cais',
    'Cais: Origens',
    'Estelar',
    'Estelar: Retorno',
    'Lado A',
    'Lado B',
  ])

  describe('films with guesses only', () => {
    test('stay out while there are Candidates with Facts', async () => {
      const out = await ask(useFixture(), { attendees: ['dono', 'iara'] })

      expect(titles(out).filter((t) => ONLY_GUESSES.has(t))).toEqual([])
      expect(out.films.some((f) => f.onlyGuesses)).toBe(false)
    })
  })

  // Group era

  // Época do grupo (#536): a film older than what the Presentes usually see
  // loses `[era] weight` from the Regra's score, with a film line. The floor
  // is the 10th percentile of the years of the films they have a Nota or a
  // Já visto for, or 1970 with fewer than `min_films` of them. A year
  // Restrição replaces it. See the fixture's LEIAME: the `tt90536NN` films
  // have 900 votes, Candidatos only with `min_votes` lowered.

  const CLASSIC = 'Sinfonia de Outrora'
  // 1950
  const RECENT = 'Estação Central'
  // 2005
  const LINE = 'mais antigo do que o grupo costuma ver'

  const ranked = (
    fixture: Fixture,
    request: Partial<RecommendRequest> = {},
    more: ReadonlyArray<readonly [string, string]> = [],
  ) =>
    engineRecommendation(
      fixture,
      { attendees: ['bruno'], count: 200, ...request },
      weightsWith(fixture, 'min_votes = 1000', 'min_votes = 900', more),
    )

  const linesOf = (out: Recommendation, title: string) =>
    out.films.find((f) => f.title === title)?.filmLines.map((l) => l.text) ?? []

  const before = (out: Recommendation, a: string, b: string) =>
    titles(out).indexOf(a) < titles(out).indexOf(b)

  test('with few films seen, a film before 1970 sinks below a recent one of equal utility', async () => {
    const fixture = useFixture()

    const out = await ranked(fixture)

    // Bruno's Notas are all from 2008 on, fewer than 20: the floor is 1970.
    expect(before(out, RECENT, CLASSIC)).toBe(true)
    expect(linesOf(out, CLASSIC)).toContain(LINE)
    expect(linesOf(out, RECENT)).not.toContain(LINE)
  })

  test('a year Restrição replaces it: no penalty', async () => {
    const fixture = useFixture()

    const out = await ranked(fixture, { since: 1900 })

    expect(before(out, CLASSIC, RECENT)).toBe(true)
    expect(linesOf(out, CLASSIC)).not.toContain(LINE)
  })

  // Fairness

  // The Painel's Justo com o grupo ↔ Maioria slider (#1007, map #985): a
  // multiplier on `[satisfaction] factor`. After a Session that Bruno (the
  // Dono) disliked and Quim liked, Bruno is behind; step 1 weighs that as a
  // factor twice as big, step 5 not at all, as if the factor were 0.

  const fairnessAsk = (
    fixture: Fixture,
    request: Partial<RecommendRequest>,
    vars = {},
  ) =>
    engineRecommendation(
      fixture,
      { attendees: ['dono', 'quim'], count: 50, ...request },
      vars,
    )

  /** A fixture where Bruno is behind Quim in the Satisfação. */
  const behind = async (fixture: Fixture): Promise<Fixture> => {
    const opened = await fixture.ok(
      recommendSession({ attendees: ['dono', 'quim'], count: 5 }),
    )
    await fixture.ok(
      recordFeedback({
        session: opened.session.id,
        film: 'Pequenos Milagres',
        ratings: ['dono=1', 'quim=5'],
      }),
    )
    return fixture
  }

  describe('Justo com o grupo ↔ Maioria steps', () => {
    test('has 5 steps from the Satisfação ×2 to nothing', async () => {
      const sliders = await useFixture().ok(panelSliders)

      expect(sliders.find((s) => s.name === 'fairness')).toEqual({
        name: 'fairness',
        label: 'Justo com o grupo ↔ Maioria',
        defaultStep: 3,
        steps: [
          { step: 1, label: 'bem justo', value: 2 },
          { step: 2, label: 'mais justo', value: 1.5 },
          { step: 3, label: 'equilibrado', value: 1 },
          { step: 4, label: 'mais a maioria', value: 0.5 },
          { step: 5, label: 'a maioria', value: 0 },
        ],
      })
    })
  })

  describe('Satisfação outside the default order', () => {
    test('outside the default Regra the slider changes nothing', async () => {
      const fixture = await behind(useFixture())

      expect(
        titles(
          await fairnessAsk(fixture, {
            rule: 'average',
            panel: { fairness: 1 },
          }),
        ),
      ).toEqual(titles(await fairnessAsk(fixture, { rule: 'average' })))
    })
  })

  // Recent swaps

  // Trocado recente (#522): a film the Dono swapped in another recent Session
  // with one of today's Presentes sinks in the Regra's order, with a film
  // line, and is never the Aposta. It is never removed.

  const COUNT = 30

  const recentSwapsRanked = (
    fixture: Fixture,
    request: Partial<RecommendRequest>,
  ) =>
    engineRecommendation(fixture, {
      attendees: ['iara'],
      count: COUNT,
      ...request,
    })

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
    test('a Session with no Presente in common is unaffected', async () => {
      const fixture = useFixture()
      const before = await recentSwapsRanked(fixture, { attendees: ['bruno'] })
      await swapInSession(fixture, ['iara'], 'trocar')
      const after = await recentSwapsRanked(fixture, { attendees: ['bruno'] })

      expect(after.films).toEqual(before.films)
    })
  })
})

describe('model tags', () => {
  // Model tags

  // The Tags do modelo (#390): the tone of a film without a genome, read by
  // Claude Code subagents. They pull the Clima and count in the Parecido like
  // the genome from `[model_tags] min_confidence` (0.5, as a genome 0.6), and
  // remove a film (Veto by group, `no_mood`) only from `min_removal` (0.7).
  // Never a Fato nor a line.
  //
  // The six films of `tests/fixture/model_tags` are the only ones from 2026:
  // Riso Solto (Comedy; funny 0.8, comedy 0.7, silly 0.75, goofy 0.65), Meio
  // Riso (Comedy; funny 0.45, silly 0.6, suspense 0.45), Noite Escura
  // (Thriller; dark 0.75, grim 0.6, tense 0.55, suspense 0.7), Sem Tags
  // (Drama; none), Riso Frouxo (Comedy; funny 0.7, comedy 0.6) and Noite Fria
  // (Thriller; suspense 0.65, funny 0.45). More votes from the first to the
  // last.

  const ask = (
    fixture: Fixture,
    request: Partial<RecommendRequest> = {},
  ): Promise<Recommendation> =>
    engineRecommendation(fixture, {
      attendees: ['teo'],
      since: 2026,
      count: 10,
      ...request,
    })

  test('a Veto to a tag group removes by a model tag only from 0.7', async () => {
    const fixture = useFixture()
    await addModelTags(fixture)
    await fixture.ok(
      personVeto({
        person: 'teo',
        text: 'não quer comédia boba',
        target: 'silly_comedy',
        group: true,
      }),
    )

    const out = await ask(fixture)

    // silly 0.75 removes Riso Solto; Meio Riso's silly 0.6 does not.
    expect(titles(out)).toEqual([
      'Noite Fria',
      'Riso Frouxo',
      'Sem Tags',
      'Noite Escura',
      'Meio Riso',
    ])
    // Before the year: Turma do Recreio and Piada Pronta too (vetoes.test.ts).
    expect(out.vetoes).toMatchObject([
      { person: 'teo', target: 'silly_comedy', filmsRemoved: 3 },
    ])
  })

  describe('the tag search', () => {
    test('finds a tag by letters in the middle of a word, after the starts', async () => {
      const { tags } = await useFixture().ok(searchTags({ query: 'omanc' }))

      expect(tags.map((t) => t.name)).toEqual(['Romance'])
    })
  })

  describe('a tag in the Session', () => {
    test('the Falta says which tag ran out, and a redo asks for it again', async () => {
      const fixture = useFixture()
      const opened = await fixture.ok(
        recommendSession({
          attendees: ['dono'],
          count: 3,
          onlyTags: ['enemies to lovers'],
        }),
      )

      expect(opened.films.map((f) => f.title)).toEqual(['Dia de Feira'])
      expect(opened.shortfall).toEqual({
        asked: 3,
        found: 1,
        similar: [],
        relaxed: [],
        tags: ['enemies to lovers'],
      })
      const request = await fixture.ok(sessionRedoRequest(opened.session.id))
      expect(request.onlyTags).toEqual(['enemies to lovers'])
      const board = await fixture.ok(
        billboardModel({ session: opened.session.id }),
      )
      expect(board.shortfall).toBe(
        'Acabaram os filmes com a tag enemies to lovers: veio 1 dos 3 filmes pedidos.',
      )
    })
  })

  describe('the popular tags', () => {
    test('refuse a limit out of range', async () => {
      const out = await useFixture().run(popularTags({ limit: 0 }))
      expect(out.exitCode).toBe(2)
    })
  })

  // Moods

  // `tests/test_clima.py`: the Clima of the request and the group-or-alone
  // signal, film lines with no Pessoa. In the fixture, films 1101 to 1110
  // have MovieLens tags, Tag Genome scores and genres; all have the same weak
  // Evidence for Bruno and Iara (neighbours of O Farol de Areia), so they tie
  // on taste. See the fixture's LEIAME.

  const moodsAsk = (
    fixture: Fixture,
    moods: string[] = [],
    attendees: string[] = ['dono'],
  ): Promise<Recommendation> =>
    engineRecommendation(fixture, {
      attendees,
      count: 50,
      moods,
    } satisfies RecommendRequest)

  describe('the Clima', () => {
    test('a Clima holds without accent or capitals', async () => {
      const out = await moodsAsk(useFixture(), ['ACAO', 'Pra-Rir'])

      expect(out.moods).toEqual(['ação', 'pra rir'])
      expect(withoutPosterWarning(out.warnings)).toEqual([])
    })
  })

  // Tmdb keywords

  // TMDB keywords as tags (#1404, map #1401). The fixture's
  // `tests/fixture/tmdb_keywords` adds four recent Candidatos with keywords
  // to a copy of the catalog: Volta ao Começo, Mesmo Dia de Novo and Outro
  // Loop have no genome; Loop com Genoma has one. See the fixture's LEIAME.

  /** The fixture rebuilt over a catalog copy with the films of
   * `tests/fixture/tmdb_keywords`. */
  const withKeywords = async (fixture: Fixture): Promise<Fixture> => {
    const catalog = join(fixture.root, 'catalog')
    cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
    for (const file of [
      'filmes.csv',
      'genoma.csv',
      'palavras_chave_tmdb.csv',
    ]) {
      const csv = readFileSync(
        join(ROOT, 'tests/fixture/tmdb_keywords', file),
        'utf8',
      )
      const target = join(catalog, file)
      appendFileSync(
        target,
        existsSync(target) ? csv.slice(csv.indexOf('\n') + 1) : csv,
      )
    }
    await fixture.ok(rebuild, { FILMES_CATALOGO: catalog })
    return fixture
  }

  const keywords = suiteFixture(withKeywords)

  describe('the tag vocabulary', () => {
    test('a hidden keyword is not a tag', async () => {
      const fixture = keywords()

      const { tags } = await fixture.ok(searchTags({ query: 'stinger' }))

      expect(tags).toEqual([])
    })
  })

  describe('the keywords in the Parecença', () => {
    test('films with no genome are similar by their keywords, the rarer in common first', async () => {
      const fixture = keywords()

      const tiles = await fixture.ok(
        expandSeed({ attendees: ['dono'], filmId: 'tt9140401', shown: [] }),
      )

      // Mesmo Dia de Novo shares "time loop" and "heist", Outro Loop only
      // "time loop"; "aftercreditsstinger" is on all four and weighs 0. Loop
      // com Genoma keeps the genome, with which it has nothing in common.
      expect(tiles.map((t) => t.id)).toEqual(['tt9140402', 'tt9140403'])
    })
  })
})

describe('neighbors', () => {
  // Neighbors

  // `tests/test_vizinhanca.py`: MovieLens item-item neighbourhood, "das N
  // pessoas que deram 4 ou mais a X, P% fizeram o mesmo com Y". In the fixture (`vizinhos`),
  // films 1001 to 1005 link to Bruno's and Iara's Notas only through it.

  const all = (fixture: Fixture, ...attendees: string[]) =>
    engineRecommendation(fixture, {
      attendees: attendees.length > 0 ? attendees : ['dono'],
      count: 50,
    })

  const reviews = (out: Recommendation, title: string, person = 'bruno') =>
    (film(out, title).evidence[person] ?? []).filter((e) => e.kind === 'review')

  const one = (out: Recommendation, title: string, person = 'bruno') => {
    const found = reviews(out, title, person)
    expect(found).toHaveLength(1)
    return found[0]
  }

  describe('the neighbourhood path', () => {
    test('a large base and a high share give strong Evidence', async () => {
      const fixture = useFixture()
      const e = one(await all(fixture), 'A Casa das Marés')

      expect(e?.text).toBe(
        'deu 10 de 10 a O Farol de Areia (2012); das 3.104 pessoas que deram 8 ou mais a ele, 64% fizeram o mesmo com este',
      )
      expect([e?.strength, e?.source, e?.date]).toEqual([
        'strong',
        'MovieLens ml-32m',
        '2023-10-13',
      ])
      // Strong, ×0.8156 for the 5 of 2025-06-01 (a half-life of 5 years).
      expect(e?.contribution).toBe(0.8156)
      const ids = await fixture.ok(
        consult("SELECT fato_id FROM vizinhos WHERE vizinho_id = 'tt9001001'"),
      )
      expect(ids.rows.map(([id]) => id)).toContain(e?.factId)
    })
  })

  describe('the neighbourhood path reads the lift (#519)', () => {
    // Of 600 who gave 4+ to Sala de Espera, 240 (40%) also gave it to
    // Arrasa-Quarteirão and to Sessão da Meia-Noite. 40% of everyone who
    // rated Arrasa-Quarteirão gave it 4+ (lift 1.0); 16% of those who rated
    // Sessão da Meia-Noite did (lift 2.5).
    const anaLoves = async (fixture: Fixture) => {
      await fixture.ok(personCreate({ name: 'Ana', slug: 'ana' }))
      await fixture.ok(
        personState({
          person: 'ana',
          text: 'ama Sala de Espera',
          target: 'tt9051901',
          reaction: 'love',
        }),
      )
      // The three have 900 votes: Candidates only here, so the recorded
      // outputs stay; every Candidate, so the blockbuster cannot fall off.
      return engineRecommendation(
        fixture,
        { attendees: ['ana'], count: 200 },
        weightsWith(fixture, 'min_votes = 1000', 'min_votes = 900'),
      )
    }

    test('the niche film gets strong Evidence and the blockbuster with the same share none', async () => {
      const out = await anaLoves(useFixture())

      const niche = one(out, 'Sessão da Meia-Noite', 'ana')
      expect(niche?.strength).toBe('strong')
      // The line keeps the share; only the Força reads the lift.
      expect(niche?.text).toBe(
        'disse que ama Sala de Espera (2016); das 600 pessoas que deram 8 ou mais a ele, 40% fizeram o mesmo com este',
      )
      expect(reviews(out, 'Arrasa-Quarteirão', 'ana')).toEqual([])
    })
  })

  // Taste neighbors

  // The taste neighbours (#174): the MovieLens users of the fixture's sample
  // (`notas_gosto_movielens.csv`) closest to a Pessoa by the percentiles of
  // the films they share, and what they gave a Candidate. Users 10, 20 and 30
  // rate Bruno's films as he does, user 40 the other way round, user 50
  // shares only 2 of his films, and user 60 shares 4, against him only on his
  // oldest Nota. All of them rated Pequenos Milagres (601)
  // and Deserto Branco (701), where Bruno has no Fact. Nobody shares the
  // default minimum of 10 films with him, so the other tests do not see them.

  const bruno = (fixture: Fixture, vars: Vars) =>
    engineRecommendation(fixture, { attendees: ['bruno'], count: 50 }, vars)

  const neighbours = (out: Recommendation, title: string) =>
    (film(out, title).evidence['bruno'] ?? []).filter((e) =>
      e.text.includes('gosto parecido'),
    )

  describe('the taste neighbours path', () => {
    test('a Nota from a pairwise answer does not choose the neighbours', async () => {
      const fixture = useFixture()
      // User 50 shares 2 of Bruno's films, one short of the minimum.
      const weights = tasteWeights(fixture, 5, 3)
      const before = await bruno(fixture, weights)
      expect(neighbours(before, 'Pequenos Milagres')[0]?.text).toMatch(
        /^4 pessoas/,
      )
      // Bruno prefers Pequenos Milagres, which every sample user rated, in a
      // pair; the Dono records it as a Nota of 3,5. It would be the third
      // film user 50 shares with him.
      const { session } = await fixture.ok(
        recommendSession({ attendees: ['bruno'], count: 2 }),
        {},
        { owner: 'bruno' },
      )
      const { pairs } = await fixture.ok(
        pairwiseQuestions({ session: session.id, person: 'bruno' }),
      )
      const pair = pairs.find((p) => p.some((f) => f.id === 'tt9000601'))!
      await fixture.ok(
        answerPairwise({
          session: session.id,
          person: 'bruno',
          films: [pair[0].id, pair[1].id],
          choice: 'tt9000601',
        }),
        {},
        { owner: 'bruno' },
      )
      await fixture.ok(
        decidePairwise({ session: session.id, person: 'bruno', record: true }),
        {},
        { owner: 'bruno' },
      )

      const after = await bruno(fixture, weights)
      expect(film(after, 'Pequenos Milagres').predictedRating).toEqual(
        film(before, 'Pequenos Milagres').predictedRating,
      )
      expect(neighbours(after, 'Pequenos Milagres')[0]?.text).toMatch(
        /^4 pessoas/,
      )
    })

    test('below the minimum of films shared, there is no neighbour', async () => {
      const fixture = useFixture()
      const out = await bruno(fixture, {})

      expect(neighbours(out, 'Pequenos Milagres')).toEqual([])
      expect(film(out, 'Pequenos Milagres').predictedRating).toBeUndefined()
    })
  })

  describe('the predicted rating', () => {
    test('is read on her own Notas once she has enough of them', async () => {
      const fixture = useFixture()
      // Bruno's 11 Notas are his scale: 4,5 is his 0,73 and 5 his 0,91, so
      // the same 0,817 is a 4,75, before the calibration.
      const out = await bruno(fixture, tasteWeights(fixture, 3, 5, 10))

      expect(
        film(out, 'Pequenos Milagres').predictedRating?.['bruno']?.raw,
      ).toBeCloseTo(9.49, 2)
    })
  })
})

describe('prediction calibration', () => {
  const PEQUENOS_MILAGRES = 'tt9000601'

  // Prediction calibration

  // The Calibração da Nota prevista [prediction calibration] (#210): the
  // taste neighbours' prediction, fitted to what the Pessoa herself gave.
  // Vera rates nine films. Her neighbours have nine lower ratings too.

  /** Vera's Nota prevista of A Prova, with `pseudoCount` films toward no
   * correction. */
  const veraOnProva = async (
    fixture: Fixture,
    catalog: Vars,
    pseudoCount: string,
  ) => {
    const out = await engineRecommendation(
      fixture,
      { attendees: ['vera'], count: 50 },
      {
        ...catalog,
        ...weightsWith(
          fixture,
          'k = 50\nmin_shared = 10',
          'k = 3\nmin_shared = 5',
          [
            ['min_ratings = 20', 'min_ratings = 9'],
            ['pseudo_count = 20', `pseudo_count = ${pseudoCount}`],
          ],
        ),
      },
    )
    return film(out, 'A Prova')
  }

  describe('the Pessoa’s prediction error', () => {
    test('averages the calibrated errors on the Já vi scale, each Nota left out', async () => {
      const fixture = useFixture()
      const catalog = await withKinderNeighbours(fixture)
      const view = await fixture.ok(
        personView('vera', { predictionError: true }),
        {
          ...catalog,
          ...tasteWeights(fixture, 3, 5, 9),
        },
      )

      expect(view.predictionError?.films).toBe(9)
      // Each film is scored with the calibration fitted on the other 8, as
      // `evaluate` scores a film the calibration never saw: 1.50951 points.
      // Fitted on all 9 and scored on the same 9 (665/369 × percentile −
      // 611/738, weight 9/29), it would flatter her with 1.45536.
      expect(view.predictionError?.meanAbsoluteError).toBeCloseTo(1.50951, 5)
    })
  })

  describe('the calibrated Nota prevista', () => {
    test('with no pull toward no correction, the fit is all there is', async () => {
      const fixture = useFixture()
      const catalog = await withKinderNeighbours(fixture)

      const prova = await veraOnProva(fixture, catalog, '0')
      // Her 3,0 is where her fit puts their 0,737: a 6 of 10.
      expect(prova.predictedRating?.['vera']?.value).toBeCloseTo(6, 2)
    })
  })

  // Prediction confidence

  // The confidence of the Nota prevista and its safe score (#1702). With
  // `k = 10` and `min_shared = 1`, 5 of Iara's taste neighbours rated Maré
  // Baixa (102) and 5 rated Pequenos Milagres (601), which she has not seen:
  // they agree on Maré Baixa (deviation 0,45) and split on Pequenos Milagres
  // (1,71), which they put a little higher (6,87 against 6,8).
  //
  // The worked numbers, with `prior_raters = 1` and `prior_deviation = 2`:
  // Maré Baixa's spread is √((5 × 0,45² + 2²) / 6) = 0,914 and its standard
  // error 0,914 / √5 = 0,409. Pequenos Milagres's spread is
  // √((5 × 1,71² + 2²) / 6) = 1,762 and its standard error 0,788. Her
  // Calibração misses her own Notas by 1,61 (#1723), an error that stays
  // with any number of neighbours: Maré Baixa's error is
  // √(0,409² + 1,61²) = 1,661, its confidence erf(1 / (1,661 × √2)) = 0,45
  // and its safe score 6,8 − 1,66 = 5,14; Pequenos Milagres's is
  // √(0,788² + 1,61²) = 1,793, 0,42 and 6,87 − 1,79 = 5,08.

  const MARE_BAIXA = 'tt9000102'

  const tenNeighbours = (fixture: Fixture, z = '1.0') =>
    weightsWith(fixture, 'k = 50\nmin_shared = 10', 'k = 10\nmin_shared = 1', [
      ['z = 1.0', `z = ${z}`],
    ])

  describe('the confidence of the Nota prevista', () => {
    test('the Cartaz reads it from what the version stored', async () => {
      const fixture = useFixture()
      const vars = tenNeighbours(fixture)
      const { session } = await fixture.ok(
        recommendSession({ attendees: ['iara'], count: 50 }),
        vars,
        { owner: 'iara' },
      )

      // The neighbours gone, the version keeps its raters, deviation and
      // residual.
      const model = await fixture.ok(billboardModel({ session: session.id }))

      const card = model.films.find((f) => f.id === PEQUENOS_MILAGRES)
      expect(card?.predictedRatings).toEqual([
        {
          person: 'iara',
          value: 6.87,
          text: '6,9',
          raters: 5,
          confidence: 0.42,
        },
      ])
    })
  })

  describe('the safe score', () => {
    const predictedOrder = async (fixture: Fixture, z: string) => {
      const page = await fixture.ok(
        browseCatalog({ sort: 'predicted', person: 'iara', limit: 60 }),
        tenNeighbours(fixture, z),
      )
      return page.films
    }

    const place = (films: ReadonlyArray<BrowseFilm>, id: string) => {
      const at = films.findIndex((f) => f.id === id)
      expect(at).toBeGreaterThanOrEqual(0)
      return at
    }

    test("orders Explorar's Nota prevista, which shows the prediction and its confidence", async () => {
      const fixture = useFixture()
      const films = await predictedOrder(fixture, '1.0')

      // 5,14 against 5,08: Maré Baixa first, though its prediction is lower.
      expect(place(films, MARE_BAIXA)).toBeLessThan(
        place(films, PEQUENOS_MILAGRES),
      )
      expect(films.find((f) => f.id === MARE_BAIXA)).toMatchObject({
        predicted: 6.8,
        confidence: 0.45,
        safe: 5.14,
      })
      expect(films.find((f) => f.id === PEQUENOS_MILAGRES)).toMatchObject({
        predicted: 6.87,
        confidence: 0.42,
        safe: 5.08,
      })
      const safe = films.flatMap((f) => (f.safe == null ? [] : [f.safe]))
      expect(safe).toEqual(safe.toSorted((a, b) => b - a))
    })

    test('with z at 0, it is the prediction itself', async () => {
      const fixture = useFixture()
      const films = await predictedOrder(fixture, '0.0')

      expect(place(films, PEQUENOS_MILAGRES)).toBeLessThan(
        place(films, MARE_BAIXA),
      )
    })
  })

  describe('the breakdown of a Nota prevista', () => {
    test('a film out of the Catálogo is unknown_target', async () => {
      const fixture = useFixture()

      const outcome = await fixture.run(
        predictionBreakdown({ person: 'bruno', film: 'tt0000000' }),
      )

      expect(outcome).toMatchObject({
        exitCode: 1,
        output: { error: { code: 'unknown_target' } },
      })
    })
  })
})

describe('evidence', () => {
  const CUTS: RatingPercentile = {
    min_ratings: 10,
    strong: 0.9,
    moderate: 0.7,
    weak: 0.4,
    weak_against: 0.2,
    moderate_against: 0.1,
  }

  const counts = (ratings: readonly number[]): Map<number, number> => {
    const out = new Map<number, number>()
    for (const r of ratings) out.set(r, (out.get(r) ?? 0) + 1)
    return out
  }

  // Evidence

  // The Evidence a film line and a
  // Presente with no Fact get, the shape the result prints, and the names of
  // the closed lists, which are Python's in English.

  const weights: Pick<Weights, 'strength'> = {
    strength: {
      multiplier: { strong: 1, moderate: 0.6, weak: 0.3, guess: 0 },
    },
  }

  test('a Presente with no Fact gets a weak guess that adds nothing', () => {
    expect(evidenceToJson(withoutFact('bruno', 'tt9000101'), weights)).toEqual({
      person: 'bruno',
      text: 'sem fato',
      source: null,
      date: null,
      strength: 'weak',
      kind: 'guess',
      factId: null,
      contribution: 0,
    })
  })

  test('a request line is strong metadata about the film, adding nothing', () => {
    const line = requestLine(
      'tt9000101',
      'dura 1h44',
      'IMDb',
      '2026-11-01',
      'filmes:abc',
    )

    expect(line).toMatchObject({
      person: null,
      strength: 'strong',
      kind: 'metadata',
      base: 0,
      seen: false,
      countsAsFact: true,
    })
    expect(evidenceToJson(line, weights).contribution).toBe(0)
  })

  test('the contribution prints rounded to 4 places', () => {
    const evidence = makeEvidence({
      person: 'bruno',
      filmId: 'tt9000101',
      text: 'deu 9 de 10 a X',
      source: 'Letterboxd do Bruno',
      date: '2025-06-01',
      strength: 'moderate',
      kind: 'rating',
      factId: 'notas:abc',
      base: 1 / 3,
    })

    expect(evidenceToJson(evidence, weights).contribution).toBe(0.2)
    expect(evidence.seen).toBe(false)
  })

  test('the printed keys are the output table’s', () => {
    expect(
      evidenceToJson(withoutFact('bruno', 'tt9000101'), weights),
    ).toStrictEqual({
      person: 'bruno',
      text: 'sem fato',
      source: null,
      date: null,
      strength: 'weak',
      kind: 'guess',
      factId: null,
      contribution: 0,
    })
  })

  test('Força, Tipo and Regra names are Python’s, in English', () => {
    expect(new Set(STRENGTHS)).toEqual(
      new Set(
        Object.entries(names.STRENGTHS)
          .filter(([pt]) => pt !== 'palpite')
          .map(([, en]) => en),
      ),
    )
    expect(new Set(KINDS)).toEqual(new Set(Object.values(names.KINDS)))
    expect(new Set(RULE_NAMES)).toEqual(new Set(Object.values(names.RULES)))
  })

  // Percentile

  // The ruler reads a Nota by its percentile on the Pessoa's scale (#172):
  // her own Notas, or the MovieLens population's below a minimum.

  /** The cut points of `config/weights.toml`, with `min_ratings` lowered
   * from 20 to 10 so that a scale of ten Notas is her own. */

  /** Counts by value from a list of Notas. */

  // Ten Notas of someone who gives 4 or more to almost everything.
  const ENTHUSIAST = counts([5, 5, 5, 5, 4.5, 4.5, 4, 4, 4, 2])

  describe('the percentile of a Nota', () => {
    test('is the share of her Notas below it plus half of the equal ones', () => {
      const scale = ratingScale(ENTHUSIAST, new Map(), CUTS)
      expect(ratingPercentile(scale, 5)).toBeCloseTo(0.8)
      expect(ratingPercentile(scale, 4.5)).toBeCloseTo(0.5)
      expect(ratingPercentile(scale, 4)).toBeCloseTo(0.25)
      expect(ratingPercentile(scale, 2)).toBeCloseTo(0.05)
    })

    test('is one half on an empty scale', () => {
      expect(ratingPercentile(ratingScale(new Map(), new Map(), CUTS), 3)).toBe(
        0.5,
      )
    })
  })

  describe('the Força of a Nota by its percentile', () => {
    test('an enthusiast’s 4 speaks against the film, and her 5 is not strong', () => {
      const scale = ratingScale(ENTHUSIAST, new Map(), CUTS)
      expect(ratingStrength(scale, 5)).toEqual(['moderate', 1])
      expect(ratingStrength(scale, 4.5)).toEqual(['weak', 1])
      expect(ratingStrength(scale, 4)).toEqual(['weak', -1])
      expect(ratingStrength(scale, 2)).toEqual(['strong', -1])
    })

    test('her top 10% is strong, whatever the value', () => {
      const scale = ratingScale(
        counts([3.5, 3, 3, 3, 2.5, 2.5, 2, 2, 1.5, 1]),
        new Map(),
        CUTS,
      )
      expect(ratingStrength(scale, 3.5)).toEqual(['strong', 1])
      // 1 is the bottom 5%: strong against; 2 sits at 30%: weak against.
      expect(ratingStrength(scale, 1)).toEqual(['strong', -1])
      expect(ratingStrength(scale, 2)).toEqual(['weak', -1])
    })

    test('Feedback still moves the level read from the percentile', () => {
      // Age no longer does: the Decaimento weighs an old Nota instead (#173).
      const scale = ratingScale(ENTHUSIAST, new Map(), CUTS)
      expect(ratingStrength(scale, 5)).toEqual(['moderate', 1])
      expect(ratingStrength(scale, 5, true)).toEqual(['strong', 1])
    })
  })

  describe('the scale of a Pessoa with few Notas', () => {
    // A population where 4 sits at the 75th percentile and 5 at the 95th.
    const POPULATION = counts([5, 4, 4, 4, 3, 3, 3, 3, 3, 3])

    test('below the minimum, her Nota is read on the MovieLens population', () => {
      const guest = ratingScale(counts([4, 5, 5]), POPULATION, CUTS)
      expect(guest.source).toBe('population')
      // On her own three Notas, 4 would sit at 1/6: against.
      expect(ratingStrength(guest, 4)).toEqual(['moderate', 1])
      expect(ratingStrength(guest, 5)).toEqual(['strong', 1])
    })

    test('from the minimum on, her own Notas', () => {
      expect(ratingScale(ENTHUSIAST, POPULATION, CUTS).source).toBe('own')
    })

    test('with no population in the Catálogo, her own Notas, however few', () => {
      const guest = ratingScale(counts([4, 5, 5]), new Map(), CUTS)
      expect(guest.source).toBe('own')
      expect(ratingStrength(guest, 4)).toEqual(['moderate', -1])
    })
  })

  // Taste neighbors

  // The ruler's part of the taste neighbours (#174): a percentile read back
  // as a Nota on the Pessoa's scale, and the Força of what the neighbours
  // say, by a fixed rule on how many, how much they agree and how much they
  // share with her.

  // Someone who gives 4 or more to almost everything: 2 is 0.05, 4 is 0.25,
  // 4.5 is 0.5, 5 is 0.8.
  const TASTE_NEIGHBORS_ENTHUSIAST = ratingScale(
    counts([5, 5, 5, 5, 4.5, 4.5, 4, 4, 4, 2]),
    new Map(),
    CUTS,
  )

  describe('the Nota at a percentile', () => {
    test('is the Nota of her scale with that percentile', () => {
      for (const rating of [2, 4, 4.5, 5])
        expect(
          ratingAtPercentile(
            TASTE_NEIGHBORS_ENTHUSIAST,
            ratingPercentile(TASTE_NEIGHBORS_ENTHUSIAST, rating),
          ),
        ).toBeCloseTo(rating)
    })

    test('between two Notas of her scale, lies on the line between them', () => {
      // Halfway from 4 (0.25) to 4.5 (0.5).
      expect(ratingAtPercentile(TASTE_NEIGHBORS_ENTHUSIAST, 0.375)).toBeCloseTo(
        4.25,
      )
    })

    test('beyond her lowest or highest Nota, is that Nota', () => {
      expect(ratingAtPercentile(TASTE_NEIGHBORS_ENTHUSIAST, 0)).toBe(2)
      expect(ratingAtPercentile(TASTE_NEIGHBORS_ENTHUSIAST, 0.99)).toBe(5)
    })

    test('the same percentile is a lower Nota for whoever rates lower', () => {
      const harsh = ratingScale(
        counts([1, 2, 2, 3, 3, 3, 3.5, 3.5, 4, 5]),
        new Map(),
        CUTS,
      )
      expect(ratingAtPercentile(harsh, 0.5)).toBeLessThan(
        ratingAtPercentile(TASTE_NEIGHBORS_ENTHUSIAST, 0.5)!,
      )
    })

    test('on an empty scale, there is none', () => {
      expect(
        ratingAtPercentile(ratingScale(new Map(), new Map(), CUTS), 0.5),
      ).toBeNull()
    })
  })

  describe('the Força of the taste neighbours', () => {
    test('is strong with many neighbours who agree and share much with her', () => {
      expect(tasteNeighborsStrength(10, 0.15, 30)).toBe('strong')
    })

    test('is moderate with fewer, or with less agreement or overlap', () => {
      expect(tasteNeighborsStrength(9, 0.1, 100)).toBe('moderate')
      expect(tasteNeighborsStrength(20, 0.2, 100)).toBe('moderate')
      expect(tasteNeighborsStrength(20, 0.1, 29)).toBe('moderate')
      expect(tasteNeighborsStrength(5, 0.25, 15)).toBe('moderate')
    })

    test('is weak from 3 neighbours on, whatever they agree or share', () => {
      expect(tasteNeighborsStrength(4, 0.05, 100)).toBe('weak')
      expect(tasteNeighborsStrength(20, 0.3, 100)).toBe('weak')
      expect(tasteNeighborsStrength(20, 0.1, 14)).toBe('weak')
      expect(tasteNeighborsStrength(3, 0.5, 1)).toBe('weak')
    })

    test('gives no Evidence below 3 neighbours', () => {
      expect(tasteNeighborsStrength(2, 0, 100)).toBeNull()
    })
  })
})

const herFilms = Array.from(
  { length: 9 },
  (_, i) => `tt90210${String(i + 1).padStart(2, '0')}`,
)

const theirLowFilms = Array.from(
  { length: 9 },
  (_, i) => `tt90210${String(i + 11).padStart(2, '0')}`,
)

const PROVA = 'tt9021020'

const herRating = (i: number) => (1 + 0.5 * i).toFixed(1)

/** The fixture's Catálogo with Vera and her kinder neighbours, rebuilt. */
const withKinderNeighbours = async (fixture: Fixture): Promise<Vars> => {
  const catalog = join(fixture.root, 'catalogo')
  cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
  const add = (table: string, lines: ReadonlyArray<string>) =>
    appendFileSync(join(catalog, `${table}.csv`), lines.join('\n') + '\n')
  add('filmes', [
    ...[...herFilms, ...theirLowFilms].map(
      (id, i) => `${id},Filme da Vera ${i + 1},2010,100,500,,film,`,
    ),
    `${PROVA},A Prova,2018,105,60000,,film,`,
  ])
  add(
    'notas',
    herFilms.map(
      (id, i) =>
        `vera,${id},${herRating(i)},2025-0${i + 1}-01,Letterboxd da Vera`,
    ),
  )
  add(
    'notas_gosto_movielens',
    [70, 80, 90].flatMap((user) => [
      ...theirLowFilms.map((id) => `${user},${id},0.5`),
      ...herFilms.map((id, i) => `${user},${id},${herRating(i)}`),
      `${user},${PROVA},3.0`,
    ]),
  )
  await fixture.ok(rebuild, { FILMES_CATALOGO: catalog })
  return { FILMES_CATALOGO: catalog }
}
