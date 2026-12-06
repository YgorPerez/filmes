// Catálogo search (#128): a name to the IDs the other operations take, for
// any Dono, on the fixture's Catálogo.
import { describe, expect, test } from 'vite-plus/test'
import { consult, searchCatalog, searchKey } from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'
import { titledCatalog } from './titled-catalog.ts'

const errorOf = (outcome: { exitCode: number; output: unknown }) =>
  (outcome.output as { error: { code: string; message: string } }).error

test('a film by its title, without accents or case, with year and directors', async () => {
  const fixture = useFixture()

  const result = await fixture.ok(
    searchCatalog({ query: 'MARE', kinds: ['film'] }),
  )

  expect(result.films.map((f) => [f.id, f.title, f.year])).toEqual([
    ['tt9000102', 'Maré Baixa', 2015],
    ['tt9001901', 'Maré Cheia', 2022],
    ['tt9001001', 'A Casa das Marés', 2019],
  ])
  expect(result.films[0]).toMatchObject({
    votes: 32000,
    rating: null,
    directors: ['Helena Prado'],
  })
  expect(result).toMatchObject({ people: [], genres: [], series: [] })
})

test('the whole title comes before one that starts with it, and the series too', async () => {
  const fixture = useFixture()

  const result = await fixture.ok(searchCatalog({ query: '  fronteira ' }))

  expect(result.query).toBe('fronteira')
  expect(result.films.map((f) => f.title)).toEqual([
    'Fronteira',
    'Fronteira II',
  ])
  expect(result.series).toEqual([
    {
      id: 'Q9001903',
      label: 'Trilogia da Fronteira',
      links: ['series'],
      filmCount: 2,
      knownFor: [
        { id: 'tt9000401', title: 'Fronteira', year: 2008 },
        { id: 'tt9001903', title: 'Fronteira II', year: 2012 },
      ],
      exact: false,
    },
  ])
})

test('a Série de TV by its title, with its years and seasons, apart from films (#507)', async () => {
  const fixture = useFixture()

  const shows = await fixture.ok(
    searchCatalog({ query: 'vila serena', kinds: ['show'] }),
  )
  const films = await fixture.ok(
    searchCatalog({ query: 'vila serena', kinds: ['film'] }),
  )

  expect(shows.shows).toEqual([
    {
      id: 'tt9050701',
      title: 'Vila Serena',
      year: 2019,
      endYear: 2022,
      seasons: 3,
      votes: 52000,
      rating: 8.4,
      exact: true,
    },
  ])
  expect(shows).toMatchObject({ films: [], series: [] })
  expect(films.films).toEqual([])
  expect(films.shows).toEqual([])
})

test('a show still running has no end year, and its id finds it (#507)', async () => {
  const fixture = useFixture()

  const result = await fixture.ok(searchCatalog({ query: 'tt9050703' }))

  expect(result.films).toEqual([])
  expect(result.shows).toEqual([
    {
      id: 'tt9050703',
      title: 'Estação Norte',
      year: 2015,
      endYear: null,
      seasons: 2,
      votes: 9000,
      rating: 7.6,
      exact: true,
    },
  ])
})

test('a word that starts with the query comes before one that has it inside', async () => {
  const fixture = useFixture()

  const result = await fixture.ok(
    searchCatalog({ query: 'mar', kinds: ['film'] }),
  )

  // The start of the title by votes, then the start of a word, then inside.
  expect(result.films.map((f) => f.title)).toEqual([
    'Maré Baixa',
    'Maré Cheia',
    'Mar Aberto',
    'A Casa das Marés',
    'A Volta do Mar',
    'Café Amargo',
  ])
})

test('"Título (ano)" keeps only the film of that year', async () => {
  const fixture = useFixture()

  const result = await fixture.ok(
    searchCatalog({ query: 'Fronteira (2012)', kinds: ['film'] }),
  )

  expect(result.films.map((f) => f.id)).toEqual(['tt9001903'])
})

test('two films with the same title come apart by year, and the year picks one', async () => {
  const fixture = useFixture()

  const both = await fixture.ok(
    searchCatalog({ query: 'reprise', kinds: ['film'] }),
  )
  const one = await fixture.ok(
    searchCatalog({ query: 'Reprise (2004)', kinds: ['film'] }),
  )

  // Same votes: the id breaks the tie.
  expect(both.films.map((f) => [f.id, f.year, f.directors])).toEqual([
    ['tt9012601', 2011, ['Nina Vale']],
    ['tt9012602', 2004, ['Nina Vale']],
  ])
  expect(one.films.map((f) => f.id)).toEqual(['tt9012602'])
})

test('two people with the same name come apart by their films', async () => {
  const fixture = useFixture()

  const result = await fixture.ok(searchCatalog({ query: 'lia moura' }))

  expect(result.people).toEqual([
    {
      id: 'Q9000006',
      label: 'Lia Moura',
      links: ['director'],
      filmCount: 2,
      knownFor: [
        { id: 'tt9000601', title: 'Pequenos Milagres', year: 2019 },
        { id: 'tt9000602', title: 'Casa Cheia', year: 2021 },
      ],
      exact: true,
    },
    {
      id: 'Q9006701',
      label: 'Lia Moura',
      links: ['director'],
      filmCount: 2,
      knownFor: [
        { id: 'tt9006720', title: 'Ponto de Partida', year: 2015 },
        { id: 'tt9006722', title: 'Mesma Diretora', year: 2017 },
      ],
      exact: true,
    },
  ])
})

test('a genre, and an entity with no content link is left out', async () => {
  const fixture = useFixture()

  const genres = await fixture.ok(
    searchCatalog({ query: 'faroeste', kinds: ['genre'] }),
  )
  // Q2763 is only a theme (`tema`): no Declarado or Ajuste reaches it.
  const theme = await fixture.ok(searchCatalog({ query: 'holocausto' }))

  expect(
    genres.genres.map((g) => [g.id, g.label, g.links, g.filmCount]),
  ).toEqual([['Q9001904', 'faroeste', ['genre'], 5]])
  expect(theme).toMatchObject({ films: [], people: [], genres: [], series: [] })
})

test('a genre by the IMDb name Meu gosto says, as its Wikidata entity (#347)', async () => {
  const fixture = useFixture()
  // Meu gosto names the IMDb genres ("Crime"); the Catálogo's entity is
  // Wikidata's (Q959790, "filme policial"), which a Veto or a Declarado
  // takes. Cidade de Vidro (tt9000103) is Crime in the IMDb and carries it.

  const crime = await fixture.ok(
    searchCatalog({ query: 'crime', kinds: ['genre'] }),
  )
  // An IMDb genre whose entity is not in the Catálogo finds nothing to
  // take: Drama's Q130232 has no film here.
  const drama = await fixture.ok(
    searchCatalog({ query: 'drama', kinds: ['genre'] }),
  )

  expect(
    crime.genres.map((g) => [g.id, g.label, g.links, g.filmCount]),
  ).toEqual([['Q959790', 'filme policial', ['genre'], 1]])
  expect(drama.genres).toEqual([])
})

test('a match whose name is the whole query is exact, the IMDb genre name too (#447)', async () => {
  const fixture = useFixture()
  // A list that mixes kinds puts the exact ones first, so "Terror" the
  // genre is not lost under the films called Terror.

  const fronteira = await fixture.ok(searchCatalog({ query: 'Fronteira' }))
  const year = await fixture.ok(
    searchCatalog({ query: 'Fronteira (2012)', kinds: ['film'] }),
  )
  // "filme policial" is found by the IMDb genre's name, Crime: that name
  // is the whole query; a part of it is not.
  const crime = await fixture.ok(
    searchCatalog({ query: 'CRIME', kinds: ['genre'] }),
  )
  const part = await fixture.ok(
    searchCatalog({ query: 'crim', kinds: ['genre'] }),
  )
  const id = await fixture.ok(searchCatalog({ query: 'Q959790' }))

  expect(fronteira.films.map((f) => [f.title, f.exact])).toEqual([
    ['Fronteira', true],
    ['Fronteira II', false],
  ])
  expect(fronteira.series.map((s) => [s.label, s.exact])).toEqual([
    ['Trilogia da Fronteira', false],
  ])
  expect(year.films.map((f) => [f.title, f.exact])).toEqual([
    ['Fronteira II', false],
  ])
  expect(crime.genres.map((g) => [g.label, g.exact])).toEqual([
    ['filme policial', true],
  ])
  expect(part.genres.map((g) => [g.label, g.exact])).toEqual([
    ['filme policial', false],
  ])
  expect(id.genres.map((g) => [g.label, g.exact])).toEqual([
    ['filme policial', true],
  ])
})

test('an IMDb or Wikidata id finds that film or entity', async () => {
  const fixture = useFixture()

  const film = await fixture.ok(searchCatalog({ query: 'tt9000101' }))
  const person = await fixture.ok(searchCatalog({ query: 'Q9000001' }))
  const outside = await fixture.ok(searchCatalog({ query: 'tt0000001' }))

  expect(film.films.map((f) => f.title)).toEqual(['O Farol de Areia'])
  expect(person.people.map((p) => p.label)).toEqual(['Helena Prado'])
  expect(person.films).toEqual([])
  expect(outside.films).toEqual([])
})

test('the limit cuts each kind', async () => {
  const fixture = useFixture()

  const limited = await fixture.ok(searchCatalog({ query: 'ma', limit: 1 }))

  expect(limited.films).toHaveLength(1)
  expect(limited.people.length).toBeLessThanOrEqual(1)
})

describe('a refused search', () => {
  test.each([
    [{ query: 'a' }, 'buscar precisa de pelo menos 2 letras ou números'],
    [{ query: ' é ' }, 'buscar precisa de pelo menos 2 letras ou números'],
    [{ query: '!!' }, 'buscar precisa de pelo menos 2 letras ou números'],
    [{ query: 'mar', limit: 0 }, 'o limite da busca vai de 1 a 30'],
    [{ query: 'mar', limit: 31 }, 'o limite da busca vai de 1 a 30'],
    [{ query: 'mar', limit: 2.5 }, 'o limite da busca vai de 1 a 30'],
  ])('%j', async (request, message) => {
    const fixture = useFixture()

    const outcome = await fixture.run(searchCatalog(request))

    expect(outcome.exitCode).toBe(2)
    expect(errorOf(outcome)).toEqual({ code: 'invalid_usage', message })
  })
})

test('the search key folds accents, case and punctuation', async () => {
  const fixture = useFixture()

  expect(searchKey("  Occupe-toi d'Amélie..! ")).toBe('occupe toi d amelie')
  expect(searchKey('STRAßE')).toBe('strasse')
  // The same function in SQL, for `consult` too.
  expect(
    await fixture.ok(
      consult("SELECT search_key('Almodóvar'), search_key(NULL)"),
    ),
  ).toEqual({
    columns: ["search_key('Almodóvar')", 'search_key(NULL)'],
    rows: [['almodovar', null]],
  })
})

describe('every title of a film (#469)', () => {
  /** Maré Baixa with a Brazilian and an original title. */
  const titled = (fixture: Fixture) =>
    titledCatalog(fixture, {
      originals: { tt9000102: 'Low Tide' },
      titles: [['tt9000102', 'O Poderoso Chefão', 'IMDb BR']],
    })
  /** The films a search finds on a fixture with those titles. */
  const useTitledSearch = () => {
    const fixture = useFixture()
    const vars = titled(fixture)
    return async (query: string) =>
      (await fixture.ok(searchCatalog({ query, kinds: ['film'] }), await vars))
        .films
  }

  test.each([
    ['O Poderoso Chefão', true],
    ['o poderoso chefao', true],
    ['chefao', false],
    ['LOW TIDE', true],
  ])(
    '%s finds the film by its Brazilian or original title',
    async (query, exact) => {
      const films = useTitledSearch()

      expect(await films(query)).toMatchObject([
        {
          id: 'tt9000102',
          title: 'Maré Baixa',
          brTitle: 'O Poderoso Chefão',
          originalTitle: 'Low Tide',
          exact,
        },
      ])
    },
  )

  test('"Título (ano)" takes any title of the film', async () => {
    const films = useTitledSearch()

    expect(await films('Low Tide (2015)')).toMatchObject([
      { id: 'tt9000102', exact: true },
    ])
    expect(await films('Low Tide (2016)')).toEqual([])
  })

  test('a film with many matching titles takes one place', async () => {
    const fixture = useFixture()
    // Maré Baixa has more titles that start with the query than the first
    // read takes, all ahead of Cidade de Vidro's, where it starts a word.
    const vars = await titledCatalog(fixture, {
      titles: [
        ...Array.from(
          { length: 9 },
          (_, i) => ['tt9000102', `Zéfiro ${i + 1}`, 'IMDb BR'] as const,
        ),
        ['tt9000103', 'O Zéfiro', 'IMDb BR'],
      ],
    })

    const result = await fixture.ok(
      searchCatalog({ query: 'zefiro', kinds: ['film'], limit: 2 }),
      vars,
    )

    expect(result.films.map((f) => f.id)).toEqual(['tt9000102', 'tt9000103'])
  })

  test('two letters match the start of a title', async () => {
    const films = useTitledSearch()

    expect((await films('lo')).map((f) => f.title)).toEqual(['Maré Baixa'])
    expect((await films('ch')).map((f) => f.id)).not.toContain('tt9000102')
  })

  test('a film with no other title has its own as Brazilian-less original', async () => {
    const films = useTitledSearch()

    expect((await films('fronteira ii'))[0]).toMatchObject({
      title: 'Fronteira II',
      brTitle: null,
      originalTitle: 'Fronteira II',
    })
  })
})
