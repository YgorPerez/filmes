import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  constraintLabel,
  readConstraints,
  recommend,
  recommendSession,
  storedConstraints,
  type RecommendRequest,
  type RecommendSessionRequest,
  browseCatalog,
  browseCount,
  type BrowseRequest,
  type ListFilters,
} from '../../../src/index.ts'
import { useFixture, type Fixture } from '../../fixture.ts'
import { RECORDINGS } from '../../sources/support.ts'
import { engineRecommendation, titles, weightsWith } from '../support.ts'

// List filters

// Filtros de lista (`filters`, #988): the Galeria's list filters as a
// Restrição. Include is OR within a field and AND across fields, exclude
// takes out a film with any value; in a Session a refazer keeps them and
// empty ones drop them. In the fixture (LEIAME) Helena Prado (Q9000001)
// directs O Farol de Areia, Maré Baixa, Cidade de Vidro, As Horas Lentas and
// Sal e Ferrugem among the Candidatos; As Horas Lentas is on Netflix in
// TMDB's recorded offers.

const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS } as const
const NETFLIX = 8
const HELENA_PRADO = 'Q9000001'
const HELENA_FILMS = [
  'O Farol de Areia',
  'Maré Baixa',
  'Cidade de Vidro',
  'As Horas Lentas',
  'Sal e Ferrugem',
]

const all = (
  fixture: Fixture,
  request: Partial<RecommendRequest> = {},
  vars = {},
) =>
  engineRecommendation(
    fixture,
    { attendees: ['dono'], count: 100, ...request },
    vars,
  )

describe('list filters', () => {
  test('exclude takes out the films of any excluded value', async () => {
    const fixture = useFixture()
    const everything = titles(await all(fixture))

    const out = await all(fixture, {
      filters: { exclude: { people: [HELENA_PRADO] } },
    })

    expect(new Set(titles(out))).toEqual(
      new Set(everything.filter((title) => !HELENA_FILMS.includes(title))),
    )
  })

  test('include keeps only the films of an included value, AND across fields', async () => {
    const fixture = useFixture()

    const hers = await all(fixture, {
      filters: { include: { people: [HELENA_PRADO] } },
    })
    const romance = await all(fixture, {
      filters: { include: { people: [HELENA_PRADO], genres: ['Romance'] } },
    })

    expect(new Set(titles(hers))).toEqual(new Set(HELENA_FILMS))
    expect(titles(romance)).toEqual(['Maré Baixa'])
    expect(romance.constraints['list_filters']).toMatchObject({
      include: { people: [HELENA_PRADO], genres: ['Romance'] },
      label: 'só Romance, Helena Prado',
    })
  })

  test('agrees with the same request through the older fields', async () => {
    const fixture = useFixture()

    const filters = await all(fixture, {
      filters: { include: { tags: ['Romance', 'Terror'] } },
    })
    const onlyTags = await all(fixture, { onlyTags: ['Romance', 'Terror'] })

    expect(titles(filters)).toEqual(titles(onlyTags))
  })

  test('an excluded streaming service takes out the film on it', async () => {
    const fixture = useFixture()
    const everything = titles(await all(fixture, {}, TMDB))

    const out = await all(
      fixture,
      { filters: { exclude: { services: [NETFLIX] } } },
      TMDB,
    )

    expect(everything).toContain('As Horas Lentas')
    expect(titles(out)).toEqual(
      everything.filter((title) => title !== 'As Horas Lentas'),
    )
  })

  test('an included service keeps only the film on it, and without the TMDB key it warns and removes nothing', async () => {
    const fixture = useFixture()
    const filters = { include: { services: [NETFLIX] } }

    const ours = await all(fixture, { filters }, TMDB)
    const keyless = await all(fixture, { filters })

    expect(titles(ours)).toEqual(['As Horas Lentas'])
    expect(titles(keyless)).toEqual(titles(await all(fixture)))
    expect(keyless.warnings.join(' ')).toContain('FILMES_TMDB_CHAVE')
  })

  test('a value of the wrong shape or outside the vocabulary is invalid usage', async () => {
    const fixture = useFixture()
    for (const filters of [
      { exclude: { decades: [1985] } },
      { exclude: { moods: ['xpto'] } },
    ]) {
      const outcome = await fixture.run(
        recommend({ attendees: ['dono'], filters }),
      )
      expect((outcome.output as { error: { code: string } }).error.code).toBe(
        'invalid_usage',
      )
    }
  })

  test('the Session stores it, and it reads as asked', async () => {
    const asked = await Effect.runPromise(
      readConstraints({
        filters: {
          include: { genres: ['Drama', 'Drama'], decades: [] },
          exclude: { decades: [1980] },
        },
      }),
    )

    expect(storedConstraints(asked)).toEqual([
      {
        name: 'list_filters',
        include: { genres: ['Drama'] },
        exclude: { decades: [1980] },
      },
    ])
    expect(
      constraintLabel({
        name: 'list_filters',
        include: { genres: ['Drama', 'Comedy'], decades: [1990] },
        exclude: { genres: ['Horror'], people: [HELENA_PRADO] },
        names: { [HELENA_PRADO]: 'Helena Prado' },
      }),
    ).toBe('só Drama ou Comédia, anos 1990; sem Terror, Helena Prado')
    const none = await Effect.runPromise(readConstraints({ filters: {} }))
    expect(none.map((c) => c.name)).not.toContain('list_filters')
  })
})

describe('in a Session', () => {
  const open = (fixture: Fixture, request: RecommendSessionRequest) =>
    fixture.ok(recommendSession({ count: 5, ...request }))

  test('a refazer keeps the filters, and empty ones drop them', async () => {
    const fixture = useFixture()
    const filters = { include: { people: [HELENA_PRADO] } }
    const session = await open(fixture, { attendees: ['dono'], filters })
    const id = session.session.id

    const kept = await open(fixture, { attendees: ['dono'], session: id })
    const dropped = await open(fixture, {
      attendees: ['dono'],
      session: id,
      filters: {},
    })

    expect(kept.constraints['list_filters']).toMatchObject(filters)
    expect(kept.films.every((f) => HELENA_FILMS.includes(f.title))).toBe(true)
    expect(dropped.constraints).not.toHaveProperty('list_filters')
  })

  test('never relaxes: a short list stays short', async () => {
    const fixture = useFixture()

    const session = await open(fixture, {
      attendees: ['dono'],
      filters: { include: { people: [HELENA_PRADO], genres: ['Romance'] } },
      // Maré Baixa is a Já visto of his: the only film the filters leave.
      unseen: false,
    })

    expect(session.films.map((f) => f.title)).toEqual(['Maré Baixa'])
    expect(session.shortfall).toMatchObject({ asked: 5, found: 1 })
    expect(session.shortfall?.relaxed ?? []).toEqual([])
  })
})

// List filters gallery

// The Galeria's filters that Pedir filme's steps ask through the list
// filters (#1531, map #1503): "Os 250 de maior nota" (`topRated`), the
// "Classificação até" (`maxAgeRating`) and the offers that count with a
// service (`offerTypes`). Each keeps the films the Galeria's own filter
// keeps, among the Candidatos.

/** Apple TV+ and Apple's store are one service in Brazil (#938); As Horas
 * Lentas is to buy only in the store (tests/fixture/gravacoes/tmdb). */
const APPLE_TV_PLUS = 350
const HOURS = 'tt9000104'

const ids = async (fixture: Fixture, filters: ListFilters) =>
  (
    await engineRecommendation(fixture, {
      attendees: ['dono'],
      count: 100,
      filters,
    })
  ).films.map((film) => film.id)

const browsed = async (fixture: Fixture, request: BrowseRequest) =>
  new Set(
    (await fixture.ok(browseCatalog({ ...request, limit: 60 }))).films.map(
      (film) => film.id,
    ),
  )

describe('the Galeria filters in the list filters', () => {
  test('keeps films in either saga, skipping a series outside the saga catalog', async () => {
    const fixture = useFixture()
    const request = {
      include: { sagas: ['Q9016505', 'Q9016501', 'Q9004901'] },
      exclude: { sagas: ['Q9016506'] },
    }
    expect(await browsed(fixture, request)).toEqual(
      new Set([
        'tt9016501',
        'tt9016502',
        'tt9016503',
        'tt9016504',
        'tt9053903',
      ]),
    )
    expect(await fixture.ok(browseCount(request))).toEqual({ total: 5 })
  })

  test('distinguishes music and studio credits on the same film', async () => {
    const fixture = useFixture()
    const composers = ['Q9055805']
    const studios = ['Q9055807']
    expect(await browsed(fixture, { include: { composers, studios } })).toEqual(
      new Set(['tt9055801']),
    )
    expect(await browsed(fixture, { include: { composers: studios } })).toEqual(
      new Set(),
    )
    expect(
      await fixture.ok(
        browseCount({ include: { composers }, exclude: { studios } }),
      ),
    ).toEqual({ total: 0 })
  })
})

describe('the Galeria filters in the list filters', () => {
  test('the recommendation names the sagas and credits it applied', async () => {
    const fixture = useFixture()
    const filters = {
      include: { sagas: ['Q9016501', 'Q9016505'] },
      exclude: { composers: ['Q9055805'], studios: ['Q9055807'] },
    }
    const result = await engineRecommendation(fixture, {
      seriesOrder: 'off',
      attendees: ['dono'],
      filters,
    })
    expect(result.constraints['list_filters']).toMatchObject({
      ...filters,
      label:
        'só Trilogia do Cais ou Universo da Briga; sem Joana Brito, Estúdio Aurora',
    })
    expect(result.films.map((film) => film.id).sort()).toEqual([
      'tt9016501',
      'tt9016502',
      'tt9016503',
      'tt9016504',
    ])
  })

  test('the top 250 and the age rating keep what the Galeria keeps', async () => {
    const fixture = useFixture()
    const everything = await ids(fixture, {})

    const top = await ids(fixture, { topRated: true })
    const rated = await ids(fixture, { maxAgeRating: '12' })

    const topBrowsed = await browsed(fixture, { topRated: true })
    const ratedBrowsed = await browsed(fixture, { maxAgeRating: '12' })
    expect(top.length).toBeGreaterThan(0)
    expect(top.every((id) => topBrowsed.has(id))).toBe(true)
    expect(everything.filter((id) => topBrowsed.has(id)).sort()).toEqual(
      [...top].sort(),
    )
    expect(rated.every((id) => ratedBrowsed.has(id))).toBe(true)
    expect(everything.filter((id) => ratedBrowsed.has(id)).sort()).toEqual(
      [...rated].sort(),
    )
  })
})

describe('a service in the list filters', () => {
  test('counts the offers under its other TMDB ids, as the Galeria (#1186)', async () => {
    const fixture = useFixture()
    const tmdb = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }
    const filters: ListFilters = {
      include: { services: [APPLE_TV_PLUS] },
      offerTypes: ['buy'],
    }

    const films = await engineRecommendation(
      fixture,
      { attendees: ['dono'], count: 100, filters },
      tmdb,
    )

    expect(films.films.map((film) => film.id)).toEqual([HOURS])
  })
})

describe('the Galeria filters in the list filters, kept and refused', () => {
  test('they are stored, read back and said', async () => {
    const asked = await Effect.runPromise(
      readConstraints({
        filters: {
          include: { services: [8] },
          offerTypes: ['rent', 'buy'],
          topRated: true,
          maxAgeRating: '14',
        },
      }),
    )
    const stored = storedConstraints(asked)

    expect(stored).toEqual([
      {
        name: 'list_filters',
        include: { services: [8] },
        offerTypes: ['rent', 'buy'],
        topRated: true,
        maxAgeRating: '14',
      },
    ])
    expect(
      constraintLabel({
        name: 'list_filters',
        include: { services: [8] },
        offerTypes: ['rent', 'buy'],
        topRated: true,
        maxAgeRating: '14',
        names: { 8: 'Netflix' },
      }),
    ).toBe(
      'só Netflix, os 250 de maior nota, classificação até 14; conta aluguel ou compra',
    )
  })

  test('the offers alone are no filter, and a wrong one is invalid usage', async () => {
    const fixture = useFixture()
    const none = await Effect.runPromise(
      readConstraints({ filters: { offerTypes: ['rent'] } }),
    )
    expect(storedConstraints(none)).toEqual([])

    for (const filters of [
      { include: { services: [8] }, offerTypes: ['lend'] },
      { maxAgeRating: '13' },
    ] as unknown as ListFilters[]) {
      const outcome = await fixture.run(
        recommend({ attendees: ['dono'], filters }),
      )
      expect((outcome.output as { error: { code: string } }).error.code).toBe(
        'invalid_usage',
      )
    }
  })
})

// No mood

// "nada de terror" (`noMoods`, #272): the film of a Clima turned away is
// out, by one of the Clima's genres or one of its tags with the
// `[tag_vetoes]` minimums (see the fixture's LEIAME: Dia de Feira and
// Carnaval de Rua are comedies; Dia de Feira has "suspense" 0.8 in the
// Genome, Carnaval de Rua 0.6).

const noMoodAll = (fixture: Fixture, noMoods?: string[]) =>
  engineRecommendation(fixture, {
    attendees: ['dono'],
    count: 100,
    ...(noMoods && { noMoods }),
  })

test('removes the film of one of the Clima genres', async () => {
  const fixture = useFixture()
  expect(titles(await noMoodAll(fixture))).toEqual(
    expect.arrayContaining(['Dia de Feira', 'Carnaval de Rua']),
  )

  const after = titles(await noMoodAll(fixture, ['pra rir']))

  expect(after).not.toContain('Dia de Feira')
  expect(after).not.toContain('Carnaval de Rua')
})

test('removes the film of a Clima tag above the minimum only', async () => {
  const after = titles(await noMoodAll(useFixture(), ['tenso']))

  expect(after).not.toContain('Dia de Feira') // suspense 0.8
  expect(after).toContain('Carnaval de Rua') // suspense 0.6
})

test('a name outside the vocabulary removes nothing and warns', async () => {
  const fixture = useFixture()
  const before = titles(await noMoodAll(fixture))

  const out = await noMoodAll(fixture, ['xpto'])

  expect(titles(out)).toEqual(before)
  expect(out.warnings.join(' ')).toContain("o Clima 'xpto'")
})

test('the Session stores the Climas, and it reads "nada assustador"', async () => {
  const asked = await Effect.runPromise(
    readConstraints({ noMoods: ['assustador', 'tenso', 'assustador'] }),
  )

  expect(storedConstraints(asked)).toEqual([
    { name: 'no_mood', moods: ['assustador', 'tenso'] },
  ])
  expect(
    constraintLabel({ name: 'no_mood', moods: ['assustador', 'tenso'] }),
  ).toBe('nada assustador nem tenso')
  const none = await Effect.runPromise(readConstraints({ noMoods: [] }))
  expect(none.map((c) => c.name)).not.toContain('no_mood')
})

test('a Clima of popularity removes nothing and warns', async () => {
  const fixture = useFixture()
  const before = titles(await noMoodAll(fixture))

  const out = await noMoodAll(fixture, ['conhecido'])

  expect(titles(out)).toEqual(before)
  expect(out.warnings.join(' ')).toContain(
    "o Clima 'conhecido' só puxa a ordem e não tira filme",
  )
})

// Only mood

// "só comédia" (`onlyMoods`, #444): only the film of a Clima asked for this
// way stays. A Clima with IMDb genres keeps by them alone (see the
// fixture's LEIAME: Turma do Recreio, Piada Pronta and Riso Contido are
// Comedy in the IMDb; Dia de Feira is a comedy only in Wikidata, with
// "funny" by 12 MovieLens users). A Clima with no IMDb genre keeps the film
// one of its tags backs as the film's own: Dia de Feira's "feel-good" is
// leve.

const onlyMoodAll = (fixture: Fixture, onlyMoods?: string[]) =>
  engineRecommendation(fixture, {
    attendees: ['dono'],
    count: 100,
    ...(onlyMoods && { onlyMoods }),
  })

const COMEDIES = ['Turma do Recreio', 'Piada Pronta', 'Riso Contido']

test('keeps only the films of one of the Clima IMDb genres', async () => {
  const fixture = useFixture()
  expect(titles(await onlyMoodAll(fixture))).toEqual(
    expect.arrayContaining([...COMEDIES, 'Dia de Feira', 'Maré Baixa']),
  )

  const after = titles(await onlyMoodAll(fixture, ['pra rir']))

  expect(after).toEqual(expect.arrayContaining(COMEDIES))
  expect(after).not.toContain('Dia de Feira') // funny, but no IMDb Comedy
  expect(after).not.toContain('Maré Baixa')
})

test('"só tenso" keeps the Thriller and leaves the tense war film out (#530)', async () => {
  const fixture = useFixture()
  const after = titles(
    await engineRecommendation(
      fixture,
      { attendees: ['dono'], count: 200, onlyMoods: ['tenso'] },
      weightsWith(fixture, 'min_votes = 1000', 'min_votes = 900'),
    ),
  )

  expect(after).toContain('Cerco Noturno')
  expect(after).not.toContain('Trincheira Fria')
})

test('a Clima with no IMDb genre keeps the film by its own tag', async () => {
  const after = titles(await onlyMoodAll(useFixture(), ['leve']))

  expect(after).toContain('Dia de Feira')
  expect(after).not.toContain('Turma do Recreio') // Comedy, "teen"
  expect(after).not.toContain('Maré Baixa')
})

test('two Climas keep the films of either', async () => {
  const after = titles(await onlyMoodAll(useFixture(), ['pra rir', 'leve']))

  expect(after).toEqual(expect.arrayContaining([...COMEDIES, 'Dia de Feira']))
  expect(after).not.toContain('Maré Baixa')
})

test('a name outside the vocabulary or of popularity keeps everything and warns', async () => {
  const fixture = useFixture()
  const before = titles(await onlyMoodAll(fixture))

  const outside = await onlyMoodAll(fixture, ['xpto'])
  const popular = await onlyMoodAll(fixture, ['conhecido'])

  expect(titles(outside)).toEqual(before)
  expect(outside.warnings.join(' ')).toContain("o Clima 'xpto'")
  expect(titles(popular)).toEqual(before)
  expect(popular.warnings.join(' ')).toContain(
    "o Clima 'conhecido' só puxa a ordem e não tira filme",
  )
})

test('the Session stores the Climas, and it reads "só assustador ou tenso"', async () => {
  const asked = await Effect.runPromise(
    readConstraints({ onlyMoods: ['assustador', 'tenso', 'assustador'] }),
  )

  expect(storedConstraints(asked)).toEqual([
    { name: 'only_mood', moods: ['assustador', 'tenso'] },
  ])
  expect(
    constraintLabel({ name: 'only_mood', moods: ['assustador', 'tenso'] }),
  ).toBe('só assustador ou tenso')
  const none = await Effect.runPromise(readConstraints({ onlyMoods: [] }))
  expect(none.map((c) => c.name)).not.toContain('only_mood')
})
