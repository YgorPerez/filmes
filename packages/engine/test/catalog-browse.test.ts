import { describe, expect, test } from 'vite-plus/test'
import {
  BROWSE_SORTS,
  browseCatalog,
  browseCount,
  browseOptions,
  importLetterboxd,
  type BrowseRequest,
  personView,
  recommend,
  type BrowseFilm,
  filmPage,
  rebuild,
} from '../src/index.ts'
import {
  engineRecommendation,
  weightsWith,
  tasteWeights,
} from './recommendation/support.ts'
import { zipOf } from './imports/zip.ts'
import { useFixture, type Fixture, ROOT } from './fixture.ts'
import { titledCatalog } from './titled-catalog.ts'
import { readFileSync, appendFileSync, cpSync } from 'node:fs'
import { join } from 'node:path'

const errorOf = (outcome: { exitCode: number; output: unknown }) =>
  (outcome.output as { error: { code: string; message: string } }).error

// Catalog browse

// The Galeria (#554): the whole Catálogo, filtered and paged, on the
// fixture's 120 films. The nota-7 floor of the Candidatos does not apply.

const ids = async (fixture: Fixture, request: BrowseRequest) =>
  (await fixture.ok(browseCatalog(request))).films.map((f) => f.id)

/** Every page of `request`, followed by its cursor. */
async function walk(fixture: Fixture, request: BrowseRequest) {
  const seen: string[] = []
  let cursor: string | undefined
  for (;;) {
    const page = await fixture.ok(browseCatalog({ ...request, cursor }))
    seen.push(...page.films.map((f) => f.id))
    if (page.next === null) return { ids: seen, total: page.total }
    cursor = page.next
  }
}

test('with no filter, the most voted films of the whole Catálogo first, 24 a page', async () => {
  const fixture = useFixture()

  const page = await fixture.ok(browseCatalog({}))

  expect(page.total).toBe(120)
  expect(page.films).toHaveLength(24)
  expect(page.films.slice(0, 3).map((f) => f.id)).toEqual([
    'tt9000601',
    'tt9000701',
    'tt9000103',
  ])
  expect(page.films[2]).toEqual({
    id: 'tt9000103',
    title: 'Cidade de Vidro',
    year: 2018,
    runtime: 121,
    rating: null,
    votes: 61000,
    genres: ['Crime', 'Drama'],
  })
  expect(page.next).not.toBeNull()
})

describe('each filter alone', () => {
  test('IMDb genres keep a film with any of them, named in Portuguese', async () => {
    const fixture = useFixture()

    const page = await fixture.ok(
      browseCatalog({ genres: ['Romance', 'Sci-Fi'] }),
    )

    expect(page.films.map((f) => [f.id, f.genres])).toEqual([
      ['tt9000102', ['Drama', 'Romance']],
      ['tt9000105', ['Aventura', 'Ficção científica', 'Suspense']],
      ['tt9004804', ['Romance']],
      ['tt9053003', ['Ação', 'Ficção científica']],
    ])
    expect(page.total).toBe(4)
    expect(page.next).toBeNull()
  })

  test('the year range holds both ends', async () => {
    const fixture = useFixture()

    expect(await ids(fixture, { since: 2022, until: 2022 })).toEqual([
      'tt9000203',
      'tt9001901',
      'tt9000801',
      'tt9028402',
    ])
  })

  test('a country, by its Wikidata item: a film belongs to one country', async () => {
    const fixture = useFixture()

    // Maré Baixa (102) is of Brasil and Portugal, in Portuguese, official
    // in both: the tie goes to the first listed, Brasil.
    expect(await ids(fixture, { country: 'Q9055402' })).toEqual(['tt9000402'])
    expect((await ids(fixture, { country: 'Q9055401' })).toSorted()).toEqual([
      'tt9000101',
      'tt9000102',
      'tt9000103',
    ])
  })

  test('a co-production is of the country whose language it speaks, else of the first listed', async () => {
    const fixture = useFixture()

    // Ponte de Pedra (Portugal, then França) is in French; Chuva em Quioto
    // (França, then Brasil) is in Japanese, official in neither.
    expect((await ids(fixture, { country: 'Q9115501' })).toSorted()).toEqual([
      'tt9115501',
      'tt9115502',
    ])
    const all = async (request: BrowseRequest) =>
      (await walk(fixture, request)).ids
    expect(await all({ exclude: { countries: ['Q9115501'] } })).not.toContain(
      'tt9115501',
    )
    expect(await all({ exclude: { countries: ['Q9055402'] } })).toContain(
      'tt9115501',
    )
  })

  test('an original language, by its Wikidata item', async () => {
    const fixture = useFixture()

    expect(await ids(fixture, { language: 'Q1321' })).toEqual([
      'tt9000301',
      'tt9000302',
    ])
  })

  test('a minimum IMDb rating leaves out the films without one', async () => {
    const fixture = useFixture()

    expect(await ids(fixture, { minRating: 7 })).toEqual([
      'tt9000104',
      'tt9005605',
    ])
  })

  test('a minimum of votes', async () => {
    const fixture = useFixture()

    expect(await ids(fixture, { minVotes: 50000 })).toEqual([
      'tt9000601',
      'tt9000701',
      'tt9000103',
      'tt9000602',
    ])
  })
})

describe('kind (#531)', () => {
  test('with no kind, films only: the Séries de TV stay out', async () => {
    const fixture = useFixture()

    const all = await walk(fixture, {})

    expect(all.total).toBe(120)
    expect(all.ids).not.toContain('tt9050701')
  })

  test("'show' keeps only the Séries de TV, with the other filters", async () => {
    const fixture = useFixture()

    const page = await fixture.ok(browseCatalog({ kind: 'show' }))

    expect(page.films.map((f) => [f.id, f.title, f.year])).toEqual([
      ['tt9050701', 'Vila Serena', 2019],
      ['tt9050702', 'O Vale Calado', 2023],
      ['tt9050703', 'Estação Norte', 2015],
    ])
    expect(page.total).toBe(3)
    expect(
      await ids(fixture, { kind: 'show', since: 2016, sort: 'year' }),
    ).toEqual(['tt9050702', 'tt9050701'])
    expect(await ids(fixture, { kind: 'film', since: 2023 })).not.toContain(
      'tt9050702',
    )
  })

  test('a kind that is neither fails', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(
      browseCatalog({ kind: 'episode' as 'show' }),
    )

    expect(errorOf(outcome).code).toBe('invalid_usage')
  })
})

test('filters combine with AND', async () => {
  const fixture = useFixture()

  const page = await fixture.ok(
    browseCatalog({ genres: ['Drama'], since: 2015, language: 'Q5146' }),
  )

  expect(page.films.map((f) => f.id)).toEqual([
    'tt9000103',
    'tt9000102',
    'tt9000104',
  ])
  expect(page.total).toBe(3)
})

describe('Clima (#557)', () => {
  test("'assustador' keeps the IMDb Horror film, not the creepy thriller", async () => {
    const fixture = useFixture()

    const page = await fixture.ok(browseCatalog({ moods: ['assustador'] }))

    // Grito no Sótão and Noite de Lobos are Horror; Rastro Frio is a Thriller whose own MovieLens tags are
    // creepy and scary, and Porão Escuro a horror film only in Wikidata.
    expect(page.films.map((f) => f.title)).toEqual([
      'Noite de Lobos',
      'Grito no Sótão',
    ])
  })

  test('the same films as "Só de um Clima" among the Candidatos', async () => {
    const fixture = useFixture()
    // The 900-vote films (Grito no Sótão, Rastro Frio) become Candidatos.
    const vars = weightsWith(fixture, 'min_votes = 1000', 'min_votes = 900')
    const recommended = async (onlyMoods?: string[]) =>
      new Set(
        (
          await engineRecommendation(
            fixture,
            {
              attendees: ['dono'],
              count: 200,
              ...(onlyMoods && { onlyMoods }),
            },
            vars,
          )
        ).films.map((f) => f.id),
      )
    const candidates = await recommended()

    for (const mood of ['assustador', 'tenso', 'pra rir', 'leve', 'ação']) {
      const browsed = (await walk(fixture, { moods: [mood], limit: 60 })).ids
      const kept = [...(await recommended([mood]))].sort()

      expect({ mood, any: kept.length > 0 }).toEqual({ mood, any: true })
      expect({
        mood,
        ids: browsed.filter((id) => candidates.has(id)).sort(),
      }).toEqual({ mood, ids: kept })
    }
  })

  test('two Climas keep the films of either, and names match without accents', async () => {
    const fixture = useFixture()

    const either = await walk(fixture, { moods: ['Assustador', 'tenso'] })

    expect(either.ids).toContain('tt9055701')
    expect(either.ids).toContain('tt9055702')
  })

  test("'conhecido' and 'desconhecido' split the Catálogo at the [popularity] midpoint", async () => {
    const fixture = useFixture()

    const known = await walk(fixture, { moods: ['conhecido'], limit: 60 })
    const unknown = await walk(fixture, {
      moods: ['desconhecido'],
      limit: 60,
    })

    // 31,623 votes, between 1,000 and 1,000,000 on a log scale: Maré Baixa
    // has 32,000, Ponte Aérea 22,000.
    expect(known.ids).toContain('tt9000102')
    expect(unknown.ids).toContain('tt9000201')
    expect(known.total + unknown.total).toBe(120)
    expect(known.ids.filter((id) => unknown.ids.includes(id))).toEqual([])
  })

  test('a name outside the vocabulary fails', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(browseCatalog({ moods: ['xpto'] }))

    expect(errorOf(outcome).code).toBe('invalid_usage')
    expect(errorOf(outcome).message).toContain("o Clima 'xpto'")
  })
})

describe('filtering by viewing history', () => {
  test("'unseen' leaves out her Já vistos, 'seen' keeps only them", async () => {
    const fixture = useFixture()

    const pt = { language: 'Q5146', person: 'bruno' }
    expect(await ids(fixture, { ...pt, seen: 'unseen' })).toEqual([
      'tt9000104',
      'tt9000105',
      'tt9055801',
    ])
    expect(await ids(fixture, { ...pt, seen: 'seen' })).toEqual([
      'tt9000103',
      'tt9000101',
      'tt9000102',
      'tt9000301',
    ])
  })

  test('with no Pessoa named, it is the logged-in Dono', async () => {
    const fixture = useFixture()

    const bruno = await ids(fixture, { language: 'Q5146', seen: 'seen' })
    const vera = await fixture.run(
      browseCatalog({ language: 'Q5146', seen: 'seen' }),
      {},
      { owner: 'vera' },
    )

    expect(bruno).toHaveLength(4)
    expect(vera.output).toMatchObject({ films: [], total: 0 })
  })
})

describe('Watchlist and unknown people', () => {
  test('onWatchlist keeps only her current Watchlist', async () => {
    const fixture = useFixture()
    await fixture.ok(
      importLetterboxd({
        person: 'teo',
        original: 'letterboxd-teo.zip',
        content: zipOf([
          [
            'watchlist.csv',
            'Date,Name,Year,Letterboxd URI\n2024-10-01,Jardim Suspenso,2017,https://boxd.it/9b1\n',
          ],
        ]),
        author: { name: 'Dono', email: 'dono@example.org' },
      }),
    )

    const page = await fixture.ok(
      browseCatalog({ person: 'teo', onWatchlist: true }),
    )

    expect(page.films.map((f) => f.id)).toEqual(['tt9000301'])
    expect(page.total).toBe(1)
  })

  test('a name of no one fails', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(
      browseCatalog({ person: 'ninguém', seen: 'unseen' }),
    )

    expect(errorOf(outcome).code).toBe('unknown_person')
  })
})

describe('sort by rating', () => {
  test("by rating, the filter sheet's live count is the page's total, with the vote floor", async () => {
    const fixture = useFixture()

    const page = await fixture.ok(browseCatalog({ sort: 'rating' }))
    const count = await fixture.ok(browseCount({ sort: 'rating' }))
    const replaced = await fixture.ok(
      browseCount({ sort: 'rating', minVotes: 1000 }),
    )
    const votes = await fixture.ok(browseCount({}))

    expect(count.total).toBe(page.total)
    expect(count.total).toBeLessThan(votes.total)
    expect(replaced.total).toBeGreaterThan(count.total)
  })

  test('by rating, the highest first, and only films with 25,000 votes unless a vote filter replaces it', async () => {
    const fixture = useFixture()

    const page = await fixture.ok(browseCatalog({ sort: 'rating', limit: 60 }))
    const explicitFloor = await fixture.ok(
      browseCatalog({ sort: 'rating', minVotes: 25000, limit: 60 }),
    )
    const replacedFloor = await fixture.ok(
      browseCatalog({ sort: 'rating', minVotes: 1000, limit: 60 }),
    )
    const configuredFloor = await fixture.ok(
      browseCatalog({ sort: 'rating', limit: 60 }),
      weightsWith(
        fixture,
        'top_rated_min_votes = 25000',
        'top_rated_min_votes = 1000',
      ),
    )

    expect(page.total).toBe(explicitFloor.total)
    expect(page.films.map((film) => film.id)).toEqual(
      explicitFloor.films.map((film) => film.id),
    )
    expect(page.films.every((film) => film.votes >= 25000)).toBe(true)
    expect(replacedFloor.films[0]?.id).toBe('tt9005605')
    expect(replacedFloor.total).toBeGreaterThan(page.total)
    expect(configuredFloor.total).toBe(replacedFloor.total)
    expect(configuredFloor.films[0]?.id).toBe('tt9005605')
    expect(page.films.slice(0, 5).map((film) => film.id)).toEqual([
      'tt9000104',
      'tt9003401',
      'tt9000601',
      'tt9000701',
      'tt9000103',
    ])
    expect(
      page.films.filter((film) => film.votes === 30000).map((film) => film.id),
    ).toEqual(['tt9000402', 'tt9000503', 'tt9001108'])
  })
})

describe('sort by year, by title and the cursor', () => {
  test('by year, the newest first', async () => {
    const fixture = useFixture()

    expect((await ids(fixture, { sort: 'year' })).slice(0, 3)).toEqual([
      'tt9000802',
      'tt9000105',
      'tt9000903',
    ])
  })

  test('by title, in alphabetical order without accents', async () => {
    const fixture = useFixture()

    const page = await fixture.ok(browseCatalog({ sort: 'title', limit: 6 }))

    expect(page.films.map((f) => f.title)).toEqual([
      'A Casa das Marés',
      'A Casa do Fim',
      'A Última Estação',
      'A Volta do Mar',
      'Aliança Partida',
      'Amor em Paris',
    ])
  })

  test.each(BROWSE_SORTS)(
    'the cursor walks the whole result by %s, with no repeat and no gap',
    async (sort) => {
      const fixture = useFixture()
      const first = await fixture.ok(browseCatalog({ sort, limit: 60 }))
      const second =
        first.next === null
          ? { films: [], next: null }
          : await fixture.ok(
              browseCatalog({ sort, limit: 60, cursor: first.next }),
            )
      const whole = [...first.films, ...second.films].map((f) => f.id)

      const walked = await walk(fixture, { sort, limit: 7 })
      // The predicted order leaves out the films she rated (#1588).
      const size = sort === 'predicted' ? 109 : sort === 'rating' ? 15 : 120

      expect(walked.total).toBe(size)
      expect(second.next).toBeNull()
      expect(walked.ids).toEqual(whole)
      expect(new Set(walked.ids).size).toBe(size)
    },
  )

  test('the cursor of a filtered result walks only the filter', async () => {
    const fixture = useFixture()

    const walked = await walk(fixture, { genres: ['Drama'], limit: 4 })

    expect(walked.total).toBe(18)
    expect(new Set(walked.ids).size).toBe(18)
  })
})

describe('invalid requests', () => {
  test.each([0, 61, 2.5])('a limit of %s fails', async (limit) => {
    const fixture = useFixture()

    const outcome = await fixture.run(browseCatalog({ limit }))

    expect(outcome.exitCode).toBe(2)
    expect(errorOf(outcome).code).toBe('invalid_usage')
  })

  test('a sort the Galeria does not have fails', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(
      browseCatalog({ sort: 'loudness' as 'votes' }),
    )

    expect(errorOf(outcome).code).toBe('invalid_usage')
    expect(errorOf(outcome).message).toContain('a ordem é uma de')
  })

  test('a cursor that is not one, or from another sort, fails', async () => {
    const fixture = useFixture()
    const next = (await fixture.ok(browseCatalog({ limit: 2 }))).next ?? ''

    for (const request of [
      { cursor: 'lixo' },
      { cursor: next, sort: 'title' as const },
    ]) {
      const outcome = await fixture.run(browseCatalog(request))
      expect(errorOf(outcome).code).toBe('invalid_usage')
    }
  })
})

test('browseOptions: the genres, countries and languages in the Catálogo, with their films', async () => {
  const fixture = useFixture()

  const options = await fixture.ok(browseOptions)

  expect(options.genres.slice(0, 3)).toEqual([
    { id: 'Drama', label: 'Drama', films: 18 },
    { id: 'Comedy', label: 'Comédia', films: 9 },
    { id: 'Action', label: 'Ação', films: 4 },
  ])
  expect(options.genres).toHaveLength(13)
  // The Climas of moods.toml, in the file's order, as the new Session's.
  expect(options.moods.slice(0, 3)).toEqual(['leve', 'pra rir', 'tenso'])
  expect(options.moods).toContain('conhecido')
  expect(options.countries).toEqual([
    { id: 'Q9055401', label: 'Brasil', films: 3 },
    { id: 'Q9115501', label: 'França', films: 2 },
    { id: 'Q9055402', label: 'Portugal', films: 1 },
    { id: 'Q9055806', label: 'Terra Firme', films: 1 },
  ])
  expect(options.languages).toEqual([
    { id: 'Q5146', label: 'português', films: 7 },
    { id: 'Q1860', label: 'inglês', films: 5 },
    { id: 'Q1321', label: 'espanhol', films: 2 },
    { id: 'Q150', label: 'francês', films: 1 },
    { id: 'Q5287', label: 'japonês', films: 1 },
  ])
})

// Catalog browse sorts

// The Galeria's orders of #1543, on the fixture's 120 films: Mais antigos
// (by year here; in a year, by the release date of #1701),
// Mais curtos and Mais longos (a film with no runtime last: Ficha Vazia and
// Rolo Perdido have none), and the Pessoa's Nota prevista on every film
// that passes the filters and she has not rated, from her stored set
// (#1703), a film with none last.

type Vars = Parameters<Fixture['ok']>[1]

/** Every page of `request`, followed by its cursor. */
async function all(fixture: Fixture, request: BrowseRequest, vars?: Vars) {
  const films: BrowseFilm[] = []
  let cursor: string | undefined
  for (;;) {
    const page = await fixture.ok(
      browseCatalog({ ...request, limit: 60, cursor }),
      vars,
    )
    films.push(...page.films)
    if (page.next === null) return films
    cursor = page.next
  }
}

/** The films the Pessoa has a Nota on. */
async function ratedBy(fixture: Fixture, person: string) {
  const view = await fixture.ok(personView(person))
  return new Set((view?.ratings ?? []).map((r) => r.filmId))
}

const byKey =
  (key: (film: BrowseFilm) => number, desc: boolean) =>
  (a: BrowseFilm, b: BrowseFilm) =>
    (desc ? key(b) - key(a) : key(a) - key(b)) || a.id.localeCompare(b.id)

describe('the SQL orders of #1543', () => {
  test('Mais antigos goes from the oldest year', async () => {
    const fixture = useFixture()

    const films = await all(fixture, { sort: 'oldest' })

    expect(films).toHaveLength(120)
    // In a year, the release date orders (#1701, in its own test).
    const years = films.map((f) => f.year ?? 99999)
    expect(years).toEqual(years.toSorted((a, b) => a - b))
    expect(films[0]?.year).toBeLessThan(films.at(-1)?.year ?? 0)
  })

  test('Mais curtos goes from the shortest, a film with no runtime last', async () => {
    const fixture = useFixture()

    const films = await all(fixture, { sort: 'shortest' })

    expect(films.map((f) => f.id)).toEqual(
      films.toSorted(byKey((f) => f.runtime ?? 99999, false)).map((f) => f.id),
    )
    expect(films.slice(-2).map((f) => f.runtime)).toEqual([null, null])
  })

  test('Mais longos goes from the longest, a film with no runtime last', async () => {
    const fixture = useFixture()

    const films = await all(fixture, { sort: 'longest' })

    expect(films.map((f) => f.id)).toEqual(
      films.toSorted(byKey((f) => f.runtime ?? -1, true)).map((f) => f.id),
    )
    expect(films.slice(-2).map((f) => f.runtime)).toEqual([null, null])
  })
})

describe('Nota prevista', () => {
  test("ranks by the Pessoa's Nota prevista, the Recomendação's, a film with none last", async () => {
    const fixture = useFixture()
    const vars = tasteWeights(fixture, 3, 5)

    const page = await fixture.ok(
      browseCatalog({ sort: 'predicted', person: 'bruno', limit: 60 }),
      vars,
    )
    const films = await all(
      fixture,
      { sort: 'predicted', person: 'bruno' },
      vars,
    )
    const recommendation = await fixture.ok(
      recommend({ attendees: ['bruno'], count: 50 }),
      vars,
    )

    const rated = await ratedBy(fixture, 'bruno')
    expect(rated.size).toBeGreaterThan(0)
    expect(page.predicted).toEqual({ computing: false })
    expect(page.total).toBe(120 - rated.size)
    expect(films).toHaveLength(120 - rated.size)
    expect(films.some((f) => rated.has(f.id))).toBe(false)
    const values = films.map((f) => f.predicted ?? null)
    const known = values.filter((v): v is number => v !== null)
    expect(known.length).toBeGreaterThan(0)
    expect(known).toEqual(known.toSorted((a, b) => b - a))
    expect(values.slice(known.length).every((v) => v === null)).toBe(true)
    const theirs = recommendation.films.flatMap((film) => {
      const value = film.predictedRating?.['bruno']?.value
      return value === undefined || rated.has(film.id)
        ? []
        : [[film.id, value] as const]
    })
    expect(theirs.length).toBeGreaterThan(0)
    const off = theirs.map(([id, value]) =>
      Math.abs((films.find((f) => f.id === id)?.predicted ?? -1) - value),
    )
    expect(Math.max(...off)).toBeLessThan(0.006)
  })
})

describe('Nota prevista, its reach', () => {
  test('ranks only the films that pass the filters, and counts them', async () => {
    const fixture = useFixture()
    const vars = tasteWeights(fixture, 3, 5)

    const page = await fixture.ok(
      browseCatalog({
        sort: 'predicted',
        person: 'bruno',
        genres: ['Drama'],
      }),
      vars,
    )
    const dramas = await fixture.ok(
      browseCatalog({ genres: ['Drama'], limit: 60 }),
    )
    const rated = await ratedBy(fixture, 'bruno')
    const pool = dramas.films.filter((f) => !rated.has(f.id))

    expect(page.predicted).toEqual({ computing: false })
    expect(page.total).toBe(pool.length)
    const poolIds = new Set(pool.map((f) => f.id))
    expect(page.films.every((f) => poolIds.has(f.id))).toBe(true)
  })

  test('without a person, the logged-in Dono', async () => {
    const fixture = useFixture()

    const page = await fixture.ok(browseCatalog({ sort: 'predicted' }))
    const rated = (await ratedBy(fixture, 'bruno')).size

    expect(page.total).toBe(120 - rated)
    expect(page.films).toHaveLength(24)
  })
})

// Catalog browse title

// The Galeria's title search (#1477): `q` keeps the films one of whose
// titles has it, by the Catálogo search's index, with every other filter,
// and the page names the people the search finds.

describe('a title query', () => {
  test('finds a film by its Brazilian or its original title', async () => {
    const fixture = useFixture()
    const vars = await titledCatalog(fixture, {
      originals: { tt9000102: 'Low Tide' },
      titles: [['tt9000102', 'O Poderoso Chefão', 'IMDb BR']],
    })

    const br = await fixture.ok(browseCatalog({ q: 'chefao' }), vars)
    const original = await fixture.ok(browseCatalog({ q: 'LOW TIDE' }), vars)

    for (const page of [br, original]) {
      expect(page.films.map((f) => f.id)).toEqual(['tt9000102'])
      expect(page.total).toBe(1)
      expect(page.next).toBeNull()
    }
  })

  test('goes with the other filters, in the page order', async () => {
    const fixture = useFixture()

    const all = await fixture.ok(browseCatalog({ q: 'mare', sort: 'title' }))
    const romance = await fixture.ok(
      browseCatalog({ q: 'mare', genres: ['Romance'] }),
    )
    const counted = await fixture.ok(
      browseCount({ q: 'mare', genres: ['Romance'] }),
    )

    expect(all.films.map((f) => f.title)).toEqual([
      'A Casa das Marés',
      'Maré Baixa',
      'Maré Cheia',
    ])
    expect(all.total).toBe(3)
    expect(romance.films.map((f) => f.id)).toEqual(['tt9000102'])
    expect(counted).toEqual({ total: 1 })
  })

  test('with no hit, an empty page and no people', async () => {
    const fixture = useFixture()

    const page = await fixture.ok(browseCatalog({ q: 'xyzzy' }))

    expect(page).toEqual({ films: [], next: null, total: 0, people: [] })
  })

  test('under 2 letters is ignored', async () => {
    const fixture = useFixture()

    const page = await fixture.ok(browseCatalog({ q: ' é ' }))

    expect(page.total).toBe(120)
    expect(page.people).toBeUndefined()
  })

  test('names the people it finds, each with their main role', async () => {
    const fixture = useFixture()

    const helena = await fixture.ok(browseCatalog({ q: 'helena prado' }))
    const ana = await fixture.ok(browseCatalog({ q: 'ana ruiz' }))

    expect(helena.people).toEqual([
      { id: 'Q9000001', name: 'Helena Prado', role: 'director' },
    ])
    expect(helena.total).toBe(0)
    expect(ana.people).toEqual([
      { id: 'Q9001901', name: 'Ana Ruiz', role: 'writer' },
    ])
  })
})

// Catalog browse release order

// Mais novos and Mais antigos by the release date (#1701), and Wikidata's
// year over an IMDb year more than one year after the earliest release.
// The films are added to a copy of the fixture's catalog, in 2025, where
// the fixture has none.

const CATALOG = join(ROOT, 'tests/fixture/catalogo')
const catalogFile = (file: string) => readFileSync(join(CATALOG, file), 'utf8')

/** Id, title, IMDb year, votes and release date ('' for none). */
const FILMS = [
  ['tt9170101', 'Estreia de Dezembro', 2025, 100, '2025-12-10'],
  ['tt9170102', 'Estreia de Maio', 2025, 5000, '2025-05-18'],
  ['tt9170103', 'Só o Ano, Popular', 2025, 9000, ''],
  ['tt9170104', 'Só o Ano', 2025, 200, '2025'],
  ['tt9170105', 'Maio, Menos Votos', 2025, 300, '2025-05-18'],
  ['tt9170106', 'Ano Errado', 2026, 400, '1991-03-02'],
  ['tt9170107', 'Um Ano Antes', 2025, 600, '2024-11-30'],
  ['tt9170108', 'Estreia Depois', 2020, 700, '2023-01-05'],
] as const

const withReleases = (fixture: Fixture) =>
  titledCatalog(fixture, {
    files: {
      'filmes.csv':
        catalogFile('filmes.csv') +
        FILMS.map(
          ([id, title, year, votes]) =>
            `${id},${title.includes(',') ? `"${title}"` : title},${year},95,${votes},,film,\n`,
        ).join(''),
      'estreias.csv':
        catalogFile('estreias.csv') +
        FILMS.filter(([, , , , date]) => date !== '')
          .map(([id, , , , date]) => `${id},${date}\n`)
          .join(''),
    },
  })

const releaseOrderIds = async (
  fixture: Fixture,
  vars: Awaited<ReturnType<typeof withReleases>>,
  request: BrowseRequest,
) =>
  (await fixture.ok(browseCatalog({ ...request, limit: 60 }), vars)).films.map(
    (film) => film.id,
  )

test('Mais novos: in a year, the dated films newest first, then the year-only ones, ties by votes', async () => {
  const fixture = useFixture()
  const vars = await withReleases(fixture)

  expect(
    await releaseOrderIds(fixture, vars, {
      sort: 'year',
      since: 2025,
    }),
  ).toEqual([
    'tt9170101',
    'tt9170102',
    'tt9170105',
    'tt9170107',
    'tt9170103',
    'tt9170104',
  ])
})

test('Mais antigos is the reverse, ties still by votes', async () => {
  const fixture = useFixture()
  const vars = await withReleases(fixture)

  expect(
    await releaseOrderIds(fixture, vars, {
      sort: 'oldest',
      since: 2025,
    }),
  ).toEqual([
    'tt9170103',
    'tt9170104',
    'tt9170107',
    'tt9170102',
    'tt9170105',
    'tt9170101',
  ])
})

test('pages of the release order neither repeat nor skip', async () => {
  const fixture = useFixture()
  const vars = await withReleases(fixture)
  const paged = async (sort: 'year' | 'oldest', limit: number) => {
    const films: string[] = []
    let cursor: string | undefined
    for (;;) {
      const page = await fixture.ok(
        browseCatalog({ sort, limit, cursor }),
        vars,
      )
      films.push(...page.films.map((film) => film.id))
      if (page.next === null) return films
      cursor = page.next
    }
  }

  for (const sort of ['year', 'oldest'] as const) {
    const whole = await paged(sort, 60)
    expect(whole).toHaveLength(128)
    expect(await paged(sort, 7)).toEqual(whole)
  }
})

test("an IMDb year more than one year after the release takes Wikidata's year", async () => {
  const fixture = useFixture()
  const vars = await withReleases(fixture)

  const page = await fixture.ok(
    browseCatalog({ since: 1991, until: 1991, limit: 60 }),
    vars,
  )
  expect(page.films.map((film) => [film.id, film.year])).toEqual([
    ['tt9170106', 1991],
  ])
  expect((await fixture.ok(filmPage({ id: 'tt9170106' }), vars))?.year).toBe(
    1991,
  )
})

test('an IMDb year one year after the release, or before it, stays', async () => {
  const fixture = useFixture()
  const vars = await withReleases(fixture)

  const years = new Map(
    (
      await fixture.ok(
        browseCatalog({ since: 2020, until: 2025, limit: 60 }),
        vars,
      )
    ).films.map((film) => [film.id, film.year]),
  )
  expect(years.get('tt9170107')).toBe(2025)
  expect(years.get('tt9170108')).toBe(2020)
})

// Catalog browse duration

// The Galeria's duration (#1639): the maximum keeps a title with no
// duration out, as the Duração máxima does; the minimum keeps it in, as
// the Duração mínima does; a Série de TV's is its episodes' (#512).

const durationError = (outcome: { exitCode: number; output: unknown }) =>
  (outcome.output as { error: { code: string } }).error

const durationIds = async (
  fixture: ReturnType<typeof useFixture>,
  request: BrowseRequest,
) =>
  (
    await fixture.ok(browseCatalog({ ...request, sort: 'title', limit: 60 }))
  ).films
    .map((film) => film.id)
    .sort()

test('a maximum keeps the films up to it and leaves out the film with no duration', async () => {
  const fixture = useFixture()

  const short = await durationIds(fixture, { maxDuration: 95 })

  // Curta da Madrugada lasts 88, O Último Bonde 95; Ficha Vazia and Rolo
  // Perdido have no duration.
  expect(short).toContain('tt9000106')
  expect(short).toContain('tt9000202')
  expect(short).not.toContain('tt9000201')
  expect(short).not.toContain('tt9055802')
  expect(short).not.toContain('tt9061001')
})

test('a minimum keeps the film with no duration', async () => {
  const fixture = useFixture()

  const long = await durationIds(fixture, { minDuration: 300 })

  expect(long).toEqual(['tt9055802', 'tt9061001'])
})

test("a show's duration is its episodes': the IMDb runtime, else their median", async () => {
  const fixture = useFixture()

  // Estação Norte has no IMDb runtime and episodes of 29, 30 and 31;
  // Vila Serena's is 45, O Vale Calado's 55.
  expect(await durationIds(fixture, { kind: 'show', maxDuration: 30 })).toEqual(
    ['tt9050703'],
  )
  expect(await durationIds(fixture, { kind: 'show', minDuration: 31 })).toEqual(
    ['tt9050701', 'tt9050702'],
  )
})

test('the count reads the same duration, and a duration under a minute is refused', async () => {
  const fixture = useFixture()

  const all = await fixture.ok(browseCount({}))
  const short = await fixture.ok(browseCount({ maxDuration: 95 }))
  expect(short.total).toBe(
    (await durationIds(fixture, { maxDuration: 95 })).length,
  )
  expect(short.total).toBeLessThan(all.total)
  expect(
    durationError(await fixture.run(browseCount({ minDuration: 0 }))).code,
  ).toBe('invalid_usage')
})

// Catalog browse shelves

// The Galeria's editorial shelves (#658, map #461): a curated list, an award
// (won or nominated) and the top rated are filters of `browseCatalog`, and
// `browseOptions` lists them with their films. The fixture's awards and
// curated lists live in their own folders, appended to a private copy of
// the catalog as in their signal's tests.

/** The fixture with the films of `tests/fixture/awards` and
 * `tests/fixture/curated_lists`. */
async function withShelves(fixture: Fixture): Promise<Fixture> {
  const catalog = join(fixture.root, 'catalog')
  cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
  for (const folder of ['awards', 'curated_lists'])
    for (const file of ['filmes.csv', 'entidades.csv', 'arestas.csv']) {
      const csv = readFileSync(
        join(ROOT, 'tests/fixture', folder, file),
        'utf8',
      )
      const target = join(catalog, file)
      // Both folders name the Palme d'Or: an entity enters once.
      const there = new Set(readFileSync(target, 'utf8').split('\n'))
      const rows = csv
        .split('\n')
        .slice(1)
        .filter((row) => row !== '' && !there.has(row))
      appendFileSync(target, rows.map((row) => `${row}\n`).join(''))
    }
  await fixture.ok(rebuild, { FILMES_CATALOGO: catalog })
  return fixture
}

const shelfIds = async (fixture: Fixture, request: BrowseRequest) =>
  (await fixture.ok(browseCatalog(request))).films.map((f) => f.id).sort()

describe('a curated list', () => {
  test('keeps the films in it, the top prize of the festival included', async () => {
    const fixture = await withShelves(useFixture())

    expect(await shelfIds(fixture, { curatedList: 'Q1204187' })).toEqual([
      'tt9041101',
    ])
    // A Palma, nominated to the Palme d'Or, competed in Cannes too.
    expect(await shelfIds(fixture, { curatedList: 'Q42369' })).toEqual([
      'tt9041101',
      'tt9041103',
    ])
  })

  test('outside curated_lists.toml is invalid_usage', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(
      browseCatalog({ curatedList: 'Q9041100' }),
    )

    expect(errorOf(outcome).code).toBe('invalid_usage')
  })
})

describe('an award', () => {
  test('a nominee passes nominated but not won', async () => {
    const fixture = await withShelves(useFixture())

    const palme = (awardStatus: 'won' | 'nominated') =>
      shelfIds(fixture, { award: 'Q179808', awardStatus })

    expect(await palme('nominated')).toEqual([
      'tt9028101',
      'tt9028102',
      'tt9041103',
    ])
    expect(await palme('won')).toEqual([])
  })

  test('won is the default, and a winner is a nominee too', async () => {
    const fixture = await withShelves(useFixture())

    expect(await shelfIds(fixture, { award: 'Q102427' })).toEqual(['tt9028101'])
    expect(
      await shelfIds(fixture, {
        award: 'Q102427',
        awardStatus: 'nominated',
      }),
    ).toEqual(['tt9028101'])
  })

  test('outside awards.toml is invalid_usage', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(browseCatalog({ award: 'Q9000281' }))

    expect(errorOf(outcome).code).toBe('invalid_usage')
  })
})

test('the top rated: the [stats] top_rated_size highest IMDb ratings among the films with top_rated_min_votes votes', async () => {
  const fixture = useFixture()
  const vars = weightsWith(
    fixture,
    'top_rated_min_votes = 25000',
    'top_rated_min_votes = 1000',
    [['top_rated_size = 250', 'top_rated_size = 3']],
  )

  const page = await fixture.ok(
    browseCatalog({ topRated: true, sort: 'rating' }),
    vars,
  )
  const everyRated = await fixture.ok(
    browseCatalog({ minVotes: 1000, sort: 'rating', limit: 3 }),
    vars,
  )

  expect(page.total).toBe(3)
  expect(page.films.map((f) => f.id)).toEqual(everyRated.films.map((f) => f.id))
  expect(page.films.every((f) => f.rating !== null && f.votes >= 1000)).toBe(
    true,
  )
})

test('browseOptions: the curated lists and the awards with their films, and the top rated', async () => {
  const fixture = await withShelves(useFixture())

  const options = await fixture.ok(browseOptions)

  // In the config's order, a list or an award with no film too: a link
  // to it still names it in the filters.
  expect(options.curatedLists).toEqual([
    { id: 'Q1204187', label: 'Criterion Collection', films: 1 },
    { id: 'Q42369', label: 'Competição de Cannes', films: 2 },
    { id: 'Q130871', label: 'Competição de Berlim', films: 0 },
    { id: 'Q49024', label: 'Competição de Veneza', films: 1 },
  ])
  expect(options.awards.slice(0, 3)).toEqual([
    { id: 'Q102427', label: 'Oscar de melhor filme', won: 1, nominated: 1 },
    {
      id: 'Q105304',
      label: 'Oscar de melhor filme internacional',
      won: 0,
      nominated: 0,
    },
    { id: 'Q179808', label: 'Palma de Ouro', won: 0, nominated: 3 },
  ])
  expect(options.awards).toHaveLength(6)
  expect(options.topRated).toEqual({ size: 250, minVotes: 25000 })
})
