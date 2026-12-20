import { describe, expect, test } from 'vite-plus/test'
import { Effect } from 'effect'
import {
  browseCatalog,
  DataStore,
  history,
  recommend,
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
    (await fixture.ok(releases({}), RECORDED)).items.map((item) => [
      item.tmdbId,
      item.filmId,
    ]),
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

  test('the films go on the durable list once, with the day they joined', async () => {
    const fixture = useFixture()
    await filmIds(fixture)
    await fixture.ok(releases({}), { ...RECORDED, FILMES_HOJE: '2026-11-21' })

    expect(await fixture.ok(additions)).toEqual([
      { tconst: GUARDIOES, tmdbId: 64006, addedOn: '2026-11-20' },
      { tconst: LONGE_DEMAIS, tmdbId: 64005, addedOn: '2026-11-20' },
    ])
  })

  test('a Filme acrescentado takes Já vi, a Nota and the Watchlist, and is in her Histórico', async () => {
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
