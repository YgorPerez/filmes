import { describe, expect, onTestFinished, test } from 'vite-plus/test'
import {
  consult,
  searchCatalog,
  searchKey,
  filmCard,
  addToHouseholdList,
  billboardModel,
  filmCards,
  filmTileMeta,
  listCreate,
  listGet,
  listSessions,
  personState,
  personView,
  ratingQueue,
  readHouseholdList,
  recommendSession,
  recordFeedback,
  yearInReview,
  filmCovers,
  recordSeenBatch,
  sagaFilms,
  sagas,
  browseOptions,
  expandSeed,
  makeEngine,
  personStats,
  popularTags,
  searchTags,
  seedGrid,
  warmSeedGrids,
} from '../src/index.ts'
import { useFixture, type Fixture, doc } from './fixture.ts'
import { titledCatalog } from './titled-catalog.ts'
import { engineRecommendation, evidenceOf } from './recommendation/support.ts'
import { RECORDED, RECORDINGS } from './sources/support.ts'
import { measureQueries } from './measure-queries.ts'
import { DatabaseSync } from 'node:sqlite'
import { copyFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'

// Catalog search

// Catálogo search (#128): a name to the IDs the other operations take, for
// any Dono, on the fixture's Catálogo.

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
  expect(theme).toMatchObject({
    films: [],
    people: [],
    genres: [],
    series: [],
  })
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

// Catalog titles

// Every title of a film and the Brazilian one (#466): the rebuild keeps
// the original title and picks `titulo_br` by the source priority. The
// title sources go in a copy of the fixture's catalog, so the shared one
// (whose files the recorded `evaluate` reports hash) stays as it was.

/** The fixture rebuilt with title sources, and the titles of a film in
 * it: O Farol de Areia has an
 * original title, an IMDb BR title and a Portuguese Wikidata label; Maré
 * Baixa only a Wikidata `pt` label (Portugal's title). */
function useTitledFixture() {
  const fixture = useFixture()
  const vars = titledCatalog(fixture, {
    originals: { tt9000101: 'The Sand Lighthouse' },
    titles: [['tt9000101', 'O Farol', 'IMDb BR']],
    files: {
      'metadados_wikidata.csv':
        'item,propriedade,valor,fonte,data\n' +
        'Q9046601,P345,tt9000101,Wikidata,2026-11-20\n' +
        'Q9046602,P345,tt9000102,Wikidata,2026-11-20\n',
      'rotulos_wikidata.csv':
        'item,pt,en\nQ9046601,O Farol da Areia,The Sand Lighthouse\nQ9046602,Baixa-Mar,Low Tide\n',
    },
  })
  return async (film: string) => {
    const card = await fixture.ok(filmCard({ film }), await vars)
    return { title: card.title, originalTitle: card.originalTitle }
  }
}

test('the Brazilian title comes from the first source that has one', async () => {
  const titlesOf = useTitledFixture()

  expect(await titlesOf('tt9000101')).toEqual({
    title: 'O Farol',
    originalTitle: 'The Sand Lighthouse',
  })
})

test('a Wikidata pt label alone is the Brazilian title', async () => {
  const titlesOf = useTitledFixture()

  expect(await titlesOf('tt9000102')).toEqual({
    title: 'Baixa-Mar',
    originalTitle: 'Maré Baixa',
  })
})

test('with no source, no Brazilian title, and the original is the Catalog’s', async () => {
  const titlesOf = useTitledFixture()

  expect(await titlesOf('tt9000103')).toEqual({
    title: 'Cidade de Vidro',
    originalTitle: null,
  })
})

// Br titles

// The Brazilian title first in every output that names a film (#470, map
// #451): `title` is `titulo_br`, else TMDB's pt-BR title, else the
// original; `originalTitle` is the original when it differs, else null.

/** O Farol de Areia with an original title and an IMDb BR title. */
const FAROL = {
  originals: { tt9000101: 'The Sand Lighthouse' },
  titles: [['tt9000101', 'O Farol', 'IMDb BR']] as const,
}

test('a film with a Brazilian title shows it, with the original below', async () => {
  const fixture = useFixture()
  const vars = await titledCatalog(fixture, FAROL)

  const card = await fixture.ok(filmCard({ film: 'tt9000101' }), vars)
  const plain = await fixture.ok(filmCard({ film: 'tt9000102' }), vars)

  expect([card.title, card.originalTitle]).toEqual([
    'O Farol',
    'The Sand Lighthouse',
  ])
  expect([plain.title, plain.originalTitle]).toEqual(['Maré Baixa', null])
})

test('the public card of the Link da Sessão too', async () => {
  const fixture = useFixture()
  const vars = await titledCatalog(fixture, FAROL)

  const cards = await fixture.ok(filmCards(['tt9000101', 'tt9000102']), vars)

  expect(cards.map((c) => [c.title, c.originalTitle])).toEqual([
    ['O Farol', 'The Sand Lighthouse'],
    ['Maré Baixa', null],
  ])
})

test('the Recomendação names the film and the seed film by it', async () => {
  const fixture = useFixture()
  const vars = await titledCatalog(fixture, FAROL)

  const out = await engineRecommendation(
    fixture,
    { attendees: ['dono'], count: 100 },
    vars,
  )

  const farol = out.films.find((f) => f.id === 'tt9000101')
  expect([farol?.title, farol?.originalTitle]).toEqual([
    'O Farol',
    'The Sand Lighthouse',
  ])
  expect(out.films.find((f) => f.id === 'tt9000102')?.originalTitle).toBeNull()
  expect(evidenceOf(out, 'Maré Cheia', 'bruno')[0]?.[0]).toBe(
    'deu 10 de 10 a O Farol (2012), também escrito por Ana Ruiz',
  )
})

test('the Notas and the Fila show the Brazilian title', async () => {
  const fixture = useFixture()
  const vars = await titledCatalog(fixture, FAROL)

  const view = await fixture.ok(personView('bruno'), vars)
  const queue = await fixture.ok(
    ratingQueue({ person: 'teo', limit: 200 }),
    vars,
  )

  expect(view.ratings?.find((r) => r.filmId === 'tt9000101')?.title).toBe(
    'O Farol',
  )
  const farol = queue.films.find((f) => f.id === 'tt9000101')
  expect([farol?.title, farol?.originalTitle]).toEqual([
    'O Farol',
    'The Sand Lighthouse',
  ])
})

// #1034: the screens the personas found with the Catálogo's title.

test('a Lista and the Casa’s Queremos ver show the Brazilian title', async () => {
  const fixture = useFixture()
  const vars = await titledCatalog(fixture, FAROL)
  const as = { owner: 'bruno' }

  const created = await fixture.ok(
    listCreate({ title: 'Faróis', items: [{ film: 'tt9000101' }] }),
    vars,
    as,
  )
  await fixture.ok(
    addToHouseholdList({ household: 'casa-do-bruno', film: 'tt9000101' }),
    vars,
    as,
  )
  const list = await fixture.ok(
    listGet({ id: created.id, viewer: 'bruno' }),
    vars,
    as,
  )
  const household = await fixture.ok(
    readHouseholdList({ household: 'casa-do-bruno' }),
    vars,
    as,
  )

  expect(list.items.map((i) => i.title)).toEqual(['O Farol'])
  expect(household.films.map((f) => f.title)).toEqual(['O Farol'])
})

test('Meu gosto names a film by the Brazilian title, whatever label her file kept', async () => {
  const fixture = useFixture()
  // Written while the Catálogo had no Brazilian title: the file keeps
  // "O Farol de Areia".
  await fixture.ok(
    personState({
      person: 'bruno',
      text: 'adora filme de farol',
      source: 'conversa',
      reaction: 'like',
      target: 'tt9000101',
    }),
  )
  const vars = await titledCatalog(fixture, FAROL)

  const view = await fixture.ok(personView('bruno'), vars)

  expect(
    view.stated.find((s) => s.text === 'adora filme de farol')?.label,
  ).toBe('O Farol')
})

test('the Sessões list names the chosen film from the Catálogo, or nothing when it has none', async () => {
  const fixture = useFixture()
  const vars = await titledCatalog(fixture, FAROL)
  const told = (chosen: string) =>
    '---\ndate: 2026-11-18\nattendees: [bruno]\nrule: {name: default}\n' +
    'recommendation: [{position: 1, id: tt9000302, title: Casa Cheia}]\n' +
    `chosen: ${chosen}\nfeedback: {recorded_on: 2026-11-19, reactions: []}\n---\n`
  fixture.docs.write(doc('sessions', '2026-11-18-bruno.md'), told('tt9000101'))
  fixture.docs.write(
    doc('sessions', '2026-11-17-bruno.md'),
    told('tt0000001').replace('2026-11-18', '2026-11-17'),
  )

  const { sessions } = await fixture.ok(listSessions, vars)

  expect(sessions.map((s) => [s.id, s.chosenTitle])).toEqual([
    ['2026-11-18-bruno', 'O Farol'],
    ['2026-11-17-bruno', null],
  ])
})

test('the Sessões list names the chosen film by the Brazilian title, whatever title a version stored', async () => {
  const fixture = useFixture()
  const vars = await titledCatalog(fixture, FAROL)
  // Written before #470: the version kept the original title.
  fixture.docs.write(
    doc('sessions', '2026-11-18-bruno.md'),
    '---\ndate: 2026-11-18\nattendees: [bruno]\nrule: {name: default}\n' +
      'recommendation: [{position: 1, id: tt9000101, title: The Sand Lighthouse}]\n' +
      'chosen: tt9000101\nfeedback: {recorded_on: 2026-11-19, reactions: []}\n---\n',
  )

  const { sessions } = await fixture.ok(listSessions, vars)

  expect(sessions.find((s) => s.id === '2026-11-18-bruno')?.chosenTitle).toBe(
    'O Farol',
  )
})

test('the Trazer de volta band names a film the Restrição took by the Brazilian title', async () => {
  const fixture = useFixture()
  // Pequenos Milagres has "sad" by 5 users: nada triste takes it out.
  const vars = await titledCatalog(fixture, {
    originals: { tt9000601: 'Little Miracles' },
    titles: [['tt9000601', 'Pequenos Milagrinhos', 'IMDb BR']],
  })
  const { session } = await fixture.ok(
    recommendSession({ attendees: ['dono'], noSad: true }),
    vars,
  )

  const model = await fixture.ok(billboardModel({ session: session.id }), vars)

  const films = (model.removed ?? []).flatMap((group) => group.films)
  expect(films.find((film) => film.id === 'tt9000601')?.title).toBe(
    'Pequenos Milagrinhos',
  )
})

test('the Retrospectiva names the Filme escolhido she liked most by the Brazilian title, in a Session recorded before', async () => {
  const fixture = useFixture()
  const december = { FILMES_HOJE: '2026-12-02' }
  const { session, films } = await fixture.ok(
    recommendSession({ attendees: ['bruno', 'iara'] }),
    december,
    { owner: 'bruno' },
  )
  const film = films[0]!.id
  await fixture.ok(
    recordFeedback({ session: session.id, film, ratings: ['bruno=4.5'] }),
    december,
    { owner: 'bruno' },
  )
  // The Session kept the Catálogo's title; the Catálogo now has a BR one.
  const vars = await titledCatalog(fixture, {
    originals: { [film]: 'An Original Title' },
    titles: [[film, 'Um Título Brasileiro', 'IMDb BR']],
  })

  const review = await fixture.ok(
    yearInReview({ person: 'bruno', year: 2026 }),
    { ...december, ...vars },
    { owner: 'bruno' },
  )

  expect(review.favouriteChoice).toMatchObject({
    film,
    title: 'Um Título Brasileiro',
  })
})

// Catalog covers

// The covers a screen shows small (the home's latest Sessão): the TMDB
// poster at w185 by IMDb id, and null, never an error, when there is none.

const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }

describe('filmCovers', () => {
  test("gives the TMDB's poster, and null for a film it does not find", async () => {
    const covers = await useFixture().ok(
      filmCovers({ films: ['tt9000104', 'tt0000000'] }),
      TMDB,
    )

    expect(covers).toEqual({
      tt9000104: 'https://image.tmdb.org/t/p/w185/hOrAsLeNtAs9104.jpg',
      tt0000000: null,
    })
  })

  test('without the TMDB key every film has no cover, and nothing fails', async () => {
    const covers = await useFixture().ok(filmCovers({ films: ['tt9000104'] }), {
      FILMES_GRAVACOES: RECORDINGS,
    })

    expect(covers).toEqual({ tt9000104: null })
  })
})

// Catalog sagas

// Sagas (#1489): the film series and franchises with 2 or more films in the
// Catálogo, listed by votes or searched by label, one saga's films in
// release order with what a Pessoa has seen, and the Já vi em lote with the
// saga as the Fonte.

const labels = (list: { sagas: ReadonlyArray<{ label: string }> }) =>
  list.sagas.map((s) => s.label)

describe('sagas', () => {
  test('without a query, the sagas of 2 or more films by the sum of their votes', async () => {
    const fixture = useFixture()
    const list = await fixture.ok(sagas())
    // Fronteira 40.000 + 8.000; Cais 4 × 1.000; Briga 3 × 900; Lados and
    // Estelar tie on 2.000 and go by label. The BBC-like list (Q9004901) is
    // no saga.
    expect(labels(list)).toEqual([
      'Trilogia da Fronteira',
      'Trilogia do Cais',
      'Universo da Briga',
      'Díptico dos Lados',
      'Universo Estelar',
    ])
    expect(list.sagas[1]).toEqual({
      id: 'Q9016501',
      label: 'Trilogia do Cais',
      kind: 'film_series',
      films: 4,
      covers: ['tt9016501', 'tt9016502', 'tt9016503'],
    })
    expect(list.sagas.find((s) => s.id === 'Q9016502')?.kind).toBe('franchise')
    expect(labels(await fixture.ok(sagas({ limit: 1 })))).toEqual([
      'Trilogia da Fronteira',
    ])
  })

  test('a query finds the label with no accent or case, the start before a word', async () => {
    const fixture = useFixture()
    expect(labels(await fixture.ok(sagas({ query: 'DIPTICO' })))).toEqual([
      'Díptico dos Lados',
    ])
    expect(labels(await fixture.ok(sagas({ query: 'estelar' })))).toEqual([
      'Universo Estelar',
    ])
    expect(labels(await fixture.ok(sagas({ query: 'trilogia' })))).toEqual([
      'Trilogia da Fronteira',
      'Trilogia do Cais',
    ])
    expect(labels(await fixture.ok(sagas({ query: 'nada disso' })))).toEqual([])
    const short = await fixture.run(sagas({ query: 'c' }))
    expect(short.exitCode).toBe(2)
  })
})

describe('the names and the parts of a saga (#1559)', () => {
  test('config/saga_labels.toml names a saga Wikidata has only in English, and the search finds both', async () => {
    const fixture = useFixture()
    expect(labels(await fixture.ok(sagas({ query: 'briga' })))).toEqual([
      'Universo da Briga',
    ])
    expect(labels(await fixture.ok(sagas({ query: 'brawl' })))).toEqual([
      'Universo da Briga',
    ])
    const saga = await fixture.ok(sagaFilms({ saga: 'Q9016505' }))
    expect(saga.label).toBe('Universo da Briga')
  })

  test('a saga that is a part of another ("X: Phase One", all its films in X) is offered once, as the whole', async () => {
    const fixture = useFixture()
    const all = await fixture.ok(sagas({ limit: 100 }))
    expect(all.sagas.map((s) => s.id)).not.toContain('Q9016506')
    // Still a saga by its id, for a link made before.
    const part = await fixture.ok(sagaFilms({ saga: 'Q9016506' }))
    expect(part.films.map((f) => f.id)).toEqual(['tt9053901', 'tt9053902'])
  })

  test('a saga whose films are all in a bigger one, or the same films as another, is offered once (#1595)', async () => {
    const fixture = useFixture()
    // Two franchises over the Briga films, in this test's copy only: in the
    // fixture CSVs they would change the hashes the recorded evaluate
    // reports echo.
    const db = new DatabaseSync(fixture.database)
    db.exec(`
      INSERT INTO entidades VALUES ('Q9016507', 'Duologia do Tiro'), ('Q9016508', 'Briga Total');
      INSERT INTO series_de_filmes VALUES ('Q9016507', 'Q196600', 'Q196600'), ('Q9016508', 'Q196600', 'Q196600');
      INSERT INTO arestas VALUES
        ('teste-1595-1', 'tt9053902', 'serie', 'Q9016507', 'Wikidata', '2026-11-20'),
        ('teste-1595-2', 'tt9053903', 'serie', 'Q9016507', 'Wikidata', '2026-11-20'),
        ('teste-1595-3', 'tt9053901', 'serie', 'Q9016508', 'Wikidata', '2026-11-20'),
        ('teste-1595-4', 'tt9053902', 'serie', 'Q9016508', 'Wikidata', '2026-11-20'),
        ('teste-1595-5', 'tt9053903', 'serie', 'Q9016508', 'Wikidata', '2026-11-20');
    `)
    db.close()
    const all = await fixture.ok(sagas({ limit: 100 }))
    const ids = all.sagas.map((s) => s.id)
    // Duologia do Tiro: 2 of the Universo da Briga's 3 films, another name.
    expect(ids).not.toContain('Q9016507')
    // Briga Total: the same 3 films; the smaller QID stays.
    expect(ids).not.toContain('Q9016508')
    expect(ids).toContain('Q9016505')
    expect(labels(await fixture.ok(sagas({ query: 'tiro' })))).toEqual([])
    const hidden = await fixture.ok(sagaFilms({ saga: 'Q9016508' }))
    expect(hidden.films).toHaveLength(3)
  })

  test('the Já vistos of a renamed saga take its Portuguese name as the Fonte', async () => {
    const fixture = useFixture()
    await fixture.ok(
      recordSeenBatch({
        person: 'teo',
        films: [{ film: 'tt9053901' }],
        saga: 'Q9016505',
      }),
    )
    const view = await fixture.ok(personView('teo'))
    expect(view.seen.find((s) => s.film === 'tt9053901')?.source).toBe(
      'saga Universo da Briga',
    )
  })
})

describe('sagaFilms', () => {
  test('the films in release order, with what the Pessoa has seen', async () => {
    const fixture = useFixture()
    const saga = await fixture.ok(
      sagaFilms({ saga: 'Q9016501', person: 'rosa' }),
    )
    expect(saga.label).toBe('Trilogia do Cais')
    // Cais: Origens has no release date and goes by its year.
    expect(saga.films).toEqual([
      { id: 'tt9016501', title: 'Cais', year: 2010, seen: false },
      { id: 'tt9016502', title: 'Cais 2', year: 2012, seen: true },
      { id: 'tt9016503', title: 'Cais 3', year: 2014, seen: false },
      { id: 'tt9016504', title: 'Cais: Origens', year: 2016, seen: false },
    ])
  })

  test('a franchise too; without a Pessoa nothing is seen', async () => {
    const fixture = useFixture()
    const saga = await fixture.ok(sagaFilms({ saga: 'Q9016502' }))
    expect(saga.kind).toBe('franchise')
    expect(saga.films.map((f) => [f.title, f.seen])).toEqual([
      ['Estelar', false],
      ['Estelar: Retorno', false],
    ])
  })

  test('a QID that is no saga is unknown_target', async () => {
    const fixture = useFixture()
    const outcome = await fixture.run(sagaFilms({ saga: 'Q9004901' }))
    if (outcome.exitCode === 0) throw new Error('expected an error')
    expect(outcome.output.error.code).toBe('unknown_target')
  })
})

describe('recordSeenBatch from a saga', () => {
  test('the Já vistos take the saga as the Fonte, and the saga shows them seen', async () => {
    const fixture = useFixture()
    const result = await fixture.ok(
      recordSeenBatch({
        person: 'teo',
        films: [{ film: 'tt9016501', rating: 8 }, { film: 'tt9016503' }],
        saga: 'Q9016501',
      }),
    )
    expect(result).toEqual({ person: 'teo', added: 2 })
    const view = await fixture.ok(personView('teo'))
    expect(
      view.seen
        .filter((s) => s.film.startsWith('tt90165'))
        .map((s) => [s.film, s.source]),
    ).toEqual([
      ['tt9016501', 'saga Trilogia do Cais'],
      ['tt9016503', 'saga Trilogia do Cais'],
    ])
    const saga = await fixture.ok(
      sagaFilms({ saga: 'Q9016501', person: 'teo' }),
    )
    expect(saga.films.map((f) => f.seen)).toEqual([true, false, true, false])
  })
})

// Catalog memo

// What the engine computes from the Catálogo alone is kept for as long as
// the database file is the same (#888): the Tags populares, the tag
// vocabulary and the Grade de sementes' Parecença ranking, and the counts
// of the Galeria's options and the Estatísticas' top rated (#1085). A file swapped
// in (a `db:publish`) computes them again.

/** Runs `task` on one engine over the fixture, for its whole life. */
async function withEngine<A>(
  fixture: Fixture,
  task: (engine: ReturnType<typeof makeEngine>) => Promise<A>,
): Promise<A> {
  const engine = makeEngine(fixture.vars)
  try {
    return await task(engine)
  } finally {
    await engine.dispose()
  }
}

/** Takes every tag out of the file, in place. */
const dropTags = (path: string) => {
  const db = new DatabaseSync(path)
  db.exec('DELETE FROM posicoes_das_tags; DELETE FROM tags_no_catalogo')
  db.close()
}

/** Takes every IMDb genre and rating out of the file, in place. */
const dropGenresAndRatings = (path: string) => {
  const db = new DatabaseSync(path)
  db.exec('DELETE FROM generos_imdb; UPDATE filmes SET nota_imdb = NULL')
  db.close()
}

describe('a value of the Catálogo', () => {
  test('is read once per database file, and again from a file swapped in', async () => {
    const fixture = useFixture()
    await withEngine(fixture, async (engine) => {
      const first = await engine.run(popularTags({ limit: 2 }))
      expect(first).toMatchObject({
        exitCode: 0,
        output: { tags: [{ name: 'writers' }, { name: 'road trip' }] },
      })
      const found = await engine.run(searchTags({ query: 'feel' }))
      expect(found.exitCode).toBe(0)

      // The same file, changed in place: the kept values answer.
      dropTags(fixture.database)
      expect(await engine.run(popularTags({ limit: 2 }))).toEqual(first)
      expect(await engine.run(searchTags({ query: 'feel' }))).toEqual(found)

      // A new file under the same path, as `db:publish` swaps one in.
      const next = join(fixture.root, 'next.sqlite')
      copyFileSync(fixture.database, next)
      renameSync(next, fixture.database)
      expect(await engine.run(popularTags({ limit: 2 }))).toEqual({
        exitCode: 0,
        output: { tags: [] },
      })
    })
  })

  test('gives the Grade de sementes the same tiles as a fresh engine', async () => {
    const fixture = useFixture()
    const asked = [{ attendees: ['bruno'] }, { attendees: ['bruno', 'iara'] }]
    const fresh = await Promise.all(
      asked.map((request) => fixture.ok(seedGrid(request))),
    )
    const expanded = await fixture.ok(
      expandSeed({ attendees: ['iara'], filmId: 'tt9000101', shown: [] }),
    )
    await withEngine(fixture, async (engine) => {
      for (const [i, request] of asked.entries())
        expect(await engine.run(seedGrid(request))).toEqual({
          exitCode: 0,
          output: fresh[i],
        })
      expect(
        await engine.run(
          expandSeed({ attendees: ['iara'], filmId: 'tt9000101', shown: [] }),
        ),
      ).toEqual({ exitCode: 0, output: expanded })
    })
  })
})

/** Takes every source of the Parecença but the director out of the file,
 * in place. */
const dropSimilarity = (path: string) => {
  const db = new DatabaseSync(path)
  db.exec(
    'DELETE FROM genoma_relevancias; DELETE FROM tags_do_modelo; DELETE FROM tags_movielens; DELETE FROM vizinhos',
  )
  db.close()
}

describe('warmSeedGrids', () => {
  test('measures the seeds once after the start, and a group’s grid reads them (#1557)', async () => {
    const fixture = useFixture()
    const group = { attendees: ['bruno', 'iara'] }
    const fresh = await fixture.ok(seedGrid(group))
    await withEngine(fixture, async (engine) => {
      const warmed = await engine.run(warmSeedGrids)
      expect(warmed).toMatchObject({ exitCode: 0 })
      expect(warmed.exitCode === 0 && warmed.output).toBeGreaterThan(1)

      // The same file without the Parecença: the group was never asked,
      // and its grid still has the similar films of its members' seeds.
      dropSimilarity(fixture.database)
      expect(await engine.run(seedGrid(group))).toEqual({
        exitCode: 0,
        output: fresh,
      })
    })
    // A fresh engine measures again, and finds other films.
    expect(await fixture.ok(seedGrid(group))).not.toEqual(fresh)
  })
})

describe('the Galeria’s options and the Estatísticas’ top rated', () => {
  test('count the Catálogo once per database file (#1085)', async () => {
    const fixture = useFixture()
    await withEngine(fixture, async (engine) => {
      const options = await engine.run(browseOptions)
      const stats = await engine.run(
        personStats({ person: 'bruno', period: 'all' }),
      )
      expect(options.exitCode).toBe(0)
      expect(stats.exitCode).toBe(0)
      const genresOf = (outcome: typeof options) =>
        outcome.exitCode === 0 ? outcome.output.genres : null
      const topRatedOf = (outcome: typeof stats) =>
        outcome.exitCode === 0 ? outcome.output.progress.topRated : null

      expect(genresOf(options)).not.toEqual([])
      expect(topRatedOf(stats)?.total).toBeGreaterThan(0)

      // The same file, its genres and ratings gone in place: the counts
      // kept answer, while what a Pessoa wrote is read again.
      dropGenresAndRatings(fixture.database)
      expect(genresOf(await engine.run(browseOptions))).toEqual(
        genresOf(options),
      )
      expect(
        topRatedOf(
          await engine.run(personStats({ person: 'bruno', period: 'all' })),
        ),
      ).toEqual(topRatedOf(stats))

      // A new file under the same path counts again.
      const next = join(fixture.root, 'next.sqlite')
      copyFileSync(fixture.database, next)
      renameSync(next, fixture.database)
      expect(genresOf(await engine.run(browseOptions))).toEqual([])
      expect(
        topRatedOf(
          await engine.run(personStats({ person: 'bruno', period: 'all' })),
        ),
      ).toEqual({ seen: 0, total: 0, titles: [] })
    })
  })

  test('filmTileMeta returns batched title and w342 poster in 1 SQLite query', async () => {
    const fixture = useFixture()
    const ids = ['tt9055801', 'tt0000000', 'tt9000102']

    const cards = await fixture.ok(filmCards(ids), RECORDED)
    const tiles = await fixture.ok(filmTileMeta(ids), RECORDED)
    expect(tiles.map((t) => t.id)).toEqual(['tt9055801', 'tt9000102'])
    expect(tiles).toEqual(
      cards.map((c) => ({
        id: c.id,
        title: c.title,
        poster: c.poster,
      })),
    )
    const engine = makeEngine({ ...fixture.vars, ...RECORDED })
    onTestFinished(() => engine.dispose())
    const counts = await measureQueries(
      () => Promise.resolve(),
      async () => {
        await engine.run(filmTileMeta(ids))
        await engine.run(filmTileMeta(ids))
      },
    )
    expect(counts.filmesQueries).toBe(3)
  })
})
