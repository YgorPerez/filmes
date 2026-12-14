import { describe, expect, test } from 'vite-plus/test'
import {
  rebuild,
  type ConstraintRequest,
  type Recommendation,
  consult,
  recommend,
  type RecommendedFilm,
  type Vars,
  chooseCandidates,
  compareTuple,
  Environment,
  prepareSelection,
  resolveAttendees,
  Sqlite,
  choiceSettingsSet,
  personCreate,
  personReport,
  personState,
  personVeto,
  recommendSession,
  recordFeedback,
  rank,
  type RankOptions,
  panelSliders,
  type RecommendRequest,
} from '../../src/index.ts'
import { useFixture, type Fixture, suiteFixture } from '../fixture.ts'
import { RECORDINGS } from '../sources/support.ts'
import {
  engineRecommendation,
  film,
  titles,
  weightsWith,
  expectRanking,
} from './support.ts'
import { Effect } from 'effect'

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
const allHeaders = suiteFixture((fixture) => askAll(fixture))
const recordedHeaders = suiteFixture((fixture) => askAll(fixture, TMDB))

describe('IMDb links and genres', () => {
  test('each film has its IMDb link', async () => {
    expect(film(defaultHeader(), 'As Horas Lentas').imdbUrl).toBe(
      'https://www.imdb.com/title/tt9000104/',
    )
  })

  test("the IMDb genres come in Portuguese, in the IMDb's order", async () => {
    const out = allHeaders()

    expect(film(out, 'As Horas Lentas').genres).toEqual(['Drama', 'Mistério'])
    expect(film(out, 'Sal e Ferrugem').genres).toEqual([
      'Aventura',
      'Ficção científica',
      'Suspense',
    ])
  })

  test('a film with no IMDb genre has an empty list', async () => {
    expect(film(defaultHeader(), 'Noite de Estreia').genres).toEqual([])
  })
})

describe('TMDB posters', () => {
  test("the poster is the TMDB's, at w185", async () => {
    expect(film(await ask(useFixture(), TMDB), 'As Horas Lentas').poster).toBe(
      'https://image.tmdb.org/t/p/w185/hOrAsLeNtAs9104.jpg',
    )
  })

  test('a film with no poster, or one the TMDB does not find, has none and no warning', async () => {
    const out = recordedHeaders()

    expect(film(out, 'Sal & Ferrugem').poster).toBeNull() // found, no poster
    expect(film(out, 'Cidade de Vidro').poster).toBeNull() // not found
    expect(out.warnings).toEqual([])
  })

  test('without the TMDB key the poster is null with one warning, and the rest is the same', async () => {
    const fixture = useFixture()
    const withoutKey = await ask(fixture, { FILMES_GRAVACOES: RECORDINGS })
    const withKey = await ask(fixture, TMDB)

    expect(withoutKey.films.every((f) => f.poster === null)).toBe(true)
    expect(withoutKey.warnings).toHaveLength(1)
    const [warning] = withoutKey.warnings
    expect(warning).toContain('TMDB')
    expect(warning).toContain('FILMES_TMDB_CHAVE')
    expect(warning).toContain('sem capa')
    const blank = {
      poster: null,
      title: '',
      originalTitle: null,
      synopsis: null,
    }
    expect(withoutKey.films.map((f) => ({ ...f, ...blank }))).toEqual(
      withKey.films.map((f) => ({ ...f, ...blank })),
    )
    expect(withoutKey.attributions).toEqual(
      withKey.attributions.filter((a) => a.source !== 'TMDB'),
    )
  })
})

describe('the card header', () => {
  test("with a poster, the TMDB's attribution comes in", async () => {
    const fixture = useFixture()
    const withPoster = await ask(fixture, TMDB)
    // None of the films that fit has a recorded poster.
    const withoutPoster = await ask(fixture, TMDB, { maxDuration: 100 })

    expect(withoutPoster.films.every((f) => f.poster === null)).toBe(true)
    expect(withoutPoster.attributions.map((a) => a.source)).toEqual(['IMDb'])
    expect(withPoster.attributions).toContainEqual({
      source: 'TMDB',
      text: 'This product uses the TMDB API but is not endorsed or certified by TMDB.',
    })
  })

  test('the Portuguese title and a one-sentence synopsis come from the TMDB in pt-BR', async () => {
    const out = recordedHeaders()

    const hours = film(out, 'As Horas Lentas')
    expect(hours.originalTitle).toBeNull()
    expect(hours.synopsis).toBe(
      'Numa cidade do interior, uma relojoeira percebe que os relógios da casa atrasam um minuto por noite.',
    )
    // With no Brazilian title in the Catálogo, TMDB's comes first (#470).
    const salt = film(out, 'Sal & Ferrugem')
    expect(salt.originalTitle).toBe('Sal e Ferrugem')
    // "Dr." does not end the sentence.
    expect(salt.synopsis).toBe(
      'O Dr. Lemos embarca num cargueiro velho atrás de um sinal que vem do fundo do mar!',
    )
  })

  test('a film with no overview, or one the TMDB does not find, has the fields null', async () => {
    const out = recordedHeaders()

    const opening = film(out, 'Noite de Estreia') // found, empty overview
    expect([opening.originalTitle, opening.synopsis]).toEqual([null, null])
    const glass = film(out, 'Cidade de Vidro') // not found
    expect([glass.originalTitle, glass.synopsis]).toEqual([null, null])
  })

  test('without the TMDB key the title is the Catálogo’s and the synopsis null', async () => {
    const out = await ask(useFixture(), { FILMES_GRAVACOES: RECORDINGS })

    expect(
      out.films.every((f) => f.originalTitle === null && f.synopsis === null),
    ).toBe(true)
    expect(film(out, 'As Horas Lentas').title).toBe('As Horas Lentas')
  })
})

describe('the card header', () => {
  test('the poster stays six months in the cache and survives a rebuild', async () => {
    const fixture = useFixture()
    await ask(fixture, TMDB)
    // The rebuild replaces the database; the cache beside it stays.
    await fixture.ok(rebuild)
    const offline = {
      FILMES_TMDB_CHAVE: undefined,
      FILMES_GRAVACOES: `${fixture.root}/no-recordings`,
    }

    expect(
      film(
        await ask(fixture, { ...offline, FILMES_HOJE: '2027-05-20' }),
        'As Horas Lentas',
      ).poster,
    ).toBe('https://image.tmdb.org/t/p/w185/hOrAsLeNtAs9104.jpg')
    // 182 days later.
    expect(
      film(
        await ask(fixture, { ...offline, FILMES_HOJE: '2027-05-21' }),
        'As Horas Lentas',
      ).poster,
    ).toBeNull()
  })

  test('the IMDb rating and votes come from the database', async () => {
    const out = allHeaders()

    const hours = film(out, 'As Horas Lentas')
    expect([hours.imdbRating, hours.imdbVotes]).toEqual([7.4, 28000])
    const salt = film(out, 'Sal e Ferrugem') // no rating in the fixture
    expect([salt.imdbRating, salt.imdbVotes]).toEqual([null, 15000])
  })

  test('the coverage says how many Presentes have a Fact on the film, and who has none', async () => {
    // By Bruno, so the top does not depend on Teo's 0.5.
    const out = await engineRecommendation(useFixture(), {
      attendees: ['dono', 'teo'],
      by: 'dono',
      count: 1,
    })

    expect(out.films).toHaveLength(1)
    const [f] = out.films
    expect(f?.title).toBe('As Horas Lentas')
    expect(f?.coverage).toEqual({
      withFact: 1,
      attendees: 2,
      withoutFact: ['teo'],
    })
  })
})

// Recommend

// `tests/test_recomendar.py`: a recommendation for the Dono (Bruno) alone,
// through the content path "same director".
//
// In the fixture, Bruno gave high Notas to three films by Helena Prado, to
// two by Otávio Lins and by Rui Tavares (those 8 years ago), to
// one by Marta Quintal, and low Notas to two by Caio Brandão.

const EVIDENCE_FIELDS = [
  'contribution',
  'date',
  'factId',
  'kind',
  'person',
  'source',
  'strength',
  'text',
]

const all = (fixture: Fixture, vars: Vars = {}) =>
  engineRecommendation(fixture, { attendees: ['dono'], count: 50 }, vars)

const defaultEvidence = suiteFixture((fixture) => all(fixture))

const ofKind = (f: RecommendedFilm, kind: string) =>
  (f.evidence['bruno'] ?? []).filter((e) => e.kind === kind)

const metadata = (out: Recommendation, title: string) => {
  const found = ofKind(film(out, title), 'metadata')
  expect(found).toHaveLength(1)
  return found[0]
}

const factIds = async (fixture: Fixture, sql: string): Promise<string[]> =>
  (await fixture.ok(consult(sql))).rows.map(([id]) => String(id ?? ''))

describe('recommend for the Dono alone', () => {
  test('the Dono alone gets five films with Evidence', async () => {
    const out = defaultHeader()

    expect(out.attendees).toEqual(['bruno'])
    expect(out.films).toHaveLength(5)
    for (const f of out.films) {
      expect(Object.keys(f.evidence)).toEqual(['bruno'])
      expect(f.evidence['bruno']?.length).toBeGreaterThan(0)
      for (const e of f.evidence['bruno'] ?? []) {
        expect(Object.keys(e).sort()).toEqual(EVIDENCE_FIELDS)
        expect(e.person).toBe('bruno')
        expect(['strong', 'moderate', 'weak']).toContain(e.strength)
      }
    }
  })

  test('three high Notas on the same director give strong Evidence', async () => {
    const e = metadata(defaultEvidence(), 'As Horas Lentas')

    expect(e?.strength).toBe('strong')
    expect(e?.text).toContain('Helena Prado')
    expect(e?.source).toBe('Wikidata')
    expect(e?.factId).toBeTruthy()
  })

  test('two high Notas give moderate, one gives weak', async () => {
    const out = defaultEvidence()

    expect(metadata(out, 'Noite de Estreia')?.strength).toBe('moderate')
    expect(metadata(out, 'Vento Norte')?.strength).toBe('weak')
  })

  test('a recent seed Nota follows its value', async () => {
    const f = film(defaultEvidence(), 'As Horas Lentas')

    expect(
      Object.fromEntries(ofKind(f, 'rating').map((e) => [e.text, e.strength])),
    ).toEqual({
      'deu 10 de 10 a O Farol de Areia (2012), também de Helena Prado':
        'strong',
      'deu 9 de 10 a Maré Baixa (2015), também de Helena Prado': 'strong',
      'deu 8 de 10 a Cidade de Vidro (2018), também de Helena Prado':
        'moderate',
    })
  })

  test('a seed Nota keeps its Força however old it is', async () => {
    const f = film(defaultEvidence(), 'A Volta do Mar')

    expect(
      Object.fromEntries(ofKind(f, 'rating').map((e) => [e.date, e.strength])),
    ).toEqual({ '2019-01-10': 'strong', '2018-07-07': 'moderate' })
  })
})

describe('recommend for the Dono alone', () => {
  test("a seed Nota's contribution halves with every half-life of age", async () => {
    // A half-life of 5 years: the 5 of 2019 is 2,871 days old (×0.3363),
    // the 4 of 2018 is 3,058 days old (×0.3133 of the moderate 0.6).
    const f = film(defaultEvidence(), 'A Volta do Mar')

    expect(
      Object.fromEntries(
        ofKind(f, 'rating').map((e) => [e.date, e.contribution]),
      ),
    ).toEqual({ '2019-01-10': 0.3363, '2018-07-07': 0.188 })
  })

  test('an old Nota never weighs less than the floor', async () => {
    const fixture = useFixture()
    const f = film(
      await all(
        fixture,
        weightsWith(fixture, 'half_life_years = 5.0', 'half_life_years = 1.0'),
      ),
      'A Volta do Mar',
    )

    // Over 7 half-lives old, both stop at the floor of 0.25.
    expect(
      Object.fromEntries(
        ofKind(f, 'rating').map((e) => [e.date, e.contribution]),
      ),
    ).toEqual({ '2019-01-10': 0.25, '2018-07-07': 0.15 })
  })

  test('a seed Nota has its source, date and Fact', async () => {
    const fixture = useFixture()
    const f = film(await all(fixture), 'Vento Norte')

    const [seed] = ofKind(f, 'rating').filter((e) =>
      e.text.includes('Jardim Suspenso'),
    )
    expect(seed?.source).toBe('Letterboxd do Bruno')
    expect(seed?.date).toBe('2024-05-05')
    expect(
      await factIds(
        fixture,
        "SELECT fato_id FROM notas WHERE filme_id = 'tt9000301'",
      ),
    ).toContain(seed?.factId)
  })
})

describe('recommend for the Dono alone', () => {
  test('low Notas on the director weigh against', async () => {
    const out = defaultEvidence()
    const f = film(out, 'Explosão Final')

    const against = ofKind(f, 'rating')
    expect(new Set(against.map((e) => e.strength))).toEqual(
      new Set(['strong', 'moderate']),
    )
    expect(against.every((e) => e.contribution < 0)).toBe(true)
    expect(f.utility['bruno']).toBeLessThan(0.5)
  })

  test('the strength multiplies the contribution', async () => {
    // A floor of 1 leaves every Nota undecayed.
    const fixture = useFixture()
    const f = film(
      await all(fixture, weightsWith(fixture, 'floor = 0.25', 'floor = 1.0')),
      'A Volta do Mar',
    )

    expect(
      Object.fromEntries(
        ofKind(f, 'rating').map((e) => [e.strength, e.contribution]),
      ),
    ).toEqual({ strong: 1.0, moderate: 0.6 })
  })

  test('the film with stronger Evidence comes first', async () => {
    const order = titles(defaultEvidence())
    const at = (title: string) => order.indexOf(title)

    expect(at('As Horas Lentas')).toBeLessThan(at('Noite de Estreia'))
    expect(at('Noite de Estreia')).toBeLessThan(at('A Volta do Mar'))
    expect(at('A Volta do Mar')).toBeLessThan(at('Vento Norte'))
    expect(at('Vento Norte')).toBeLessThan(at('Explosão Final'))
  })

  test('a film with fewer votes than the minimum is no Candidate', async () => {
    const out = titles(defaultEvidence())

    expect(out).not.toContain('Curta da Madrugada') // 600 votes, by Helena Prado
    expect(out).toContain('As Horas Lentas')
  })
})

describe('recommend for the Dono alone', () => {
  test('an unknown Presente is an error', async () => {
    const outcome = await useFixture().run(recommend({ attendees: ['fulano'] }))

    expect(outcome.exitCode).toBe(1)
    expect(outcome.output).toEqual({
      error: {
        code: 'unknown_person',
        message: "nenhuma Pessoa se chama 'fulano'",
      },
    })
  })

  test('the Dono can be called by name or nickname', async () => {
    const fixture = useFixture()
    const byName = await engineRecommendation(fixture, {
      attendees: ['Bruno'],
    })
    const byNickname = await engineRecommendation(fixture, {
      attendees: ['eu'],
    })

    expect(byName.attendees).toEqual(['bruno'])
    expect(byNickname.attendees).toEqual(['bruno'])
  })

  test('a film the Pessoa rated is seen, weighs nothing, and is out of a Session (#996)', async () => {
    const fixture = useFixture()
    const out = await all(fixture)

    const [seen] = (
      film(out, 'O Farol de Areia').evidence['bruno'] ?? []
    ).filter((e) => e.text === 'já viu')
    expect(seen).toEqual({
      person: 'bruno',
      text: 'já viu',
      source: 'Letterboxd do Bruno',
      date: '2025-06-01',
      strength: 'strong',
      kind: 'rating',
      factId: seen?.factId,
      contribution: 0,
    })
    expect(
      await factIds(
        fixture,
        "SELECT fato_id FROM notas WHERE pessoa = 'bruno' AND filme_id = 'tt9000101'",
      ),
    ).toContain(seen?.factId)
    expect(
      titles(
        await engineRecommendation(fixture, {
          attendees: ['dono'],
          count: 50,
          unseen: true,
        }),
      ),
    ).not.toContain('O Farol de Areia')
  })
})

describe('recommend for the Dono alone', () => {
  test('a film rated below 7 on the IMDb is never a Candidate', async () => {
    // Sombra Morna is by Helena Prado, Bruno's favourite, but has 6.5.
    const out = titles(defaultEvidence())

    expect(out).not.toContain('Sombra Morna')
    expect(out).toContain('As Horas Lentas') // 7.4 passes
  })

  test('a size below 1 is invalid usage', async () => {
    const outcome = await useFixture().run(
      recommend({ attendees: ['dono'], count: 0 }),
    )

    expect(outcome).toEqual({
      exitCode: 2,
      output: {
        error: {
          code: 'invalid_usage',
          message: '--quantos precisa ser 1 ou mais',
        },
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

  test('from the minimum on, a seed Nota is read on his own Notas', async () => {
    const fixture = useFixture()
    const f = film(await all(fixture, own(fixture)), 'As Horas Lentas')

    expect(
      Object.fromEntries(ofKind(f, 'rating').map((e) => [e.text, e.strength])),
    ).toEqual({
      'deu 10 de 10 a O Farol de Areia (2012), também de Helena Prado':
        'strong',
      'deu 9 de 10 a Maré Baixa (2015), também de Helena Prado': 'moderate',
      'deu 8 de 10 a Cidade de Vidro (2018), também de Helena Prado': 'weak',
    })
  })

  test('the aggregated metadata counts only his high Notas', async () => {
    const fixture = useFixture()
    const e = metadata(await all(fixture, own(fixture)), 'As Horas Lentas')

    expect([e?.text, e?.strength]).toEqual([
      'dirigido por Helena Prado, como 2 filmes a que deu nota alta: O Farol de Areia (2012) e Maré Baixa (2015)',
      'moderate',
    ])
  })

  test('a Nota below his median speaks against the film', async () => {
    const fixture = useFixture()
    const vars = own(fixture)
    const ratings = async (extra: Vars) =>
      Object.fromEntries(
        ofKind(film(await all(fixture, extra), 'Vento Norte'), 'rating').map(
          (e) => [e.text, [e.strength, Math.sign(e.contribution)]],
        ),
      )

    // On the population, his 3,5 is a weak Nota in favour; on his own
    // Notas it sits at 23%, below his median: weak against.
    expect(await ratings({})).toEqual({
      'deu 8 de 10 a Jardim Suspenso (2017), também de Marta Quintal': [
        'moderate',
        1,
      ],
      'deu 7 de 10 a Rio Abaixo (2014), também de Marta Quintal': ['weak', 1],
    })
    expect(await ratings(vars)).toEqual({
      'deu 8 de 10 a Jardim Suspenso (2017), também de Marta Quintal': [
        'weak',
        1,
      ],
      'deu 7 de 10 a Rio Abaixo (2014), também de Marta Quintal': ['weak', -1],
    })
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
  test('only films with 1,000 votes and an IMDb rating of 7 or none', async () => {
    const fixture = useFixture()
    const { selection: chosen, all } = await fixture.ok(selection)
    const ids = [...chosen.films.keys()]

    expect(ids).not.toContain('tt9000106') // 600 votes
    expect(ids).not.toContain('tt9000903') // 999 votes
    expect(ids).not.toContain('tt9003401') // Sombra Morna, 6.5 on the IMDb
    expect(ids).toContain('tt9004901') // Mar Aberto, exactly 1,000 votes
    expect(ids).toContain('tt9000104') // As Horas Lentas, 7.4
    expect(ids).toContain('tt9000101') // no IMDb rating: not cut by it
    expect(ids).toEqual(
      all
        .filter(
          (row) =>
            Number(row['votos']) >= 1000 &&
            (row['nota_imdb'] === null || Number(row['nota_imdb']) >= 7),
        )
        .map((row) => row['id']),
    )
  })

  test('a Série de TV is never a Candidate, even over the IMDb floor (#507)', async () => {
    const fixture = useFixture()
    const { selection: chosen } = await fixture.ok(selection)

    // Vila Serena: 52,000 votes and 8.4 on the IMDb.
    expect([...chosen.films.keys()]).not.toContain('tt9050701')
    expect(chosen.popular).not.toContain('tt9050701')
  })

  test('a Candidate is the film row, in English', async () => {
    const fixture = useFixture()
    const { selection: chosen } = await fixture.ok(selection)

    expect(chosen.films.get('tt9000104')).toEqual({
      id: 'tt9000104',
      title: 'As Horas Lentas',
      brTitle: null,
      originalTitle: 'As Horas Lentas',
      year: 2021,
      runtimeMinutes: 104,
      votes: 28000,
      imdbRating: 7.4,
      imdbDate: null,
      imdbVotesDate: null,
      kind: 'film',
    })
  })

  test('the popular order is most votes first, then by id', async () => {
    const fixture = useFixture()
    const { selection: chosen } = await fixture.ok(selection)
    const votes = (id: string) => chosen.films.get(id)?.votes ?? 0

    expect([...chosen.popular].sort()).toEqual([...chosen.films.keys()].sort())
    expect(
      chosen.popular.every(
        (id, i) =>
          i === 0 ||
          compareTuple(
            [-votes(chosen.popular[i - 1] ?? ''), chosen.popular[i - 1] ?? ''],
            [-votes(id), id],
          ) < 0,
      ),
    ).toBe(true)
  })
})

describe('Candidates', () => {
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
  test('a slug, a name or a nickname, in any ASCII case', async () => {
    const fixture = useFixture()

    expect(await fixture.ok(resolve('bruno'))).toEqual(['bruno'])
    expect(await fixture.ok(resolve('Bruno'))).toEqual(['bruno'])
    expect(await fixture.ok(resolve('EU'))).toEqual(['bruno'])
    expect(await fixture.ok(resolve(' rosa\u001f'))).toEqual(['rosa'])
  })

  test('"dono" is the Pessoa with dono: true, folded as Python', async () => {
    const fixture = useFixture()

    expect(await fixture.ok(resolve('dono', 'DONO', ' Dono '))).toEqual([
      'bruno',
    ])
  })

  test('each Pessoa once, in the order named', async () => {
    const fixture = useFixture()

    expect(
      await fixture.ok(resolve('teo', 'eu', 'Teo', 'dono', 'iara')),
    ).toEqual(['teo', 'bruno', 'iara'])
  })

  test('an unknown name is unknown_person', async () => {
    const fixture = useFixture()

    expect(await fixture.run(resolve('bruno', 'fulano'))).toEqual({
      exitCode: 1,
      output: {
        error: {
          code: 'unknown_person',
          message: "nenhuma Pessoa se chama 'fulano'",
        },
      },
    })
  })

  test('a name two Pessoas answer to is ambiguous_person', async () => {
    const fixture = useFixture()
    await fixture.ok(change("INSERT INTO apelidos VALUES ('rosa', 'Teo')"))

    expect(await fixture.run(resolve('teo'))).toEqual({
      exitCode: 1,
      output: {
        error: {
          code: 'ambiguous_person',
          message: "'teo' pode ser mais de uma Pessoa: rosa, teo",
        },
      },
    })
  })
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

// Ranking

test.each([
  {
    name: 'the Dono alone, every film',
    size: 85,
    first: 'tt9000104',
    request: { attendees: ['dono'], count: 100 },
  },
  {
    name: 'the default size, in a group',
    size: 5,
    first: 'tt9000403',
    request: { attendees: ['dono', 'Iara'] },
  },
  {
    name: 'Presentes by comma, with someone with no Nota',
    size: 85,
    first: 'tt9001101',
    request: { attendees: ['eu,teo'], count: 100 },
  },
  {
    name: 'the average rule',
    size: 50,
    first: 'tt9000104',
    request: { attendees: ['dono', 'quim'], rule: 'average', count: 50 },
  },
  {
    name: "someone's rule, from --de alone",
    size: 50,
    first: 'tt9000202',
    request: { attendees: ['dono', 'quim'], by: 'quim', count: 50 },
  },
  {
    name: "someone's rule, named",
    size: 5,
    first: 'tt9000104',
    request: { attendees: ['dono', 'iara'], rule: 'by', by: 'Bruno' },
  },
  {
    name: 'Climas, one outside the vocabulary',
    size: 50,
    first: 'tt9001101',
    request: {
      attendees: ['dono'],
      count: 50,
      moods: ['Leve', 'épico', 'pra rir'],
    },
  },
  {
    name: 'Climas without accents or case, someone with no Nota',
    size: 50,
    first: 'tt9001101',
    request: {
      attendees: ['teo'],
      count: 50,
      moods: ['ACAO', 'Pra-Rir', 'tenso'],
    },
  },
  {
    name: 'the cast and director ceilings',
    size: 86,
    first: 'tt9005504',
    request: { attendees: ['rosa'], count: 100 },
  },
] as const)('$name', async ({ request, size, first }) => {
  await expectRanking(size, first, useFixture(), request)
})

test('the poster, title and synopsis from the TMDB', async () => {
  const fixture = useFixture()
  const vars = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }
  const out = await expectRanking(
    8,
    'tt9000403',
    fixture,
    { attendees: ['dono', 'iara'], count: 8 },
    vars,
  )
  expect(out.films.find((f) => f.id === 'tt9000104')).toMatchObject({
    title: 'As Horas Lentas',
    poster: 'https://image.tmdb.org/t/p/w185/hOrAsLeNtAs9104.jpg',
    synopsis:
      'Numa cidade do interior, uma relojoeira percebe que os relógios da casa atrasam um minuto por noite.',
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
  expect(out.vetoes.map((v) => v.target)).toEqual(['silly_comedy', 'Q1054574'])
})

const setUpBrunoAndAna = async (fixture: Fixture) => {
  // The old Ajustes, now Bruno's elo weights (#1300): cast at half,
  // writer at 1.5 times, director at Não conta. Half no longer lowers
  // the Força, which is what this recording changed.
  await fixture.ok(
    choiceSettingsSet({
      person: 'bruno',
      settings: { links: { cast: 0.25, writer: 1.2, director: 0 } },
    }),
  )
  await fixture.ok(
    personState({
      person: 'bruno',
      text: 'adoro o Davi Couto',
      target: 'Q9001803',
      reaction: 'like',
    }),
  )
  await fixture.ok(personCreate({ name: 'Ana', slug: 'ana' }))
  await fixture.ok(
    personReport({
      person: 'ana',
      text: 'ama O Farol',
      target: 'tt9000101',
      reaction: 'love',
    }),
  )
  await fixture.ok(
    personState({
      person: 'ana',
      text: 'odeia Barulho',
      target: 'tt9000501',
      reaction: 'hate',
    }),
  )
  await fixture.ok(rebuild)
}

test('Ajustes, a Declarado on an entity and a Relato on a film', async () => {
  const fixture = useFixture()
  await setUpBrunoAndAna(fixture)

  const out = await expectRanking(85, 'tt9001001', fixture, {
    attendees: ['dono', 'ana'],
    count: 100,
  })
  expect(out.films[0]).toMatchObject({
    utility: { ana: 0.6457, bruno: 0.6933 },
    evidence: {
      ana: [
        {
          kind: 'review',
          strength: 'moderate',
          contribution: 0.6,
          factId: 'vizinhos:31b48b8cb095',
          text: 'segundo o Dono, ama O Farol de Areia (2012); das 3.104 pessoas que deram 8 ou mais a ele, 64% fizeram o mesmo com este',
        },
      ],
      bruno: [
        {
          strength: 'strong',
          contribution: 0.8156,
          factId: 'vizinhos:31b48b8cb095',
        },
      ],
    },
  })
})

test('a link left out of the weights', async () => {
  const fixture = useFixture()
  const noWriter = weightsWith(fixture, '\nwriter = 0.8\n', '\n')
  await expectRanking(
    85,
    'tt9000104',
    fixture,
    { attendees: ['dono'], count: 100 },
    noWriter,
  )
})

const recordConflictingRatings = async (fixture: Fixture) => {
  const noImdbBonus = weightsWith(
    fixture,
    '\nweight = 0.3\n\n[no_sad]',
    '\nweight = 0.0\n\n[no_sad]',
  )
  const opened = await fixture.ok(
    // The Sessions open as recorded, seen films in (#996).
    recommendSession({
      attendees: ['dono', 'quim'],
      count: 50,
      unseen: false,
    }),
    noImdbBonus,
  )
  await fixture.ok(
    recordFeedback({
      session: opened.session.id,
      film: 'Pequenos Milagres',
      ratings: ['dono=1', 'quim=5'],
    }),
  )
  return noImdbBonus
}

test('the satisfaction, its line and the order it changes', async () => {
  const fixture = useFixture()
  const noImdbBonus = await recordConflictingRatings(fixture)

  const out = await expectRanking(
    50,
    'tt9000104',
    fixture,
    { attendees: ['dono', 'quim'], count: 50 },
    noImdbBonus,
  )
  expect([out.satisfaction, out.disagreement]).toEqual([
    { bruno: 0.1111, quim: 1 },
    0.8889,
  ])
  expect(
    out.films.some((f) => f.filmLines.some((l) => l.person === 'bruno')),
  ).toBe(true)
  // A Relato in the Feedback, and the satisfaction outside the default Regra.
  await fixture.ok(rebuild)
  const again = await fixture.ok(
    recommendSession({
      attendees: ['dono', 'quim', 'iara'],
      count: 5,
      unseen: false,
    }),
  )
  await fixture.ok(
    recordFeedback({
      session: again.session.id,
      film: 'Voo Noturno',
      reports: ['iara=não gostou'],
      ratings: ['dono=4', 'quim=5'],
    }),
  )
  await expectRanking(
    30,
    'tt9000203',
    fixture,
    { attendees: ['dono', 'iara'], count: 30 },
    noImdbBonus,
  )
  await expectRanking(
    30,
    'tt9000104',
    fixture,
    { attendees: ['dono', 'iara'], rule: 'average', count: 30 },
    noImdbBonus,
  )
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
  expect(prepared.films.length).toBe(Math.min(options.count, full.films.length))
})

// Request weight

// The Painel's Pedido ↔ Gosto slider (#490): a multiplier on every request
// bonus (the Climas asked, the tags asked and the other sliders' lines),
// never on the film's own (IMDb rating, awards, curated lists, critics,
// group or alone). With the Clima leve asked, the Dono's Pipa no Céu holds
// it weakly (0.09 over a utility of 0.56) and Vento Norte (0.71) does not;
// Dia de Feira holds it strongly (0.3). From the default step up, a film the
// Clima backs comes before every film it does not (#937); on the taste
// side, the bonus only pulls, and utility puts A Volta do Mar (0.68) above
// Dia de Feira (0.56).

const requestWeightAsk = (
  fixture: Fixture,
  request: Partial<RecommendRequest>,
) =>
  engineRecommendation(fixture, {
    attendees: ['dono'],
    count: 50,
    moods: ['leve'],
    ...request,
  })

const above = (order: string[], a: string, b: string): boolean =>
  order.indexOf(a) < order.indexOf(b)

/** Each film line that is not a request bonus, as "title · text ·
 * contribution", sorted. */
const ownLines = (
  out: Awaited<ReturnType<typeof requestWeightAsk>>,
): string[] =>
  out.films
    .flatMap((f) =>
      f.filmLines
        .filter(
          (l) => !l.text.startsWith('Clima') && !l.text.includes('pedido'),
        )
        .map((l) => `${f.title} · ${l.text} · ${l.contribution}`),
    )
    .sort((a, b) => a.localeCompare(b))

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

  test('the default step ranks as no panel at all', async () => {
    const fixture = useFixture()

    expect(await requestWeightAsk(fixture, { panel: { request: 3 } })).toEqual(
      await requestWeightAsk(fixture, {}),
    )
  })

  test('step 1 puts a film of the Clima above one of higher utility', async () => {
    const fixture = useFixture()
    const plain = await requestWeightAsk(fixture, { panel: { request: 4 } })
    const out = await requestWeightAsk(fixture, { panel: { request: 1 } })

    expect(above(titles(plain), 'Vento Norte', 'Pipa no Céu')).toBe(true)
    expect(above(titles(out), 'Pipa no Céu', 'Vento Norte')).toBe(true)
    expect(film(out, 'Pipa no Céu').filmLines).toContainEqual(
      expect.objectContaining({
        text: expect.stringMatching(/^Clima leve/),
        contribution: 0.18,
      }),
    )
    expect(titles(out).sort()).toEqual(titles(plain).sort())
  })

  test('step 5 leaves the utility order', async () => {
    const fixture = useFixture()
    const plain = await requestWeightAsk(fixture, {})
    const out = await requestWeightAsk(fixture, { panel: { request: 5 } })

    expect(above(titles(plain), 'Dia de Feira', 'A Volta do Mar')).toBe(true)
    expect(above(titles(out), 'A Volta do Mar', 'Dia de Feira')).toBe(true)
    expect(film(out, 'Dia de Feira').filmLines).toContainEqual(
      expect.objectContaining({
        text: expect.stringMatching(/^Clima leve/),
        contribution: 0.075,
      }),
    )
  })

  test("the other sliders' lines are request bonuses too", async () => {
    const fixture = useFixture()
    const out = await requestWeightAsk(fixture, {
      panel: { request: 1, era: 1 },
    })

    expect(film(out, 'Maré Baixa').filmLines).toContainEqual(
      expect.objectContaining({
        text: 'de 2015, pedido novo',
        contribution: 0.4,
      }),
    )
  })

  test("the film's own bonuses are the same at every step", async () => {
    const fixture = useFixture()
    const plain = ownLines(await requestWeightAsk(fixture, {}))

    expect(plain).toContain('As Horas Lentas · nota 7,4 no IMDb · 0.04')
    expect(plain.some((line) => line.includes(' · para ver '))).toBe(true)
    for (const step of [1, 2, 4, 5] as const)
      expect(
        ownLines(await requestWeightAsk(fixture, { panel: { request: step } })),
      ).toEqual(plain)
  })
})
