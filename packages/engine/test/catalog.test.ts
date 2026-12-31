import { describe, expect, test, onTestFinished } from 'vite-plus/test'
import {
  browseCatalog,
  browseCount,
  browseTags,
  findTags,
  type BrowseRequest,
  personView,
  type BrowseFilm,
  browseOptions,
  billboard,
  billboardModel,
  confirmTonight,
  recommendSession,
  watchProviders,
  computePredictions,
  makeEngine,
  personRate,
  type Engine,
  type Outcome,
  releases,
  shelves,
  consult,
  mergeEmbeddings,
  rebuild,
  update,
  filmsTitled,
  searchCatalog,
  searchTitles,
  titleSuggestions,
  readRequest,
  addToHouseholdList,
  listCreate,
  listGet,
  readHouseholdList,
  filmCovers,
  recordSeenBatch,
  sagaFilms,
  sagas,
  seedGrid,
  popularTags,
  warmGallery,
  warmSeedGrids,
  Fetch,
  filmPage,
  importLetterboxd,
  personCreate,
  personSeen,
  type Vars,
  filmDetails,
  namePage,
  contentNotes,
  watchlistAdd,
  recordFeedback,
  choiceSettingsSet,
  filmReason,
  recommend,
  TMDB_ATTRIBUTION,
  tagLabels,
  type Recommendation,
} from '../src/index.ts'
import { useFixture, type Fixture, ROOT } from './fixture.ts'
import { measureQueries } from './measure-queries.ts'
import {
  RECORDINGS,
  cacheRows,
  RECORDED,
  OFFLINE,
  withWarnings,
} from './sources/support.ts'
import { join } from 'node:path'
import { Clock, Duration, Effect } from 'effect'
import {
  tasteWeights,
  engineRecommendation,
  film,
  loveHelena,
} from './recommendation/support.ts'
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import {
  awardCatalog,
  crowdedCatalog,
  titledCatalog,
} from './titled-catalog.ts'
import { DatabaseSync } from 'node:sqlite'
import { zipOf } from './imports/zip.ts'

/** The fixture with titles under variants, repeated items and values
 * that are no language or country. */
function useVariants() {
  const fixture = useFixture()
  const db = new DatabaseSync(fixture.database)
  const speak = db.prepare(
    `INSERT INTO idiomas_originais (fato_id, filme_id, idioma_id, codigo, rotulo, fonte, data)
     VALUES (?, ?, ?, NULL, ?, 'Wikidata', '2026-11-20')`,
  )
  speak.run('t1', 'tt9000302', 'Q7976', 'inglês americano')
  speak.run('t2', 'tt9000201', 'Q7976', 'inglês americano')
  speak.run('t3', 'tt9000301', 'Q9307', 'galego')
  speak.run('t4', 'tt9000101', 'Q252', 'Indonésia')
  const place = db.prepare('INSERT INTO entidades (id, rotulo) VALUES (?, ?)')
  const from = db.prepare(
    'UPDATE main_countries SET country_id = ? WHERE film_id = ?',
  )
  for (const [id, label, film] of [
    ['Q39', 'Suíça', 'tt9000101'],
    ['Q80282', 'Switzerland', 'tt9000102'],
    ['Q46', 'Europa', 'tt9000103'],
  ] as const) {
    place.run(id, label)
    from.run(id, film)
  }
  db.close()
  return fixture
}

describe('catalog browse', () => {
  const errorOf = (outcome: { exitCode: number; output: unknown }) =>
    (outcome.output as { error: { code: string; message: string } }).error

  // Catalog browse

  // The Galeria (#554): the whole Catálogo, filtered and paged, on the
  // fixture's 123 films. The nota-7 floor of the Candidatos does not apply.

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

  describe('each filter alone', () => {
    test('the page and count intersect the programme with other filters, even when empty', async () => {
      const fixture = useFixture()
      const showing = { minRating: 7, filmIds: ['tt9000101', 'tt9000104'] }
      expect(await ids(fixture, showing)).toEqual(['tt9000104'])
      expect((await fixture.ok(browseCount(showing))).total).toBe(1)
      expect(await ids(fixture, { filmIds: [] })).toEqual([])
      expect((await fixture.ok(browseCount({ filmIds: [] }))).total).toBe(0)
    })

    test('a minimum IMDb rating leaves out the films without one', async () => {
      const fixture = useFixture()

      expect(await ids(fixture, { minRating: 7 })).toEqual([
        'tt9000104',
        'tt9005605',
      ])
    })

    test('below a rating keeps only titles with a Nota do IMDb, that one out (#3173)', async () => {
      const fixture = useFixture()
      const page = await fixture.ok(
        browseCatalog({ kind: 'all', belowRating: 7, limit: 60 }),
      )
      const rated = await fixture.ok(browseCount({ kind: 'all', minRating: 0 }))
      const from = await fixture.ok(browseCount({ kind: 'all', minRating: 7 }))
      const [edge] = (
        await fixture.ok(browseCatalog({ kind: 'all', minRating: 7 }))
      ).films
      const belowEdge = await walk(fixture, {
        kind: 'all',
        belowRating: edge!.rating!,
      })

      expect(page.total).toBeGreaterThan(0)
      expect(page.films.every((f) => f.rating !== null && f.rating < 7)).toBe(
        true,
      )
      expect(page.total).toBe(rated.total - from.total)
      expect(belowEdge.ids).not.toContain(edge!.id)
      expect(
        await fixture.ok(browseCount({ kind: 'all', belowRating: 7 })),
      ).toEqual({ total: page.total })
    })

    test('the two bounds of the Nota are never on together, and one is up to 10 (#3173)', async () => {
      const fixture = useFixture()
      for (const request of [
        { minRating: 6, belowRating: 7 },
        { belowRating: 11 },
      ])
        expect(errorOf(await fixture.run(browseCatalog(request))).code).toBe(
          'invalid_usage',
        )
    })

    test('without the 250 de maior nota, every other title stays, the séries too (#3173)', async () => {
      const fixture = useFixture()
      const all = await fixture.ok(browseCount({ kind: 'all' }))
      const top = await walk(fixture, { kind: 'all', topRated: true })
      const others = await walk(fixture, { kind: 'all', notTopRated: true })

      expect(top.total).toBeGreaterThan(0)
      expect(others.total).toBe(all.total - top.total)
      expect(others.ids.some((id) => top.ids.includes(id))).toBe(false)
      expect(others.ids).toContain('tt9050701')
    })

    test('fewer votes than a number leaves that number out, and the two bounds are never on together (#3175)', async () => {
      const fixture = useFixture()
      const [most] = (await fixture.ok(browseCatalog({ kind: 'all' }))).films
      const all = await fixture.ok(browseCount({ kind: 'all' }))
      const from = await fixture.ok(
        browseCount({ kind: 'all', minVotes: most!.votes }),
      )
      const under = await walk(fixture, {
        kind: 'all',
        belowVotes: most!.votes,
      })

      expect(under.ids).not.toContain(most!.id)
      expect(under.total).toBe(all.total - from.total)
      expect(under.total).toBeGreaterThan(0)
      for (const request of [
        { minVotes: 1000, belowVotes: 10_000 },
        { belowVotes: 1.5 },
        { belowVotes: -1 },
      ])
        expect(errorOf(await fixture.run(browseCatalog(request))).code).toBe(
          'invalid_usage',
        )
    })

    test('by Nota do IMDb, fewer votes than a number replaces the floor of votes (#3175)', async () => {
      const fixture = useFixture()
      const few = { kind: 'all', belowVotes: 1000 } as const

      expect(await fixture.ok(browseCount({ ...few, sort: 'rating' }))).toEqual(
        await fixture.ok(browseCount(few)),
      )
    })

    test('above a Classificação keeps the higher ones, the titles with none out (#3175)', async () => {
      const fixture = useFixture()
      const total = async (request: BrowseRequest) =>
        (await fixture.ok(browseCount({ kind: 'all', ...request }))).total
      const upTo12 = await walk(fixture, { kind: 'all', maxAgeRating: '12' })
      const above12 = await walk(fixture, { kind: 'all', aboveAgeRating: '12' })
      const rated = await total({ maxAgeRating: '18' })

      expect(above12.total).toBeGreaterThan(0)
      expect(above12.ids.some((id) => upTo12.ids.includes(id))).toBe(false)
      expect(above12.total).toBe(rated - upTo12.total)
      expect(rated).toBeLessThan(await total({}))
      expect(await total({ aboveAgeRating: '18' })).toBe(0)
      // A child's limit still holds over it.
      expect(await total({ maxAgeRating: '12', aboveAgeRating: '12' })).toBe(0)
      const wrong = await fixture.run(
        browseCatalog({ aboveAgeRating: '13' as '12' }),
      )
      expect(errorOf(wrong).code).toBe('invalid_usage')
    })

    test('out of her Watchlist is every title Na minha lista does not give (#3175)', async () => {
      const fixture = useFixture()
      const about = { kind: 'all', person: 'teo' } as const
      for (const film of ['tt9000104', 'tt9005605'])
        await fixture.ok(watchlistAdd({ person: 'teo', film }))
      // One she saw is no longer on it.
      await fixture.ok(personSeen({ person: 'teo', film: 'tt9005605' }))
      const all = await fixture.ok(browseCount({ kind: 'all' }))
      const on = await walk(fixture, { ...about, onWatchlist: true })
      const out = await walk(fixture, { ...about, notOnWatchlist: true })

      expect(on.ids).toEqual(['tt9000104'])
      expect(out.total).toBe(all.total - 1)
      expect(out.ids).toContain('tt9005605')
      expect(out.ids).not.toContain('tt9000104')
      expect(
        await fixture.ok(browseCount({ ...about, notOnWatchlist: true })),
      ).toEqual({ total: out.total })
    })
  })

  describe('one set of years (#3175)', () => {
    // The fixture has 2 films of 2023 and 4 of 2022.
    const TODAY = { FILMES_HOJE: '2023-06-01' }
    const total = async (fixture: Fixture, request: BrowseRequest) =>
      (await fixture.ok(browseCount(request), TODAY)).total

    test('this year, last year and the decades add up', async () => {
      const fixture = useFixture()
      const noughties = await total(fixture, { include: { decades: [2000] } })
      const both = await total(fixture, {
        include: { releaseYears: ['this', 'last'] },
      })
      const withDecade = await total(fixture, {
        include: { releaseYears: ['this'], decades: [2000] },
      })
      const one = await total(fixture, {
        releaseYear: 'this',
        include: { decades: [2000] },
      })

      expect(noughties).toBeGreaterThan(0)
      expect(both).toBe(6)
      expect(withDecade).toBe(noughties + 2)
      expect(one).toBe(withDecade)
    })

    test('a year taken out leaves the decade it is in, and a title with no year stays', async () => {
      const fixture = useFixture()
      const all = await total(fixture, {})
      const twenties = await total(fixture, { include: { decades: [2020] } })

      expect(
        await total(fixture, {
          include: { decades: [2020] },
          exclude: { releaseYears: ['last'] },
        }),
      ).toBe(twenties - 4)
      expect(
        await total(fixture, {
          exclude: { releaseYears: ['this'], decades: [2020] },
        }),
      ).toBe(all - twenties)
    })

    test('a shortcut outside the list fails', async () => {
      const wrong = await useFixture().run(
        browseCatalog({ include: { releaseYears: ['next' as 'this'] } }),
      )
      expect(errorOf(wrong).code).toBe('invalid_usage')
    })
  })

  describe('kind (#531)', () => {
    test('a kind that is neither fails', async () => {
      const fixture = useFixture()

      const outcome = await fixture.run(
        browseCatalog({ kind: 'episode' as 'show' }),
      )

      expect(errorOf(outcome).code).toBe('invalid_usage')
    })

    test('with no kind, a page is films only, as the MCP has always had it', async () => {
      const fixture = useFixture()

      const page = await walk(fixture, {})

      expect(page.ids).toContain('tt9271301')
      expect(page.ids).not.toContain('tt9050701')
      expect(page.ids).not.toContain('tt9271302')
    })
  })

  describe('all kinds and Anime (#2713)', () => {
    test('all kinds mixes films and Séries de TV, each with its kind', async () => {
      const fixture = useFixture()

      const page = await fixture.ok(
        browseCatalog({ kind: 'all', minVotes: 50000 }),
      )

      expect(page.films.map((f) => [f.id, f.kind])).toEqual([
        ['tt9000601', 'film'],
        ['tt9000701', 'film'],
        ['tt9000103', 'film'],
        ['tt9050701', 'show'],
        ['tt9000602', 'film'],
      ])
      expect(page.total).toBe(5)
    })

    test('all kinds with no filter is the whole Catálogo', async () => {
      const fixture = useFixture()

      const films = await fixture.ok(browseCount({}))
      const all = await fixture.ok(browseCatalog({ kind: 'all' }))

      expect(all.total).toBe(films.total + 6)
    })

    test('Anime is films and Séries de TV', async () => {
      const fixture = useFixture()

      const anime = await walk(fixture, { kind: 'anime' })

      expect(anime.ids).toEqual(['tt9271302', 'tt9271301'])
      expect(anime.total).toBe(2)
    })

    test('the count of the filter sheet counts every kind', async () => {
      const fixture = useFixture()

      const films = await fixture.ok(browseCount({ minVotes: 50000 }))
      const all = await fixture.ok(
        browseCount({ kind: 'all', minVotes: 50000 }),
      )

      expect(films.total).toBe(4)
      expect(all.total).toBe(5)
    })
  })

  describe('kinds that combine (#3172)', () => {
    test('kinds combine: the union of the included ones minus the excluded ones', async () => {
      const fixture = useFixture()
      const shows = await walk(fixture, { include: { kinds: ['show'] } })
      const withoutAnime = await walk(fixture, {
        include: { kinds: ['show'] },
        exclude: { kinds: ['anime'] },
      })
      const showsAndAnime = await walk(fixture, {
        include: { kinds: ['show', 'anime'] },
      })
      const animeShows = await walk(fixture, {
        include: { kinds: ['anime'] },
        exclude: { kinds: ['film'] },
      })
      const noFilms = await walk(fixture, { exclude: { kinds: ['film'] } })
      const nothing = await walk(fixture, {
        exclude: { kinds: ['film', 'show'] },
      })

      expect(shows.total).toBe(6)
      expect(shows.ids).toContain('tt9271302')
      expect(withoutAnime.total).toBe(5)
      expect(withoutAnime.ids).not.toContain('tt9271302')
      expect(showsAndAnime.total).toBe(7)
      expect(showsAndAnime.ids).toContain('tt9271301')
      expect(animeShows.ids).toEqual(['tt9271302'])
      expect([...noFilms.ids].sort()).toEqual([...shows.ids].sort())
      expect(nothing.total).toBe(0)
    })

    test('one kind joins the included ones, and a kind that does not exist is refused', async () => {
      const fixture = useFixture()

      const films = await fixture.ok(browseCount({}))
      const without = await fixture.ok(
        browseCount({ kind: 'film', exclude: { kinds: ['anime'] } }),
      )
      const wrong = await fixture.run(
        browseCatalog({ include: { kinds: ['episode' as 'film'] } }),
      )

      expect(without.total).toBe(films.total - 1)
      expect(errorOf(wrong).code).toBe('invalid_usage')
    })
  })

  describe('Clima (#557)', () => {
    test('two Climas keep the films of either, and names match without accents', async () => {
      const fixture = useFixture()

      const either = await walk(fixture, { moods: ['Assustador', 'tenso'] })

      expect(either.ids).toContain('tt9055701')
      expect(either.ids).toContain('tt9055702')
    })
  })

  describe('filtering by viewing history', () => {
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
    test('a name of no one fails', async () => {
      const fixture = useFixture()

      const outcome = await fixture.run(
        browseCatalog({ person: 'ninguém', seen: 'unseen' }),
      )

      expect(errorOf(outcome).code).toBe('unknown_person')
    })
  })

  describe('sort by year, by title and the cursor', () => {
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
  })

  // Catalog browse sorts

  // The Galeria's orders of #1543, on the fixture's 123 films: Mais antigos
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

  describe('the SQL orders of #1543', () => {
    test('Mais antigos goes from the oldest year', async () => {
      const fixture = useFixture()

      const films = await all(fixture, { sort: 'oldest' })

      expect(films).toHaveLength(123)
      // In a year, the release date orders (#1701, in its own test).
      const years = films.map((f) => f.year ?? 99999)
      expect(years).toEqual(years.toSorted((a, b) => a - b))
      expect(films[0]?.year).toBeLessThan(films.at(-1)?.year ?? 0)
    })
  })

  describe('Nota prevista, its reach', () => {
    test('without a person, the logged-in Dono', async () => {
      const fixture = useFixture()

      const page = await fixture.ok(browseCatalog({ sort: 'predicted' }))
      const rated = (await ratedBy(fixture, 'bruno')).size

      expect(page.total).toBe(123 - rated)
      expect(page.films).toHaveLength(24)
    })
  })

  describe('a title query', () => {
    test('under 2 letters is ignored', async () => {
      const fixture = useFixture()

      const page = await fixture.ok(browseCatalog({ q: ' é ' }))

      expect(page.total).toBe(123)
      expect(page.people).toBeUndefined()
    })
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

  describe('a curated list', () => {
    test('outside curated_lists.toml is invalid_usage', async () => {
      const fixture = useFixture()

      const outcome = await fixture.run(
        browseCatalog({ curatedList: 'Q9041100' }),
      )

      expect(errorOf(outcome).code).toBe('invalid_usage')
    })
  })

  describe('an award', () => {
    test('combined highlights require every award', async () => {
      const fixture = useFixture()
      const vars = await awardCatalog(fixture)
      const page = await fixture.ok(
        browseCatalog({ requiredAwards: ['Q179808', 'Q102427'] }),
        vars,
      )
      expect(page.films.map((film) => film.id)).toEqual(['tt9000102'])
    })

    test('outside awards.toml is invalid_usage', async () => {
      const fixture = useFixture()

      const outcome = await fixture.run(browseCatalog({ award: 'Q9000281' }))

      expect(errorOf(outcome).code).toBe('invalid_usage')
    })
  })
})

describe('catalog filters', () => {
  const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS } as const

  const NETFLIX = 8

  const HOURS = 'tt9000104'

  /** Every film of `request`, all pages, sorted. */
  async function all(
    fixture: Fixture,
    request: BrowseRequest = {},
    vars = {},
  ): Promise<string[]> {
    const seen: string[] = []
    let cursor: string | undefined
    for (;;) {
      const page = await fixture.ok(
        browseCatalog({ ...request, limit: 60, cursor }),
        vars,
      )
      seen.push(...page.films.map((f) => f.id))
      if (page.next === null) return seen.sort()
      cursor = page.next
    }
  }

  const without = (from: ReadonlyArray<string>, out: ReadonlyArray<string>) =>
    from.filter((id) => !out.includes(id))

  describe('exclude', () => {
    test('a streaming service takes out the film on it and keeps the ones TMDB knows nothing of', async () => {
      const fixture = useFixture()
      const everything = await all(fixture)

      const rest = await all(
        fixture,
        { exclude: { services: [NETFLIX] } },
        TMDB,
      )

      expect(rest).toEqual(without(everything, [HOURS]))
    })
  })

  describe('include', () => {
    test('with the same value included and excluded, nothing passes', async () => {
      const fixture = useFixture()

      expect(
        await all(fixture, {
          include: { genres: ['Drama'] },
          exclude: { genres: ['Drama'] },
        }),
      ).toEqual([])
    })
  })

  describe('the count', () => {
    test("is the page's total, with the same filters", async () => {
      const fixture = useFixture()
      const request: BrowseRequest = {
        include: { decades: [2010, 2020] },
        exclude: { genres: ['Drama'] },
      }

      const page = await fixture.ok(browseCatalog(request))
      const count = await fixture.ok(browseCount(request))

      expect(count).toEqual({ total: page.total })
      expect(count.total).toBeGreaterThan(0)
    })
  })

  describe('the offer types of a service filter', () => {
    test('a type outside the list fails', async () => {
      const outcome = await useFixture().run(
        browseCatalog({ services: [NETFLIX], offerTypes: ['pirate' as 'buy'] }),
        TMDB,
      )

      expect(outcome.output).toMatchObject({ error: { code: 'invalid_usage' } })
    })
  })

  describe('the year shortcuts', () => {
    test('a shortcut outside the list fails', async () => {
      const outcome = await useFixture().run(
        browseCatalog({ releaseYear: 'next' as 'this' }),
      )

      expect(outcome.output).toMatchObject({ error: { code: 'invalid_usage' } })
    })
  })

  describe('a service filter', () => {
    test('a service that is not a TMDB provider id fails', async () => {
      const fixture = useFixture()

      const outcome = await fixture.run(browseCatalog({ services: [0] }), TMDB)

      expect(outcome.exitCode).not.toBe(0)
      expect(outcome.output).toMatchObject({
        error: { code: 'invalid_usage' },
      })
    })
  })

  test('browseOptions lists the streaming services by TMDB provider id, each once', async () => {
    const options = await useFixture().ok(browseOptions)

    expect(options.services.slice(0, 3)).toEqual([
      { id: 8, name: 'Netflix' },
      { id: 119, name: 'Prime Video' },
      { id: 337, name: 'Disney+' },
    ])
    expect(new Set(options.services.map((s) => s.id)).size).toBe(
      options.services.length,
    )
  })

  describe('País and Idioma (#3372)', () => {
    const titles = async (
      fixture: Fixture,
      field: 'languages' | 'countries',
      value: string,
      side: 'include' | 'exclude' = 'include',
    ) =>
      (
        await fixture.ok(
          browseCatalog({ kind: 'all', [side]: { [field]: [value] } }),
        )
      ).films
        .map((film) => film.id)
        .sort()

    test('offers a language once, with the titles of its variants', async () => {
      const { languages } = await useVariants().ok(browseOptions)
      const english = languages.find((each) => each.id === 'Q1860')

      expect(english?.label).toBe('inglês')
      // tt9000201 has both, and counts once; tt9000302 has the variant alone.
      expect(english?.films).toBe(6)
      expect(english?.variants).toContainEqual({
        id: 'Q7976',
        label: 'inglês americano',
      })
      expect(languages.map((each) => each.id)).not.toContain('Q7976')
    })

    test('keeps galego apart from português, and leaves out what is no language or country', async () => {
      const { languages, countries } = await useVariants().ok(browseOptions)
      const ids = languages.map((each) => each.id)

      expect(ids).toEqual(expect.arrayContaining(['Q9307', 'Q5146']))
      expect(ids).not.toContain('Q252')
      expect(countries.map((each) => each.id)).not.toContain('Q46')
      expect(countries.find((each) => each.id === 'Q39')?.films).toBe(2)
      for (const { films } of [...languages, ...countries])
        expect(films).toBeGreaterThan(0)
    })

    test('finds the titles of the whole language by its name or by any variant of an old link', async () => {
      const fixture = useVariants()
      const english = await titles(fixture, 'languages', 'Q1860')

      expect(english).toContain('tt9000302')
      expect(english).toHaveLength(6)
      expect(await titles(fixture, 'languages', 'Q7976')).toEqual(english)
      expect(await titles(fixture, 'countries', 'Q80282')).toEqual([
        'tt9000101',
        'tt9000102',
      ])
      expect(
        await titles(fixture, 'languages', 'Q7976', 'exclude'),
      ).not.toContain('tt9000302')
      // Not offered, and an old link to it still finds its title.
      expect(await titles(fixture, 'languages', 'Q252')).toEqual(['tt9000101'])
    })
  })

  // Watch providers

  // Where to watch a film in Brazil (#478): TMDB's watch providers, from
  // JustWatch, grouped by kind of offer, with the TMDB watch page as the link.

  const WATCH_PROVIDERS_TMDB = {
    FILMES_TMDB_CHAVE: 'x',
    FILMES_GRAVACOES: RECORDINGS,
  }

  const NO_TMDB = { FILMES_TMDB_CHAVE: undefined }

  /** The day TMDB answered: the tests' Hoje, since nothing was cached. */
  const CHECKED = { checkedOn: '2026-11-20' }

  const WATCH_PROVIDERS_HOURS = {
    ...CHECKED,
    link: 'https://www.themoviedb.org/movie/9104-as-horas-lentas/watch?locale=BR',
    flatrate: [
      {
        id: 8,
        name: 'Netflix',
        logo: 'https://image.tmdb.org/t/p/w92/nEtFlIx9104.jpg',
      },
      {
        id: 167,
        name: 'Claro video',
        logo: 'https://image.tmdb.org/t/p/w92/mUbIpLaY9104.jpg',
      },
    ],
    free: [
      {
        id: 300,
        name: 'Pluto TV',
        logo: 'https://image.tmdb.org/t/p/w92/pLuTo9104.jpg',
      },
    ],
    ads: [],
    rent: [
      { id: 3, name: 'Google Play Filmes', logo: null },
      {
        id: 2,
        name: 'Apple TV',
        logo: 'https://image.tmdb.org/t/p/w92/aPpLe9104.jpg',
      },
    ],
    buy: [
      {
        id: 2,
        name: 'Apple TV',
        logo: 'https://image.tmdb.org/t/p/w92/aPpLe9104.jpg',
      },
    ],
  }

  describe('watchProviders, when TMDB has no answer', () => {
    test('the answer is cached for 7 days, the card’s lookup for 6 months', async () => {
      const fixture = useFixture()

      await fixture.ok(
        watchProviders({ film: 'tt9000104' }),
        WATCH_PROVIDERS_TMDB,
      )

      const expiry = Object.fromEntries(
        cacheRows(join(fixture.root, 'filmes-cache.sqlite')).map((row) => [
          row['chave'],
          row['expira_em'],
        ]),
      )
      expect(expiry).toEqual({
        'find-tt9000104-pt-BR': '2027-05-21',
        'provedores-9104-BR': '2026-11-27',
      })
    })
  })

  describe('on the Cartaz', () => {
    test('without the TMDB key, no card has it, and the Cartaz warns', async () => {
      const fixture = useFixture()
      const session = await fixture.ok(
        recommendSession({ attendees: ['dono'] }),
      )

      const out = await fixture.ok(
        billboard({ session: session.session.id }),
        NO_TMDB,
      )

      for (const film of out.billboard.films)
        expect(film).not.toHaveProperty('watchProviders')
      expect(out.warnings.some((w) => w.includes('FILMES_TMDB_CHAVE'))).toBe(
        true,
      )
    })

    test('Hoje é este carries its card’s (#482)', async () => {
      const fixture = useFixture()
      await loveHelena(fixture)
      const session = await fixture.ok(
        recommendSession({ attendees: ['dono'] }),
      )
      const id = session.session.id
      const { attendees } = await fixture.ok(billboardModel({ session: id }))
      await fixture.ok(
        confirmTonight({ session: id, film: 'tt9000104' }),
        undefined,
        { owner: attendees[0]!.slug },
      )

      const known = await fixture.ok(
        billboardModel({ session: id }),
        WATCH_PROVIDERS_TMDB,
      )
      expect(known.tonight?.watchProviders).toEqual(WATCH_PROVIDERS_HOURS)
    })
  })
})

describe('catalog predictions', () => {
  const ok = async <A>(running: Promise<Outcome<A>>): Promise<A> => {
    const outcome = await running
    if (outcome.exitCode !== 0) throw new Error(JSON.stringify(outcome))
    return outcome.output
  }

  // Catalog predicted paging

  // Paging the Galeria's Nota prevista order (#1723): the cursor is the place
  // in a total order (the safe score, then the votes, then the id), so the
  // pages never repeat nor skip a film, also when the ranking moved between
  // two pages.

  const engineOf = (fixture: Fixture) => {
    const vars = {
      ...fixture.vars,
      ...RECORDED,
      ...tasteWeights(fixture, 3, 5),
    }
    const engine = makeEngine(vars, { predictions: () => {} })
    onTestFinished(() => engine.dispose())
    return engine
  }

  const page = (engine: Engine, request: BrowseRequest) =>
    ok(engine.run(browseCatalog(request)))

  /** Every page of `request`, `limit` films at a time. */
  async function walk(engine: Engine, request: BrowseRequest, limit: number) {
    const films: BrowseFilm[] = []
    let cursor: string | undefined
    for (;;) {
      const read = await page(engine, { ...request, limit, cursor })
      films.push(...read.films)
      if (read.next === null) return films
      cursor = read.next
    }
  }

  const ids = (films: ReadonlyArray<BrowseFilm>) => films.map((f) => f.id)

  const request: BrowseRequest = {
    sort: 'predicted',
    person: 'bruno',
    seen: 'unseen',
  }

  describe('paging in Nota prevista order', () => {
    test('small pages give every film once, as one big page does', async () => {
      const engine = engineOf(useFixture())
      await ok(engine.run(computePredictions({ person: 'bruno' })))

      const whole = await walk(engine, request, 60)
      const paged = await walk(engine, request, 2)
      const { total } = await page(engine, request)

      expect(new Set(ids(paged)).size).toBe(paged.length)
      expect(ids(paged)).toEqual(ids(whole))
      expect(paged).toHaveLength(total)
    })
  })

  describe('prediction changes between pages', () => {
    test('a run that ends between two pages repeats no film', async () => {
      const engine = engineOf(useFixture())
      const computing = await page(engine, { ...request, limit: 3 })
      expect(computing.predicted).toEqual({ computing: true })

      await ok(engine.run(computePredictions({ person: 'bruno' })))
      const rest: BrowseFilm[] = []
      let cursor = computing.next ?? undefined
      while (cursor !== undefined) {
        const read = await page(engine, { ...request, limit: 3, cursor })
        rest.push(...read.films)
        cursor = read.next ?? undefined
      }
      const all = [...ids(computing.films), ...ids(rest)]

      expect(new Set(all).size).toBe(all.length)
      expect(all).toHaveLength(computing.total)
    })
  })

  // Catalog stored predictions

  // The Notas previstas stored in the cache database (#1703): computed all at
  // once for every film, kept per Pessoa by the Catálogo and a hash of her
  // Notas, and read by the Galeria's Nota prevista order, the Lançamentos and
  // the Aposta shelf. The app computes them in the admin worker; an engine
  // with no one to hand the job to computes them in the call.

  /** An engine whose stored predictions are asked of a worker that only
   * writes down who asked. */
  const withJobs = (fixture: Fixture) => {
    const asked: string[] = []
    const vars = {
      ...fixture.vars,
      ...RECORDED,
      ...tasteWeights(fixture, 3, 5),
    }
    const engine = makeEngine(vars, {
      predictions: (person) => asked.push(person),
    })
    onTestFinished(() => engine.dispose())
    return { engine, asked }
  }

  /** Every page of `request` on `engine`. */
  async function all(engine: Engine, request: BrowseRequest) {
    const films: BrowseFilm[] = []
    let cursor: string | undefined
    for (;;) {
      const page = await ok(
        engine.run(browseCatalog({ ...request, limit: 60, cursor })),
      )
      films.push(...page.films)
      if (page.next === null) return films
      cursor = page.next
    }
  }

  describe('the Nota prevista order before the first run ends', () => {
    test('shows the most voted, says it is computing and asks for the run', async () => {
      const fixture = useFixture()
      const { engine, asked } = withJobs(fixture)

      const page = await ok(
        engine.run(browseCatalog({ sort: 'predicted', person: 'bruno' })),
      )
      const votes = await fixture.ok(browseCatalog({}))

      expect(page.predicted).toEqual({ computing: true })
      expect(page.films.map((f) => f.id)).toEqual(votes.films.map((f) => f.id))
      expect(page.films.every((f) => f.predicted === undefined)).toBe(true)
      expect(asked).toEqual(['bruno'])
    })
  })

  describe('the stored set', () => {
    test('a new Nota of hers asks for another run and keeps the set in use', async () => {
      const fixture = useFixture()
      const { engine, asked } = withJobs(fixture)
      await ok(engine.run(computePredictions({ person: 'bruno' })))
      const before = await all(engine, { sort: 'predicted', person: 'bruno' })
      const rated = before.find((f) => f.predicted != null)!

      await ok(
        engine.run(
          personRate({
            person: 'bruno',
            ratings: [{ film: rated.id, rating: 8 }],
          }),
        ),
      )
      const after = await ok(
        engine.run(browseCatalog({ sort: 'predicted', person: 'bruno' })),
      )

      expect(asked).toEqual(['bruno'])
      expect(after.predicted).toEqual({ computing: false })
      // A Nota of hers is no prediction: the film she just rated is out.
      expect(after.films.some((f) => f.id === rated.id)).toBe(false)
      expect(after.films[0]?.predicted).not.toBeNull()
    })
  })

  describe('the Lançamentos and the Aposta shelf', () => {
    test('read a fresh set, and ask for no run', async () => {
      const fixture = useFixture()
      const { engine, asked } = withJobs(fixture)
      await ok(engine.run(computePredictions({ person: 'bruno' })))

      const out = await ok(
        engine.run(
          releases({
            viewer: 'bruno',
            sort: 'predicted',
            kinds: { include: ['film'] },
          }),
        ),
      )
      const shelf = await ok(engine.run(shelves({ person: 'bruno' })))

      expect(asked).toEqual([])
      // Pequenos Milagres, Deserto Branco, then the films outside the
      // Catálogo in the date order: Ventania, Guardiões, Longe Demais.
      expect(out.items.map((item) => item.tmdbId)).toEqual([
        64001, 64004, 64002, 64006, 64005,
      ])
      expect(out.items[0]?.predicted).toBeGreaterThan(8)
      // The Aposta of shelves.test.ts: Pequenos Milagres.
      expect(
        shelf.shelves.find((s) => s.key === 'bet')?.films.map((f) => f.id),
      ).toEqual(['tt9000601'])
    })
  })

  // Embeddings

  // The plot embeddings (#1412, ADR 0009): a local model writes one vector
  // per film outside the engine, `mergeEmbeddings` quantizes them to int8 per
  // dimension and pins the dump in the catalog, `update` keeps the pin and the
  // rebuild loads the `vetores_do_enredo` table. The vectors are the fixture's tiny
  // fake file (`tests/fixture/embeddings/vectors.jsonl`, 4 dimensions): no
  // model runs in the tests.

  const EMBEDDINGS_RECORDED = join(ROOT, 'tests/fixture/gravacoes')

  const VECTORS = join(ROOT, 'tests/fixture/embeddings/vectors.jsonl')

  const MODEL = 'fake/tiny-embedder'

  interface Line {
    readonly tconst: string
    readonly text_hash: string
    readonly vector: ReadonlyArray<number>
  }

  /** The fixture's fake vectors, as `embeddings run` writes them. */
  const fakeVectors = (): ReadonlyArray<Line> =>
    readFileSync(VECTORS, 'utf8')
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => JSON.parse(line) as Line)

  const vectorsOf = (lines: ReadonlyArray<Line>) =>
    lines.map((line) => ({
      tconst: line.tconst,
      textHash: line.text_hash,
      vector: line.vector,
    }))

  /** A real catalog from the recordings, in a copy, with its own manifest. */
  function useEmbeddings() {
    const fixture = useFixture()
    const recordings = join(fixture.root, 'recordings')
    cpSync(
      join(EMBEDDINGS_RECORDED, 'catalogo'),
      join(recordings, 'catalogo'),
      {
        recursive: true,
      },
    )
    const vars = {
      FILMES_CATALOGO: join(fixture.root, 'dumps'),
      FILMES_VERSOES: join(fixture.root, 'versions.json'),
      FILMES_GRAVACOES: recordings,
    }
    const merge = (model: string, lines: ReadonlyArray<Line>) =>
      fixture.ok(mergeEmbeddings({ model, vectors: vectorsOf(lines) }), vars)
    const query = async (sql: string) =>
      (await fixture.ok(consult(sql), vars)).rows
    const pins = () =>
      (
        JSON.parse(readFileSync(vars.FILMES_VERSOES, 'utf8')) as {
          dumps: Record<string, { source: string; url: string }>
        }
      ).dumps
    return { fixture, vars, merge, query, pins }
  }

  test('vectors of another size than the dump’s, for the same model, are refused', async () => {
    const run = useEmbeddings()
    await run.fixture.ok(update(), run.vars)
    const [twoDays, , matrix] = fakeVectors()
    await run.merge(MODEL, [twoDays!])

    const refused = await run.fixture.run(
      mergeEmbeddings({
        model: MODEL,
        vectors: vectorsOf([{ ...matrix!, vector: [1, 0, 0] }]),
      }),
      run.vars,
    )

    expect(refused.exitCode).toBe(2)
    expect(JSON.stringify(refused.output)).toContain('invalid_usage')
  })

  test('an update that finds the pinned dump gone from the catalog says so', async () => {
    const run = useEmbeddings()
    const gone = 'embeddings.jsonl.gz saiu do manifesto'
    const warned = async () =>
      (await run.fixture.ok(update(), run.vars)).warnings.some((warning) =>
        warning.startsWith(gone),
      )
    expect(await warned()).toBe(false)
    const { sha256 } = await run.merge(MODEL, fakeVectors())
    expect(await warned()).toBe(false)

    rmSync(join(run.vars.FILMES_CATALOGO, sha256), { recursive: true })

    expect(await warned()).toBe(true)
    expect(run.pins()['embeddings.jsonl.gz']).toBeUndefined()
  })

  test('without the dump, the rebuild goes on with no embeddings', async () => {
    const run = useEmbeddings()
    await run.fixture.ok(update(), run.vars)

    await run.fixture.ok(rebuild, run.vars)

    expect(await run.query('SELECT count(*) FROM vetores_do_enredo')).toEqual([
      [0],
    ])
  })
})

/** The film `title` names among the ones in the cinemas, checked against the
 * search that named them before (#5154): the same films, no more and no less. */
async function namedAsBefore(
  fixture: Fixture,
  vars: Parameters<Fixture['ok']>[1],
  title: string,
) {
  const [named] = await fixture.ok(filmsTitled([title]), vars)
  const search = searchCatalog({ query: title, kinds: ['film'], limit: 2 })
  const { films } = await fixture
    .ok(search, vars)
    // Too short a title is refused.
    .catch(() => ({ films: [] }))
  const [film, other] = films
  const before =
    film?.exact && !film.otherCountry && !other?.exact ? film : undefined
  expect(named?.id).toBe(before?.id)
  return named?.id
}

describe('catalog search', () => {
  // Catalog search

  // Catálogo search (#128): a name to the IDs the other operations take, for
  // any Dono, on the fixture's Catálogo.

  const errorOf = (outcome: { exitCode: number; output: unknown }) =>
    (outcome.output as { error: { code: string; message: string } }).error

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
        (
          await fixture.ok(
            searchCatalog({ query, kinds: ['film'] }),
            await vars,
          )
        ).films
    }

    test('two letters match the start of a title', async () => {
      const films = useTitledSearch()

      expect((await films('lo')).map((f) => f.title)).toEqual(['Maré Baixa'])
      expect((await films('ch')).map((f) => f.id)).not.toContain('tt9000102')
    })

    // The titles of other countries (#3816), in the fixture's
    // `titulos_de_paises.csv`.
    test('a title of another country finds the film, in any script', async () => {
      const fixture = useFixture()

      for (const query of [
        'der sandleuchtturm',
        'De',
        '砂の灯台',
        '砂の',
        'منارة الرمال',
        'МАЯК ИЗ ПЕСКА',
      ]) {
        const { films } = await fixture.ok(searchCatalog({ query }))
        const { titles } = await fixture.ok(searchTitles({ query }))
        const suggested = await fixture.ok(titleSuggestions([], query))
        const gallery = await fixture.ok(browseCatalog({ q: query }))
        const count = await fixture.ok(browseCount({ q: query }))

        for (const found of [films, titles, suggested, gallery.films])
          expect(found.map((f) => f.id)).toContain('tt9000101')
        expect(count.total).toBe(gallery.total)
      }
    })

    test('a film found by its own title comes before one found by a title of another country', async () => {
      const fixture = useFixture()
      // Cidade de Vidro has more votes than Maré Baixa, and the whole query.
      const vars = await titledCatalog(fixture, {
        files: {
          'titulos_de_paises.csv':
            'filme_id,titulo,paises\ntt9000103,Baixa,PT\ntt9000102,Baixa Mar,PT\n',
        },
      })
      const order = ['tt9000102', 'tt9000103']
      const ids = (films: ReadonlyArray<{ readonly id: string }>) =>
        films.map((f) => f.id)
      const query = 'baixa'

      const { titles } = await fixture.ok(searchTitles({ query }), vars)
      expect(
        titles.map((t) => [t.id, t.title, t.exact, t.otherCountry]),
      ).toEqual([
        ['tt9000102', 'Maré Baixa', false, undefined],
        ['tt9000103', 'Cidade de Vidro', true, true],
      ])
      expect(ids(await fixture.ok(titleSuggestions([], query), vars))).toEqual(
        order,
      )

      const all = await fixture.ok(browseCatalog({ q: query }), vars)
      expect(ids(all.films)).toEqual(order)
      const pages: string[] = []
      let cursor: string | undefined
      do {
        const page = await fixture.ok(
          browseCatalog({ q: query, limit: 1, ...(cursor && { cursor }) }),
          vars,
        )
        pages.push(...ids(page.films))
        cursor = page.next ?? undefined
      } while (cursor !== undefined && pages.length < 5)
      expect(pages).toEqual(order)

      // The words that named one film still do.
      const { request } = await fixture.ok(
        readRequest({ text: 'parecido com baixa' }),
        vars,
      )
      expect(request.similar).toEqual(['tt9000102'])
    })

    // The films in the cinemas (#5154).
    test('a whole title names its one film, and nothing when two films have it', async () => {
      const fixture = useFixture()
      const vars = await titledCatalog(fixture, {
        titles: [
          ['tt9000104', 'Duas Vezes', 'IMDb BR'],
          ['tt9000105', 'Duas Vezes', 'IMDb BR'],
          ['tt9000106', 'Os Bastidores de Ponte Aérea', 'IMDb BR'],
        ],
        files: {
          'titulos_de_paises.csv':
            'filme_id,titulo,paises\ntt9000103,Maré Baixa,PT\ntt9000101,Der Sandleuchtturm,DE\ntt9000106,Ponte Aérea,IT\n',
        },
      })
      const named = (title: string) => namedAsBefore(fixture, vars, title)

      expect(await named('O FAROL de areia!')).toBe('tt9000101')
      expect(await named('O Farol de Areia (2012)')).toBe('tt9000101')
      expect(await named('O Farol de Areia (2013)')).toBeUndefined()
      expect(await named('Farol')).toBeUndefined()
      expect(await named('A')).toBeUndefined()
      // Two films' own title, then one film's own and another's elsewhere.
      expect(await named('Duas Vezes')).toBeUndefined()
      expect(await named('Duas Vezes (2021)')).toBe('tt9000104')
      expect(await named('Maré Baixa')).toBeUndefined()
      // The other film's own title already has these words and more.
      expect(await named('Ponte Aérea')).toBe('tt9000201')
      expect(await named('Der Sandleuchtturm')).toBeUndefined()
    })

    // `Vento Alto` is one film's own title and another's elsewhere, and the
    // search refuses it unless that other one comes second by its own title.
    test.each([
      ['names its film when that one comes next', 'O Alto', 'tt9000101'],
      [
        'names none when a third is closer to it',
        'Vento Alto e Outras Histórias',
        undefined,
      ],
    ])(
      'a title that another film has elsewhere %s',
      async (_, third, expected) => {
        const fixture = useFixture()
        const vars = await titledCatalog(fixture, {
          titles: [
            ['tt9000101', 'Vento Alto', 'IMDb BR'],
            ['tt9000106', 'Os Bastidores de Vento Alto', 'IMDb BR'],
            ['tt9000105', third, 'IMDb BR'],
          ],
          files: {
            'titulos_de_paises.csv':
              'filme_id,titulo,paises\ntt9000106,Vento Alto,IT\n',
          },
        })

        expect(await namedAsBefore(fixture, vars, 'Vento Alto')).toBe(expected)
      },
    )

    test('naming the films of whole titles reads no trigram, and nothing the second time', async () => {
      const { vars } = useFixture()
      const engine = makeEngine(vars)
      onTestFinished(engine.dispose)
      const read = (title: string) => engine.run(filmsTitled([title]))
      const plans: string[] = []

      await measureQueries(
        () => read('Farol'),
        () => read('Maré Baixa'),
        (_, explain) => plans.push(...explain()),
      )
      const again = await measureQueries(
        () => read('Maré Baixa'),
        () => read('Maré Baixa'),
      )

      expect(plans.join()).not.toContain('_fts')
      expect(plans.join()).toContain('titulos_busca_por_chave')
      expect(again.filmesQueries).toBe(0)
    })

    test('other requests run while the titles of the cinemas are named', async () => {
      const { vars } = useFixture()
      const engine = makeEngine(vars)
      onTestFinished(engine.dispose)
      await engine.run(filmsTitled(['Farol']))
      const titles = Array.from({ length: 20 }, (_, i) => `Farol ${i}`)
      let turns = 0
      let naming = true
      const other = () => {
        turns += 1
        if (naming) setImmediate(other)
      }
      setImmediate(other)

      await engine.run(filmsTitled(titles))
      naming = false

      expect(turns).toBeGreaterThanOrEqual(titles.length)
    })

    test('partial matches that fill the list leave its last place to a whole title of another country', async () => {
      const fixture = useFixture()
      const { vars, partial } = await crowdedCatalog(fixture)
      const query = 'alecrim'
      const ids = (films: ReadonlyArray<{ readonly id: string }>) =>
        films.map((f) => f.id)
      const eight = [...partial.slice(0, 7), 'tt9000102']

      const { films } = await fixture.ok(searchCatalog({ query }), vars)
      const { titles } = await fixture.ok(searchTitles({ query }), vars)
      expect(ids(films)).toEqual(eight)
      expect(ids(titles)).toEqual(eight)
      expect(ids(await fixture.ok(titleSuggestions([], query), vars))).toEqual(
        eight,
      )

      // Explorar: on the first page, and on no other.
      const first = await fixture.ok(browseCatalog({ q: query }), vars)
      expect(ids(first.films)).toEqual([...partial.slice(0, 23), 'tt9000102'])
      const second = await fixture.ok(
        browseCatalog({ q: query, cursor: first.next! }),
        vars,
      )
      expect(ids(second.films)).toEqual(partial.slice(23))
      expect([second.next, first.total]).toEqual([null, 31])

      // One place goes to the film's own title, and so does a whole one.
      const one = await fixture.ok(searchTitles({ query, limit: 1 }), vars)
      expect(ids(one.titles)).toEqual([partial[0]])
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

  describe('filmCovers', () => {
    test('without the TMDB key every film has no cover, and nothing fails', async () => {
      const covers = await useFixture().ok(
        filmCovers({ films: ['tt9000104'] }),
        {
          FILMES_GRAVACOES: RECORDINGS,
        },
      )

      expect(covers).toEqual({ tt9000104: null })
    })
  })

  describe('the names and the parts of a saga (#1559)', () => {
    test('a saga that is a part of another ("X: Phase One", all its films in X) is offered once, as the whole', async () => {
      const fixture = useFixture()
      const all = await fixture.ok(sagas({ limit: 100 }))
      expect(all.sagas.map((s) => s.id)).not.toContain('Q9016506')
      // Still a saga by its id, for a link made before.
      const part = await fixture.ok(sagaFilms({ saga: 'Q9016506' }))
      expect(part.films.map((f) => f.id)).toEqual(['tt9053901', 'tt9053902'])
    })
  })

  describe('sagaFilms', () => {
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

  /** Takes every source of the Parecença but the director out of the file,
   * in place. */
  const dropSimilarity = (path: string) => {
    const db = new DatabaseSync(path)
    db.exec(
      'DELETE FROM genoma_relevancias; DELETE FROM tags_do_modelo; DELETE FROM tags_movielens; DELETE FROM vizinhos',
    )
    db.close()
  }

  // Every tag, in the groups of `config/tag_groups.toml` (#3371).
  describe('browseTags', () => {
    type Tags = Awaited<ReturnType<typeof tagsOf>>
    const tagsOf = (
      fixture: Fixture,
      request: Parameters<typeof browseTags>[0] = {},
    ) => fixture.ok(browseTags({ kind: 'all', limit: 100, ...request }))
    const offeredIn = ({ groups }: Tags) => groups.flatMap((g) => g.tags)

    test('puts each tag in its group, the most used first, and the rest in the last', async () => {
      const page = await tagsOf(useFixture())
      const groupOf = (name: string) =>
        page.groups.find((g) => g.tags.some((tag) => tag.name === name))?.title

      expect(groupOf('violence')).toBe('Temas')
      expect(groupOf('shootout')).toBe('O que acontece')
      expect(groupOf('writers')).toBe('Personagens')
      expect(page.groups.at(-1)?.title).toBe('Outras tags')
      expect(page.total).toBe(offeredIn(page).length)
      for (const { tags, total } of page.groups) {
        const films = tags.map((tag) => tag.films)
        expect(films).toEqual([...films].sort((a, b) => b - a))
        expect(total).toBe(tags.length)
      }
    })

    test('offers a tag only with the titles it leaves under the other filters', async () => {
      const fixture = useFixture()
      const all = await tagsOf(fixture)
      const some = await tagsOf(fixture, { include: { genres: ['Drama'] } })

      expect(some.total).toBeGreaterThan(0)
      expect(some.total).toBeLessThan(all.total)
      for (const { name } of offeredIn(all)) {
        const { total } = await fixture.ok(
          browseCount({
            kind: 'all',
            include: { genres: ['Drama'], tags: [name] },
          }),
        )
        const tag = offeredIn(some).find((each) => each.name === name)
        expect([name, tag?.films ?? 0]).toEqual([name, total])
      }
    })

    test('leaves the tags on out of the filters, so she can choose another', async () => {
      const fixture = useFixture()
      expect(await tagsOf(fixture, { include: { tags: ['writers'] } })).toEqual(
        await tagsOf(fixture),
      )
    })

    test('gives the first of each group, and more of the one asked', async () => {
      const fixture = useFixture()
      const { groups } = await tagsOf(fixture)
      const long = groups.find((group) => group.total > 1)!
      const first = await tagsOf(fixture, { limit: 1 })
      expect(first.groups.map((g) => [g.id, g.total, g.tags.length])).toEqual(
        groups.map((g) => [g.id, g.total, 1]),
      )
      expect((await tagsOf(fixture, { group: long.id })).groups).toEqual([long])
    })

    test('finds by name or label only the tags with a title under the other filters', async () => {
      const fixture = useFixture()
      const found = async (request: Parameters<typeof findTags>[0]) =>
        (await fixture.ok(findTags({ kind: 'all', ...request }))).map(
          (tag) => tag.name,
        )

      expect(await found({ query: 'writ' })).toContain('writers')
      expect(await found({ query: 'escritor' })).toContain('writers')
      // Found from its genre alone, as the filter finds its titles.
      expect(await found({ query: 'drama' })).toContain('Drama')
      expect(
        await found({ query: 'writ', include: { genres: ['Horror'] } }),
      ).toEqual([])
      expect(
        await found({ query: 'drama', include: { genres: ['Drama'] } }),
      ).toContain('Drama')
      // No title is left, so no tag is.
      expect(
        await found({ query: 'drama', minRating: 10, minVotes: 9_000_000 }),
      ).toEqual([])
      expect(
        await found({ query: 'writ', include: { tags: ['violence'] } }),
      ).toContain('writers')
    })

    test('refuses a limit out of range and a group outside the config', async () => {
      const fixture = useFixture()
      for (const wrong of [{ limit: 0 }, { group: 'nenhum' }])
        expect((await fixture.run(browseTags(wrong))).exitCode).toBe(2)
    })
  })

  describe('warmGallery', () => {
    test('counts the tags once after the start, and the first Explorar reads them (#3168)', async () => {
      const fixture = useFixture()
      const fresh = await fixture.ok(popularTags())
      expect(fresh.tags.length).toBeGreaterThan(0)
      await withEngine(fixture, async (engine) => {
        expect(await engine.run(warmGallery)).toMatchObject({ exitCode: 0 })

        // The same file without the tags' films: nobody asked for the tags,
        // and they still have the counts of the warm-up.
        const db = new DatabaseSync(fixture.database)
        db.exec('DELETE FROM posicoes_das_tags')
        db.close()
        expect(await engine.run(popularTags())).toEqual({
          exitCode: 0,
          output: fresh,
        })
      })
      // A fresh engine counts again, and finds none.
      expect(await fixture.ok(popularTags())).toEqual({ tags: [] })
    })
  })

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
})

describe('film page', () => {
  // #473: a Nota from her file carries the fato_id that edits it in place.
  test('a Nota written on the site, with the fato_id that edits it', async () => {
    const fixture = useFixture()
    const seen = await fixture.ok(
      personSeen({ person: 'bruno', film: 'tt9001801', rating: '6/10' }),
    )

    const page = await fixture.ok(
      filmPage({ id: 'tt9001801', viewer: 'bruno' }),
    )

    expect(page.viewer?.rating).toMatchObject({
      id: seen.seen.factId,
      value: 6,
    })
  })

  test('the Ficha técnica gives the editor, the costume designer and the production designer (#3811)', async () => {
    const fixture = useFixture()

    const [details] = await fixture.ok(filmDetails({ films: ['tt9381101'] }))

    expect(details!.crew).toMatchObject({
      editor: [{ id: 'Q9381111', name: 'Noemi Prado' }],
      costumeDesigner: [{ id: 'Q9381112', name: 'Tito Vidal' }],
      productionDesigner: [{ id: 'Q9381113', name: 'Olga Serra' }],
    })
  })

  test('an id out of the Catálogo fails unknown_target', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(
      filmDetails({ films: ['tt9055801', 'tt0000000'] }),
    )

    expect(outcome.exitCode).toBe(1)
    expect(outcome.output).toEqual({
      error: {
        code: 'unknown_target',
        message: 'tt0000000 não está no Catálogo',
      },
    })
  })

  // #3959: Portuguese and then English, never Portugal's title nor a logo in
  // no language, whatever TMDB's votes say; an SVG is asked as a PNG.
  test.each([
    ['in Portuguese', 'tt9055801', '/lOgObR.png'],
    ['in English without one', 'tt9050701', '/vIlAlOgO.png'],
  ])('the logo %s', async (_, id, file) => {
    const page = await useFixture().ok(filmPage({ id }), TMDB)
    expect(page.details.logo).toBe('https://image.tmdb.org/t/p/w500' + file)
  })

  test('no logo for a film TMDB has none of', async () => {
    const page = await useFixture().ok(filmPage({ id: 'tt9055802' }), TMDB)
    expect(page.details.logo).toBeNull()
  })

  // #1536: the person's photo and short summary from TMDB.
  const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }

  test('no person when TMDB does not know the name, nor without its key', async () => {
    const fixture = useFixture()

    const unknown = await fixture.ok(namePage({ id: 'Q9005501' }), TMDB)
    const offline = await fixture.ok(namePage({ id: 'Q9000001' }))

    expect(unknown.person).toBeNull()
    expect(unknown.attributions).toEqual([])
    expect(offline.person).toBeNull()
  })

  test('without the key, no source and a warning', async () => {
    const fixture = useFixture()

    const notes = await fixture.ok(contentNotes({ film: 'tt9000104' }), OFFLINE)

    expect(notes.source).toBeNull()
    expect(notes.line).toBeNull()
    expect(notes.warnings).toEqual([
      'Does the Dog Die sem chave de API (defina FILMES_DDD_CHAVE); as notas de conteúdo ficam sem informação',
    ])
    for (const note of notes.notes) expect(note.state).toBe('unclear')
  })

  describe('releases by Nota prevista', () => {
    test('an unknown viewer is the engine refusal', async () => {
      const outcome = await useFixture().run(
        releases({ viewer: 'ninguem' }),
        RECORDED,
      )

      expect(outcome.exitCode).toBe(1)
    })
  })

  describe('releases by popularity (#1971)', () => {
    // The fixture's lists (Today 2026-11-20): Guardiões: Hora Final, the
    // most popular, with the US date 2026-11-22 in the upcoming list and
    // the Brazilian one 2026-11-20 in `estreia-64006-BR`; Longe Demais,
    // whose list date is past the window, has only a limited BR release
    // (type 2) on 2027-02-18.
    const order = async (fixture: Fixture, sort?: 'popularity' | 'date') => {
      const out = await fixture.ok(
        releases({ kinds: { include: ['film'] }, ...(sort && { sort }) }),
        RECORDED,
      )
      return out.items.map((item) => [item.tmdbId, item.date] as const)
    }

    test('the most popular first, each with its Brazilian date', async () => {
      const fixture = useFixture()
      expect(await order(fixture)).toEqual([
        [64006, '2026-11-20'],
        [64004, '2026-12-10'],
        [64001, '2026-11-12'],
        [64002, '2026-11-19'],
        [64005, '2027-02-18'],
      ])
      expect(await order(fixture, 'popularity')).toEqual(await order(fixture))
    })

    test('the date order still holds, on the Brazilian dates', async () => {
      const fixture = useFixture()
      expect((await order(fixture, 'date')).map(([id]) => id)).toEqual([
        64001, 64002, 64006, 64004, 64005,
      ])
    })

    test('the original title only when it is other words', async () => {
      const out = await useFixture().ok(releases({}), RECORDED)
      const original = new Map(
        out.items.map((item) => [item.tmdbId, item.originalTitle]),
      )

      expect(original.get(64006)).toBe('Guardians: Final Hour')
      expect(original.get(64001)).toBe('Small Miracles')
      expect(original.get(64002)).toBeNull()
    })

    test('an unknown order is the engine refusal', async () => {
      const outcome = await useFixture().run(
        releases({ sort: 'votes' as 'date' }),
        RECORDED,
      )

      expect(outcome.exitCode).toBe(2)
    })
  })

  describe('releases filters', () => {
    const ids = (out: { items: ReadonlyArray<{ tmdbId: number }> }) =>
      out.items.map((item) => item.tmdbId)

    test('Já vi, Na minha lista and Nota prevista mínima drop the films with no IMDb id and count them', async () => {
      const fixture = useFixture()
      const vars = { ...RECORDED, ...tasteWeights(fixture, 3, 5) }
      await fixture.ok(
        recordSeenBatch({ person: 'bruno', films: [{ film: 'tt9000701' }] }),
      )
      await fixture.ok(
        watchlistAdd({ person: 'bruno', film: 'tt9000601', addedBy: 'bruno' }),
      )
      const asked = (request: Parameters<typeof releases>[0]) =>
        fixture.ok(
          releases({
            viewer: 'bruno',
            kinds: { include: ['film'] },
            ...request,
          }),
          vars,
        )

      const seen = await asked({ seen: 'seen' })
      // Ventania has no IMDb id on TMDB and stays outside the Catálogo;
      // Guardiões and Longe Demais joined it when the list was read (#2459).
      expect([ids(seen), seen.outside]).toEqual([[64004], 1])
      expect(ids(await asked({ seen: 'unseen' }))).toEqual([
        64006, 64001, 64005,
      ])
      expect(ids(await asked({ onWatchlist: true }))).toEqual([64001])
      const high = await asked({ minPredicted: 8 })
      expect([ids(high), high.outside]).toEqual([[64001], 1])
    })

    test('a child keeps to the Catálogo films her age allows, as on the home (#2716)', async () => {
      const fixture = useFixture()
      // Guardiões joins the Catálogo with its ClassInd 12 (#2459); the
      // other films have no rating, which is out for a child (#1957), and
      // Ventania is outside the Catálogo.
      const kinds = { include: ['film'] } as const
      expect(ids(await fixture.ok(releases({ kinds }), RECORDED))).toEqual([
        64006, 64004, 64001, 64002, 64005,
      ])
      const allowed = async (maxAgeRating: '12' | '10') =>
        ids(await fixture.ok(releases({ maxAgeRating, kinds }), RECORDED))
      expect(await allowed('12')).toEqual([64006])
      expect(await allowed('10')).toEqual([])
      const refused = await fixture.run(
        releases({ maxAgeRating: '13' as '12' }),
        RECORDED,
      )
      expect(refused.exitCode).toBe(2)
    })
  })

  // Viewings

  // Assistidas and Reprises (ticket #609, map #586): the Já vistos with a
  // real watch date, one per Pessoa, film and day, read through `consult`
  // from the `assistidas` view.

  const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

  const TMDB_ON: Vars = {
    FILMES_TMDB_CHAVE: 'chave-de-teste',
    FILMES_GRAVACOES: RECORDINGS,
  }

  const viewings = async (fixture: Fixture, person: string) =>
    (
      await fixture.ok(
        consult(
          `SELECT coalesce(f.titulo, a.filme_id), a.data, a.reprise
         FROM assistidas a LEFT JOIN filmes f ON f.id = a.filme_id
         WHERE a.pessoa = '${person}' ORDER BY a.data, a.filme_id`,
        ),
      )
    ).rows

  const DIARY_HEADER =
    'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n'

  /** Olga's export: a diary with Watched Dates, a Rewatch=Yes line, the same
   * film twice on a day, and films only in watched.csv. */
  const olgaExport = () =>
    zipOf([
      [
        'watched.csv',
        'Date,Name,Year,Letterboxd URI\n' +
          '2024-01-10,O Farol de Areia,2012,https://boxd.it/w1\n' +
          '2024-03-12,Cidade de Vidro,2019,https://boxd.it/w2\n',
      ],
      [
        'diary.csv',
        DIARY_HEADER +
          '2024-01-11,O Farol de Areia,2012,https://boxd.it/d1,4.5,,,2024-01-10\n' +
          '2024-03-06,O Farol de Areia,2012,https://boxd.it/d2,,,,2024-03-05\n' +
          '2024-02-12,Maré Baixa,2015,https://boxd.it/d3,2,Yes,,2024-02-11\n' +
          '2024-04-13,Rio Abaixo,2014,https://boxd.it/d4,,,,2024-04-13\n' +
          '2024-04-14,Rio Abaixo,2014,https://boxd.it/d5,4,,,2024-04-13\n',
      ],
    ])

  describe('assistidas', () => {
    test('the Letterboxd diary gives one Assistida per film and day; watched.csv gives none', async () => {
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

      expect(await viewings(fixture, 'olga')).toEqual([
        ['O Farol de Areia', '2024-01-10', 0],
        // Rewatch=Yes, the first viewing she logged of it.
        ['Maré Baixa', '2024-02-11', 1],
        // An earlier Assistida of the same film.
        ['O Farol de Areia', '2024-03-05', 1],
        // Two diary lines on the same day.
        ['Rio Abaixo', '2024-04-13', 0],
      ])
    })

    test("a Session's Filme escolhido is an Assistida on the Session's date", async () => {
      const fixture = useFixture()
      const { session } = await fixture.ok(
        recommendSession({ attendees: ['dono', 'teo'] }),
        { FILMES_HOJE: '2026-11-20' },
      )
      await fixture.ok(
        recordFeedback({ session: session.id, film: 'tt9000302' }),
        { FILMES_HOJE: '2026-11-21' },
      )

      for (const person of ['bruno', 'teo'])
        expect(await viewings(fixture, person)).toContainEqual([
          'Vento Norte',
          '2026-11-20',
          0,
        ])
    })
  })
})

/** TMDB with the recorded show, whose extras come only once `answered` is. */
const slowShowExtras = (tconst: string, answered: Promise<void>) =>
  (async (input: string | URL | Request) => {
    const { pathname, searchParams } = new URL(
      input instanceof Request ? input.url : input,
    )
    const wide = searchParams.has('append_to_response')
    if (wide) await answered
    const key = pathname.includes('/find/')
      ? `find-${tconst}-pt-BR`
      : wide && 'extras-tv-9501'
    return key
      ? new Response(readFileSync(join(RECORDINGS, 'tmdb', `${key}.json`)))
      : new Response('', { status: 404 })
  }) as typeof fetch

/** A clock on which the page's own patience runs out at once; a request's,
 * never. */
const impatientClock = () =>
  Object.create(Effect.runSync(Effect.service(Clock.Clock)), {
    sleep: {
      value: (time: Duration.Duration) =>
        Duration.toSeconds(time) < 5 ? Effect.void : Effect.never,
    },
  }) as Clock.Clock

describe('a Série de TV with TMDB (#3178)', () => {
  const VILA = 'tt9050701'
  const NINA = 'https://image.tmdb.org/t/p/w185/nInAtElEs.jpg'
  const WIDE = 'https://image.tmdb.org/t/p/w1280/vIlAfUnDo.jpg'

  test('its page has the cast with photo and character, and the wide image', async () => {
    const fixture = useFixture()

    const page = await fixture.ok(filmPage({ id: VILA }), RECORDED)

    expect(page.details.cast).toEqual([
      {
        id: 'Q9050902',
        name: 'Nina Teles',
        photo: NINA,
        character: 'Dra. Alice',
      },
      {
        id: 'tmdb-person-77012',
        name: 'Otávio Reis',
        photo: null,
        character: 'Seu Dário',
      },
    ])
    expect(page.details.backdrop).toBe(WIDE)
    expect(page.details.attributions).toEqual([TMDB_ATTRIBUTION])
    const cached = cacheRows(join(fixture.root, 'filmes-cache.sqlite'))
    expect(cached.map((row) => row['chave'])).toContain('extras-tv-9501')
  })

  test.each([
    ['no key', { ...RECORDED, FILMES_TMDB_CHAVE: undefined }, VILA],
    ['no answer', RECORDED, 'tt9050702'],
  ])('with %s it keeps the cast of the Catálogo', async (_, vars, id) => {
    const page = await useFixture().ok(filmPage({ id }), vars)

    expect(page.details.cast.length).toBeGreaterThan(0)
    for (const member of page.details.cast)
      expect(member).toMatchObject({ photo: null, character: null })
    expect(page.details.backdrop).toBeNull()
  })

  test('a slow answer does not hold the page, and the next one has it', async () => {
    const slow = Promise.withResolvers<void>()
    const engine = makeEngine({ ...useFixture().vars, FILMES_TMDB_CHAVE: 'x' })
    onTestFinished(() => engine.dispose())
    const read = async (clock?: Clock.Clock) => {
      const asked = filmPage({ id: VILA }).pipe(
        Effect.provideService(Fetch, slowShowExtras(VILA, slow.promise)),
      )
      const outcome = await engine.run(
        clock ? Effect.provideService(asked, Clock.Clock, clock) : asked,
      )
      if (outcome.exitCode !== 0) throw new Error(outcome.output.error.message)
      return outcome.output.details
    }

    const first = await read(impatientClock())
    expect(first.backdrop).toBeNull()
    expect(first.cast.map((member) => member.name)).toEqual(['Nina Teles'])

    slow.resolve()
    await expect.poll(async () => (await read()).backdrop).toBe(WIDE)
  })
})

test("a film's trailer and Ficha are asked of TMDB together", async () => {
  const FILM = 'tt9000101'
  const held = Promise.withResolvers<void>()
  const asked: string[] = []
  const tmdb = (async (input: string | URL | Request) => {
    const { pathname } = new URL(input instanceof Request ? input.url : input)
    asked.push(pathname.replace('/3/', ''))
    if (pathname.includes('/find/'))
      return Response.json({
        movie_results: [{ id: 64001, title: 'Filme', overview: 'Sinopse.' }],
      })
    await held.promise
    return Response.json(
      pathname.endsWith('/videos')
        ? {
            results: [
              {
                key: 'tRaIlErPtBr',
                type: 'Trailer',
                iso_639_1: 'pt',
                iso_3166_1: 'BR',
                site: 'YouTube',
                official: true,
              },
            ],
          }
        : { id: 64001, backdrop_path: '/fundo.jpg' },
    )
  }) as typeof fetch
  const engine = makeEngine({ ...useFixture().vars, FILMES_TMDB_CHAVE: 'x' })
  onTestFinished(() => engine.dispose())

  const reading = engine.run(
    filmPage({ id: FILM }).pipe(Effect.provideService(Fetch, tmdb)),
  )
  // Neither has an answer yet, and TMDB is asked once which film it is.
  await expect
    .poll(() => asked.toSorted())
    .toEqual([`find/${FILM}`, 'movie/64001', 'movie/64001/videos'])
  held.resolve()

  const outcome = await reading
  if (outcome.exitCode !== 0) throw new Error(outcome.output.error.message)
  expect(outcome.output).toMatchObject({
    trailer: 'https://www.youtube.com/watch?v=tRaIlErPtBr',
    synopsis: 'Sinopse.',
    synopsisLanguage: 'pt',
    attributions: [TMDB_ATTRIBUTION],
  })
})

describe('two reads that need to know which title it is on TMDB', () => {
  const FILM = 'tt9000101'

  /** The page and where to watch it, read at once; each /find is answered by
   * `find`, once both reads had the time to ask. */
  const readTogether = async (
    fixture: Fixture,
    find: (nth: number) => Response,
  ) => {
    let finds = 0
    const held = Promise.withResolvers<void>()
    const tmdb = (async (input: string | URL | Request) => {
      const { pathname } = new URL(input instanceof Request ? input.url : input)
      if (!pathname.includes('/find/'))
        return Response.json(
          pathname.endsWith('/watch/providers')
            ? { results: { BR: { flatrate: [{ provider_name: 'Serviço' }] } } }
            : { id: 64001 },
        )
      finds += 1
      const nth = finds
      await held.promise
      return find(nth)
    }) as typeof fetch
    const engine = makeEngine({ ...fixture.vars, FILMES_TMDB_CHAVE: 'x' })
    onTestFinished(() => engine.dispose())
    const read = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
      Effect.provideService(effect, Fetch, tmdb)
    const both = Promise.all([
      engine.run(read(filmPage({ id: FILM }))),
      engine.run(read(watchProviders({ film: FILM }))),
    ])
    await expect.poll(() => finds).toBeGreaterThan(0)
    await new Promise((resolve) => setTimeout(resolve, 300))
    held.resolve()
    const [page, watch] = await both
    if (page.exitCode !== 0 || watch.exitCode !== 0)
      throw new Error('a read failed')
    return { finds, page: page.output, watch: watch.output }
  }

  const known = () =>
    Response.json({
      movie_results: [{ id: 64001, title: 'Filme', overview: 'Sinopse.' }],
    })

  test('ask it once', async () => {
    const { finds, page, watch } = await readTogether(useFixture(), known)
    expect(finds).toBe(1)
    expect(page.synopsis).toBe('Sinopse.')
    expect(watch.watchProviders).not.toBeNull()
  })

  test('the one that waited asks for itself when the first had no answer', async () => {
    const { finds, page, watch } = await readTogether(useFixture(), (nth) =>
      nth === 1 ? new Response(null, { status: 401 }) : known(),
    )
    expect(finds).toBe(2)
    expect([page.synopsis === null, watch.watchProviders === null]).toEqual(
      expect.arrayContaining([true, false]),
    )
  })
})

describe('the critics on the page of a title (#5580)', () => {
  const FILM = 'tt9000103'
  const SCORES = [
    { source: 'Metacritic', score: 81, text: 'nota 81 no Metacritic' },
  ]

  /** One engine over an OMDb that answers when the test says. */
  const pagesOf = (fixture: Fixture) => {
    const slow = Promise.withResolvers<void>()
    const asked: string[] = []
    const omdb = (async (input: string | URL | Request) => {
      const { searchParams } = new URL(
        input instanceof Request ? input.url : input,
      )
      asked.push(searchParams.get('i') ?? '')
      await slow.promise
      return Response.json({ Response: 'True', Metascore: '81' })
    }) as typeof fetch
    const engine = makeEngine({ ...fixture.vars, FILMES_OMDB_CHAVE: 'x' })
    onTestFinished(() => engine.dispose())
    const read = async (viewer?: string, clock?: Clock.Clock) => {
      const page = withWarnings(filmPage({ id: FILM, viewer })).pipe(
        Effect.provideService(Fetch, omdb),
      )
      const outcome = await engine.run(
        clock ? Effect.provideService(page, Clock.Clock, clock) : page,
        viewer === undefined ? {} : { owner: viewer },
      )
      if (outcome.exitCode !== 0) throw new Error(outcome.output.error.message)
      const { value, warnings } = outcome.output
      return {
        critics: value.critics,
        aboutOmdb: warnings.filter((warning) => warning.includes('OMDb')),
      }
    }
    return { asked, answer: slow.resolve, read }
  }

  test('a slow OMDb does not hold her page, and the next one has the score', async () => {
    const { asked, answer, read } = pagesOf(useFixture())

    expect(await read('bruno', impatientClock())).toEqual({
      critics: [],
      aboutOmdb: [],
    })
    await expect.poll(() => asked).toEqual([FILM])

    answer()
    await expect.poll(async () => (await read()).critics).toEqual(SCORES)
    expect((await read('bruno')).critics).toEqual(SCORES)
    expect(asked).toEqual([FILM])
  })

  test('a page with no viewer never asks OMDb, and shows a score once it is kept', async () => {
    const { asked, answer, read } = pagesOf(useFixture())
    answer()

    expect(await read()).toEqual({ critics: [], aboutOmdb: [] })
    expect(asked).toEqual([])

    expect((await read('bruno')).critics).toEqual(SCORES)
    expect((await read()).critics).toEqual(SCORES)
    expect(asked).toEqual([FILM])
  })
})

describe('tmdb', () => {
  // Tmdb collection

  const FIRST = 'tt9055801'

  const SECOND = 'tt9055802'

  const NAME = 'Fichas - Coleção'

  const COLLECTION =
    'filme_id,colecao_id,nome,fonte,data\n' +
    `${SECOND},9055700,${NAME},TMDB,2026-11-20\n` +
    `${FIRST},9055700,${NAME},TMDB,2026-11-20\n`

  const CATALOG = join(ROOT, 'tests/fixture/catalogo')

  const catalogFile = (file: string) =>
    readFileSync(join(CATALOG, file), 'utf8')

  test("the TMDB collection lists its films in release order, the page's own marked (#4535)", async () => {
    const fixture = useFixture()
    const vars = await titledCatalog(fixture, {
      files: {
        'filmes.csv':
          catalogFile('filmes.csv') +
          'tt9055803,Ficha Nova,2020,90,500,,film,\n',
        'estreias.csv':
          catalogFile('estreias.csv') +
          'tt9055801,2020-12-01\ntt9055803,2020-05-01\n',
        'colecoes_tmdb.csv':
          COLLECTION + 'tt9055803,9055700,Fichas - Coleção,TMDB,2026-11-20\n',
      },
    })

    const page = await fixture.ok(filmPage({ id: 'tt9055802' }), vars)

    expect(page).toMatchObject({
      series: [],
      tmdbCollection: {
        name: 'Fichas - Coleção',
        films: [
          { id: 'tt9055802', title: 'Ficha Vazia', year: 2020, current: true },
          { id: 'tt9055803', title: 'Ficha Nova', year: 2020, current: false },
          {
            id: 'tt9055801',
            title: 'Ficha Completa',
            year: 2019,
            current: false,
          },
        ],
      },
      attributions: [TMDB_ATTRIBUTION],
    })
  })

  const recommendSecond = async (
    fixture: Fixture,
    vars: Vars,
    seriesOrder?: 'off',
  ) => {
    const out = await fixture.ok(
      recommend({ attendees: ['bruno'], since: 2020, count: 100, seriesOrder }),
      vars,
    )
    return out.films.find((film) => film.id === SECOND)
  }

  const setChoices = (fixture: Fixture, vars: Vars, series?: number) =>
    fixture.ok(
      choiceSettingsSet({
        person: 'bruno',
        settings: {
          film: { min_votes: 500 },
          ...(series === undefined ? {} : { links: { series } }),
        },
      }),
      vars,
    )

  test('a Nota lends strong Evidence to another film of the TMDB collection', async () => {
    const fixture = useFixture()
    const vars = await titledCatalog(fixture, {
      files: { 'colecoes_tmdb.csv': COLLECTION },
    })
    await setChoices(fixture, vars)
    await fixture.ok(
      personSeen({ person: 'bruno', film: FIRST, rating: '9/10' }),
      vars,
    )

    const sequel = await recommendSecond(fixture, vars)

    expect(sequel?.evidence.bruno ?? []).toContainEqual(
      expect.objectContaining({
        text: `deu 9 de 10 a Ficha Completa (2019), da mesma coleção ${NAME}`,
        strength: 'strong',
        kind: 'rating',
      }),
    )
    expect(sequel?.evidence.bruno ?? []).toContainEqual(
      expect.objectContaining({
        text: `da coleção ${NAME}, como 1 filme a que deu nota alta: Ficha Completa (2019)`,
        source: 'TMDB',
        kind: 'metadata',
      }),
    )
    expect(filmReason(sequel?.evidence ?? {})).toEqual({
      kind: 'entity',
      name: NAME,
      people: ['bruno'],
    })

    await setChoices(fixture, vars, 0)
    const after = await recommendSecond(fixture, vars)
    expect(after).toMatchObject({ id: SECOND })
    expect(
      after?.evidence.bruno?.filter((line) => line.text.includes('coleção')) ??
        [],
    ).toEqual([])
  })

  // Tag labels

  // `config/tag_labels.toml` (#560): the pt-BR label of each Tag Genome tag a
  // screen may show, or `hidden` for a tag that says nothing about the film.

  const errorOf = async (fixture: Fixture) => {
    const outcome = await fixture.run(tagLabels)
    if (outcome.exitCode === 0) throw new Error('expected an error')
    return outcome.output.error
  }

  describe('tag labels', () => {
    test('the committed file has lower-case keys and one of label or hidden', async () => {
      const { labels, hidden } = await useFixture().ok(tagLabels)

      for (const tag of [...labels.keys(), ...hidden])
        expect(tag).toBe(tag.toLowerCase())
      for (const tag of hidden) expect(labels.has(tag)).toBe(false)
    })

    test.each([
      ['both', 'label = "bom"\nhidden = true'],
      ['neither', ''],
      ['hidden = false', 'hidden = false'],
    ])('an entry with %s is invalid_config', async (_, body) => {
      const fixture = useFixture()
      writeFileSync(
        join(fixture.config, 'tag_labels.toml'),
        `[good]\n${body}\n`,
      )

      expect(await errorOf(fixture)).toEqual({
        code: 'invalid_config',
        message: expect.stringContaining('"good"'),
      })
    })
  })

  const tmdbRecommendationsReviews = (out: Recommendation, title: string) =>
    (film(out, title).evidence.bruno ?? []).filter((e) => e.kind === 'review')

  describe('TMDB recommendation fallback', () => {
    test('a recent film without MovieLens neighbours gives a weak Evidence', async () => {
      const fixture = useFixture()
      await fixture.ok(
        personRate({
          person: 'bruno',
          ratings: [{ film: 'tt9000104', rating: 9 }],
        }),
      )

      const out = await engineRecommendation(fixture, {
        attendees: ['bruno'],
        count: 50,
      })
      const [e] = tmdbRecommendationsReviews(out, 'Obra-Prima')

      expect([e?.text, e?.strength, e?.kind, e?.source, e?.date]).toEqual([
        'deu 9 de 10 a As Horas Lentas (2021); o TMDB recomenda este a quem viu As Horas Lentas (2021)',
        'weak',
        'review',
        'TMDB',
        '2026-12-10',
      ])
      expect(e?.contribution).toBe(0.3)
    })
  })
})

test('catalog suggestions rank both kinds by best name, then votes adjusted for age and id', async () => {
  const f = useFixture()
  await titledCatalog(f, {
    originals: { tt9050703: 'The Body' },
    titles: [
      ['tt9000101', 'The Body Guard', 'imdb'],
      ['tt9000102', 'See The Body', 'imdb'],
      ['tt9050701', 'Breathe Body', 'imdb'],
      ['tt9006701', 'The Body', 'imdb'],
      ['tt9005604', 'The Body', 'imdb'],
      ['tt9000302', 'The Body', 'imdb'],
      ['tt9000601', 'The Body', 'imdb'],
      ['tt9000103', 'Another The Body', 'imdb'],
      ['tt9000104', 'Another The Body', 'imdb'],
    ],
  })
  const hits = await f.ok(titleSuggestions([], 'the body'))
  expect(hits.map((hit) => hit.id)).toEqual([
    'tt9000601', // 80k votes in 2019 beat 7k in 2020.
    'tt9000302', // Five years let 7k votes beat 9k in 2015.
    'tt9050703',
    'tt9005604',
    'tt9006701',
    'tt9000101',
    'tt9000103',
    'tt9000104',
  ])
  expect(hits[2]).toMatchObject({
    kind: 'show',
    title: 'Estação Norte',
    originalTitle: 'The Body',
  })
})
