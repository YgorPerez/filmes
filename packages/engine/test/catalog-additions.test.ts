import { describe, expect, onTestFinished, test } from 'vite-plus/test'
import { Effect } from 'effect'
import {
  browseCatalog,
  childBirthYearSet,
  pairTv,
  tvShelves,
  tvTitles,
  DataStore,
  ENGINE_AUTHOR,
  consult,
  contentNotes,
  filmPage,
  filmCard,
  filmDetails,
  watchProviders,
  history,
  rebuild,
  recommend,
  filmsTitled,
  makeEngine,
  refreshReleases,
  searchCatalog,
  personRate,
  personSeen,
  releases,
  watchlistAdd,
} from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'
import { RECORDED } from './sources/support.ts'

// The Lançamentos with a tconst join the Catálogo when the list is read
// (#2459, spec #2457). The fixture's lists (Today 2026-11-20) have five
// films in the window: Pequenos Milagres and Deserto Branco are in the
// Catálogo; Guardiões: Hora Final (64006, tt9200601) and Longe Demais
// (64005, tt9200602) have an IMDb id on TMDB and are not; Ventania (64002)
// has none.

const GUARDIOES = 'tt9200601'
const LONGE_DEMAIS = 'tt9200602'

const additions = Effect.flatMap(DataStore, (store) => store.catalogAdditions)

const filmIds = async (fixture: Fixture) =>
  new Map(
    (
      await fixture.ok(releases({ kinds: { include: ['film'] } }), RECORDED)
    ).items.map((item) => [item.tmdbId, item.filmId]),
  )

describe('a Lançamento joins the Catálogo', () => {
  test('every Lançamento with an IMDb id has its filmId; one without stays null', async () => {
    const fixture = useFixture()

    expect(Object.fromEntries(await filmIds(fixture))).toEqual({
      64001: 'tt9000601',
      64004: 'tt9000701',
      64006: GUARDIOES,
      64005: LONGE_DEMAIS,
      64002: null,
    })
  })

  test('the page, card and Ficha fill the minimal row from TMDB', async () => {
    const fixture = useFixture()
    await filmIds(fixture)
    const film = GUARDIOES
    const synopsis =
      'Os últimos guardiões de uma cidade em ruínas têm uma hora para salvá-la.'
    const card = await fixture.ok(filmCard({ film }), RECORDED)
    expect(card).toMatchObject({
      title: 'Guardiões: Hora Final',
      synopsis,
      runtime: 131,
      directors: ['Dana Whitfield'],
      poster: expect.stringContaining('/gUaRdIoEs64006.jpg'),
    })
    const [details] = await fixture.ok(filmDetails({ films: [film] }), RECORDED)
    expect(details).toMatchObject({
      runtime: '2h11',
      countries: [{ name: 'Estados Unidos' }],
      originalLanguages: [{ name: 'inglês' }],
      crew: { director: [{ id: null, name: 'Dana Whitfield' }], writer: [] },
      cast: [{ name: 'Lia Cruz', photo: expect.stringContaining('/lia.jpg') }],
      ageRating: '12',
      backdrop: expect.stringContaining('/final.jpg'),
      // Its answer is from before TMDB gave logos.
      logo: null,
      tags: [],
      studios: [],
    })
    const page = await fixture.ok(
      filmPage({ id: film, viewer: 'bruno' }),
      RECORDED,
    )
    expect(page).toMatchObject({
      details,
      synopsis,
      runtime: 131,
      duration: '2h11',
      genres: ['Ficção científica'],
      trailer: expect.stringContaining('Final64006x'),
      imdbRating: null,
      votes: 0,
      writers: [],
      viewer: { lines: [] },
    })
    expect(await fixture.ok(watchProviders({ film }), RECORDED)).toMatchObject({
      watchProviders: { flatrate: [{ name: 'Netflix' }] },
    })
    expect(await fixture.ok(filmPage({ id: film }), RECORDED)).toMatchObject({
      viewer: null,
      synopsis,
    })
  })

  test('OMDb and Does the Dog Die know the new film by its tconst', async () => {
    const fixture = useFixture()
    await filmIds(fixture)
    const page = await fixture.ok(
      filmPage({ id: GUARDIOES, viewer: 'bruno' }),
      RECORDED,
    )
    expect(page.critics).toEqual([
      {
        source: 'Rotten Tomatoes',
        score: 93,
        text: '93% no Rotten Tomatoes',
      },
    ])
    const notes = await fixture.ok(contentNotes({ film: GUARDIOES }), RECORDED)
    expect(notes.notes).toContainEqual(
      expect.objectContaining({ label: 'sustos', no: 4 }),
    )
  })

  test('the films go on the durable list once, with the day they joined', async () => {
    const fixture = useFixture()
    await filmIds(fixture)
    await fixture.ok(releases({}), { ...RECORDED, FILMES_HOJE: '2026-11-21' })

    const films = (await fixture.ok(additions)).filter(
      (title) => title.kind === 'film',
    )
    expect(films).toEqual([
      {
        tconst: GUARDIOES,
        kind: 'film',
        tmdbId: 64006,
        addedOn: '2026-11-20',
        title: 'Guardiões: Hora Final',
        originalTitle: 'Guardians: Final Hour',
        year: 2026,
        poster: expect.stringContaining('/gUaRdIoEs64006.jpg'),
      },
      {
        tconst: LONGE_DEMAIS,
        kind: 'film',
        tmdbId: 64005,
        addedOn: '2026-11-20',
        title: 'Longe Demais',
        originalTitle: 'Too Far Gone',
        year: 2027,
        poster: expect.stringContaining('/lOnGe64005.jpg'),
      },
    ])
  })

  test('a Título acrescentado takes Já vi, a Nota and the Watchlist, and is in her Histórico', async () => {
    const fixture = useFixture()
    await filmIds(fixture)
    await fixture.ok(personSeen({ person: 'bruno', film: GUARDIOES }))
    await fixture.ok(
      personRate({
        person: 'bruno',
        ratings: [{ film: GUARDIOES, rating: 8 }],
      }),
    )
    await fixture.ok(
      watchlistAdd({ person: 'bruno', film: LONGE_DEMAIS, addedBy: 'bruno' }),
    )

    const page = await fixture.ok(history({ person: 'bruno', viewer: 'bruno' }))
    expect(
      page.items
        .filter((item) => item.film === GUARDIOES)
        .map((item) => [item.title, item.year, item.rating]),
    ).toEqual([['Guardiões: Hora Final', 2026, 8]])
    const listed = await fixture.ok(
      browseCatalog({ person: 'bruno', onWatchlist: true }),
    )
    expect(listed.films.map((film) => film.id)).toContain(LONGE_DEMAIS)
  })

  test('a title of the cinemas names it as soon as it joins (#5154)', async () => {
    const { vars } = useFixture()
    const engine = makeEngine({ ...vars, ...RECORDED })
    onTestFinished(engine.dispose)
    const named = () => engine.run(filmsTitled(['Guardiões: Hora Final']))
    expect((await named()).output).toEqual([null])

    await engine.run(refreshReleases)

    expect((await named()).output).toMatchObject([{ id: GUARDIOES }])
  })

  test('the Galeria and the search find it; the Recomendação does not take it as a Candidato', async () => {
    const fixture = useFixture()
    await filmIds(fixture)

    const gallery = await fixture.ok(browseCatalog({ q: 'guardioes' }))
    expect(gallery.films.map((film) => film.id)).toEqual([GUARDIOES])
    const found = await fixture.ok(
      searchCatalog({ query: 'Guardians: Final Hour', kinds: ['film'] }),
    )
    expect(found.films.map((film) => [film.id, film.brTitle])).toEqual([
      [GUARDIOES, 'Guardiões: Hora Final'],
    ])
    const recommended = await fixture.ok(
      recommend({ attendees: ['dono'], count: 500 }),
    )
    expect(recommended.films.length).toBeGreaterThan(0)
    expect(
      recommended.films.filter((film) =>
        [GUARDIOES, LONGE_DEMAIS].includes(film.id),
      ),
    ).toEqual([])
  })
})

describe('a rebuild keeps the Títulos acrescentados (#2460)', () => {
  /** Joins both films and gives Guardiões Bruno's Já vi and Nota and Longe
   * Demais his Watchlist. */
  const joinAndMark = async (fixture: Fixture) => {
    await filmIds(fixture)
    await fixture.ok(personSeen({ person: 'bruno', film: GUARDIOES }))
    await fixture.ok(
      personRate({
        person: 'bruno',
        ratings: [{ film: GUARDIOES, rating: 8 }],
      }),
    )
    await fixture.ok(
      watchlistAdd({ person: 'bruno', film: LONGE_DEMAIS, addedBy: 'bruno' }),
    )
  }

  test('a new rebuild keeps the films, their marks, the Galeria and the search', async () => {
    const fixture = useFixture()
    await joinAndMark(fixture)

    await fixture.ok(rebuild, RECORDED)

    const page = await fixture.ok(history({ person: 'bruno', viewer: 'bruno' }))
    expect(
      page.items
        .filter((item) => item.film === GUARDIOES)
        .map((item) => [item.title, item.year, item.rating]),
    ).toEqual([['Guardiões: Hora Final', 2026, 8]])
    const listed = await fixture.ok(
      browseCatalog({ person: 'bruno', onWatchlist: true }),
    )
    expect(listed.films.map((film) => film.id)).toContain(LONGE_DEMAIS)
    const gallery = await fixture.ok(browseCatalog({ q: 'longe demais' }))
    expect(gallery.films.map((film) => film.id)).toEqual([LONGE_DEMAIS])
    const found = await fixture.ok(
      searchCatalog({ query: 'Guardians: Final Hour', kinds: ['film'] }),
    )
    expect(found.films.map((film) => [film.id, film.brTitle])).toEqual([
      [GUARDIOES, 'Guardiões: Hora Final'],
    ])
  })

  test("the films' Fatos keep their fato_id from one rebuild to the next", async () => {
    const fixture = useFixture()
    await joinAndMark(fixture)
    const facts = async () =>
      (
        await fixture.ok(
          consult(
            `SELECT 'notas', fato_id FROM notas WHERE filme_id IN ('${GUARDIOES}', '${LONGE_DEMAIS}')
             UNION ALL SELECT 'watchlist', fato_id FROM watchlist WHERE filme_id IN ('${GUARDIOES}', '${LONGE_DEMAIS}')
             UNION ALL SELECT 'ja_visto', fato_id FROM ja_visto WHERE filme_id IN ('${GUARDIOES}', '${LONGE_DEMAIS}')
             ORDER BY 1, 2`,
          ),
        )
      ).rows

    const written = await facts()
    await fixture.ok(rebuild, RECORDED)
    const rebuilt = await facts()
    await fixture.ok(rebuild, RECORDED)

    expect(written.map(([table]) => table)).toEqual([
      'ja_visto',
      'notas',
      'watchlist',
    ])
    expect(rebuilt).toEqual(written)
    expect(await facts()).toEqual(written)
  })

  test('with TMDB out, a rebuild still keeps the films, with the titles, year and poster they joined with', async () => {
    const fixture = useFixture()
    await joinAndMark(fixture)

    await fixture.ok(rebuild)

    const page = await fixture.ok(filmPage({ id: LONGE_DEMAIS }))
    expect([page.id, page.title, page.year]).toEqual([
      LONGE_DEMAIS,
      'Longe Demais',
      2027,
    ])
    const found = await fixture.ok(
      searchCatalog({ query: 'Guardians: Final Hour', kinds: ['film'] }),
    )
    expect(found.films.map((film) => [film.id, film.brTitle])).toEqual([
      [GUARDIOES, 'Guardiões: Hora Final'],
    ])
    const card = await fixture.ok(filmCard({ film: GUARDIOES }))
    expect(card.poster).toEqual(expect.stringContaining('/gUaRdIoEs64006.jpg'))
  })

  test('past its release window, the film is still in the Catálogo and its page answers', async () => {
    const fixture = useFixture()
    await joinAndMark(fixture)
    const later = { ...RECORDED, FILMES_HOJE: '2027-08-01' }

    await fixture.ok(rebuild, later)

    const page = await fixture.ok(filmPage({ id: LONGE_DEMAIS }), later)
    expect([page.id, page.title]).toEqual([LONGE_DEMAIS, 'Longe Demais'])
    const gallery = await fixture.ok(browseCatalog({ q: 'guardioes' }), later)
    expect(gallery.films.map((film) => film.id)).toEqual([GUARDIOES])
  })
})

describe('a deploy keeps the films added since the last rebuild (story 28)', () => {
  test('a film on the list that the swapped-in database lacks is back, with its page, search and age rating', async () => {
    const fixture = useFixture()
    // What a deploy's snapshot misses: the list has the film, the served
    // database does not.
    await fixture.ok(
      Effect.flatMap(DataStore, (store) =>
        store.transactionFiles(
          { author: ENGINE_AUTHOR, message: 'catalog add' },
          () =>
            store.addToCatalog([
              {
                tconst: GUARDIOES,
                kind: 'film',
                tmdbId: 64006,
                addedOn: '2026-11-20',
                title: 'Guardiões: Hora Final',
                originalTitle: 'Guardians: Final Hour',
                year: 2026,
                poster: null,
              },
            ]),
        ),
      ),
    )

    const page = await fixture.ok(filmPage({ id: GUARDIOES }), RECORDED)
    expect([page.id, page.title]).toEqual([GUARDIOES, 'Guardiões: Hora Final'])
    const found = await fixture.ok(
      searchCatalog({ query: 'Guardians: Final Hour', kinds: ['film'] }),
    )
    expect(found.films.map((film) => film.id)).toEqual([GUARDIOES])
    expect(
      (
        await fixture.ok(
          consult(
            `SELECT idade, data FROM faixas_etarias WHERE filme_id = '${GUARDIOES}'`,
          ),
        )
      ).rows,
    ).toEqual([[12, '2026-11-20']])
  })
})

// A child profile sees a Título acrescentado once TMDB gives its BR rating
// (#2496), as for any film: Guardiões is ClassInd 12 in TMDB's recorded
// release dates, Longe Demais has no certification. Teo is 12 on the
// fixture's day, Iara 9 (L).
const CASA = 'casa-do-bruno'
const AS_BRUNO = { owner: 'bruno' }

/** A TV of Bruno's Casa, with Teo at 12 and Iara at 9. */
const childTv = async (fixture: Fixture) => {
  const { deviceToken } = await fixture.ok(pairTv(CASA), undefined, AS_BRUNO)
  for (const [person, birthYear] of [
    ['teo', 2013],
    ['iara', 2016],
  ] as const)
    await fixture.ok(
      childBirthYearSet({ person, birthYear }),
      undefined,
      AS_BRUNO,
    )
  return deviceToken
}

/** Her home `lancamentos` row and the titles she may open. */
const seenBy = async (fixture: Fixture, token: string, person: string) => {
  const { shelves } = await fixture.ok(tvShelves(token, person), RECORDED)
  const row = shelves.find((shelf) => shelf.slug === 'lancamentos')
  return {
    row: (row?.films ?? []).map((film) => film.id),
    titles: await fixture.ok(
      tvTitles(token, person, [GUARDIOES, LONGE_DEMAIS]),
    ),
  }
}

describe('a child profile and the Títulos acrescentados (#2496)', () => {
  test('her rows and titles keep an added film her age allows, and only that', async () => {
    const fixture = useFixture()
    const token = await childTv(fixture)

    const teo = await seenBy(fixture, token, 'teo')
    expect(teo.row).toContain(GUARDIOES)
    expect(teo.row).not.toContain(LONGE_DEMAIS)
    expect(teo.titles).toEqual([GUARDIOES])
    const iara = await seenBy(fixture, token, 'iara')
    expect(iara.row).not.toContain(GUARDIOES)
    expect(iara.titles).toEqual([])
  })

  test('a rebuild from the same DataStore keeps the rating', async () => {
    const fixture = useFixture()
    const token = await childTv(fixture)
    await filmIds(fixture)
    const ratings = async () =>
      (
        await fixture.ok(
          consult(
            `SELECT fato_id, filme_id, idade, data FROM faixas_etarias
             WHERE filme_id IN ('${GUARDIOES}', '${LONGE_DEMAIS}')`,
          ),
        )
      ).rows
    const joined = await ratings()

    await fixture.ok(rebuild, RECORDED)

    expect(joined).toEqual([[expect.any(String), GUARDIOES, 12, '2026-11-20']])
    expect(await ratings()).toEqual(joined)
    expect(
      await fixture.ok(tvTitles(token, 'teo', [GUARDIOES, LONGE_DEMAIS])),
    ).toEqual([GUARDIOES])
    expect(await fixture.ok(tvTitles(token, 'iara', [GUARDIOES]))).toEqual([])
  })
})
