// Where to watch a film in Brazil (#478): TMDB's watch providers, from
// JustWatch, grouped by kind of offer, with the TMDB watch page as the link.
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  billboard,
  billboardModel,
  confirmTonight,
  JUSTWATCH_ATTRIBUTION,
  recommendSession,
  TMDB_ATTRIBUTION,
  watchProviders,
} from '../src/index.ts'
import { useFixture } from './fixture.ts'
import { cacheRows, RECORDINGS } from './sources/support.ts'

const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }
const NO_TMDB = { FILMES_TMDB_CHAVE: undefined }

/** The day TMDB answered: the tests' Hoje, since nothing was cached. */
const CHECKED = { checkedOn: '2026-11-20' }

const NOTHING = {
  ...CHECKED,
  flatrate: [],
  free: [],
  ads: [],
  rent: [],
  buy: [],
}

const HOURS = {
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

describe('watchProviders, for one film', () => {
  test('the Brazilian offers grouped by kind, in TMDB’s display order, with the watch page', async () => {
    const fixture = useFixture()

    const out = await fixture.ok(watchProviders({ film: 'tt9000104' }), TMDB)

    expect(out).toEqual({
      film: 'tt9000104',
      watchProviders: HOURS,
      attributions: [TMDB_ATTRIBUTION, JUSTWATCH_ATTRIBUTION],
      warnings: [],
    })
  })

  test('a film TMDB has with no entry for Brazil is an explicit empty value', async () => {
    const fixture = useFixture()

    const salt = await fixture.ok(watchProviders({ film: 'tt9000105' }), TMDB)
    const premiere = await fixture.ok(
      watchProviders({ film: 'tt9000203' }),
      TMDB,
    )

    for (const out of [salt, premiere]) {
      expect(out.watchProviders).toEqual({ link: null, ...NOTHING })
      expect(out.attributions).toEqual([
        TMDB_ATTRIBUTION,
        JUSTWATCH_ATTRIBUTION,
      ])
    }
  })

  test('a Série de TV asks TMDB by its /tv/ id, not its /movie/ one', async () => {
    const out = await useFixture().ok(
      watchProviders({ film: 'tt9050701' }),
      TMDB,
    )

    expect(out.watchProviders).toEqual({
      ...NOTHING,
      link: 'https://www.themoviedb.org/tv/9501-vila-serena/watch?locale=BR',
      flatrate: [
        {
          id: 307,
          name: 'Globoplay',
          logo: 'https://image.tmdb.org/t/p/w92/gLoBoPlAy9501.jpg',
        },
      ],
    })
  })

})

describe('watchProviders, when TMDB has no answer', () => {
  test('a film TMDB does not know has no value, not an empty one', async () => {
    const fixture = useFixture()

    const out = await fixture.ok(watchProviders({ film: 'tt9000102' }), TMDB)

    expect(out.watchProviders).toBeNull()
    expect(out.attributions).toEqual([])
  })

  test('without the TMDB key, no value and a warning', async () => {
    const fixture = useFixture()

    const out = await fixture.ok(watchProviders({ film: 'tt9000104' }), NO_TMDB)

    expect(out.watchProviders).toBeNull()
    expect(out.warnings).toHaveLength(1)
    expect(out.warnings[0]).toContain('FILMES_TMDB_CHAVE')
  })

  test('the answer is cached for 7 days, the card’s lookup for 6 months', async () => {
    const fixture = useFixture()

    await fixture.ok(watchProviders({ film: 'tt9000104' }), TMDB)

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

  test('a film out of the Catálogo is unknown_target', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(
      watchProviders({ film: 'tt0000000' }),
      TMDB,
    )

    expect(outcome.exitCode).toBe(1)
    expect(outcome.output).toMatchObject({ error: { code: 'unknown_target' } })
  })
})

describe('on the Cartaz', () => {
  test('each card TMDB knows carries where to watch it; the others none', async () => {
    const fixture = useFixture()
    // Sal e Ferrugem (tt9000105) is among Bruno's first seven (#997).
    const session = await fixture.ok(
      recommendSession({ attendees: ['dono'], count: 7 }),
    )

    const out = await fixture.ok(
      billboard({ session: session.session.id }),
      TMDB,
    )

    const card = (id: string) => out.billboard.films.find((f) => f.id === id)!
    expect(card('tt9000104').watchProviders).toEqual(HOURS)
    expect(card('tt9000105').watchProviders).toEqual({ link: null, ...NOTHING })
    const unknown = out.billboard.films.filter(
      (f) => !['tt9000104', 'tt9000105', 'tt9000203'].includes(f.id),
    )
    expect(unknown.length).toBeGreaterThan(0)
    for (const film of unknown)
      expect(film).not.toHaveProperty('watchProviders')
    expect(out.warnings).toEqual([])
  })

  test('without the TMDB key, no card has it, and the Cartaz warns', async () => {
    const fixture = useFixture()
    const session = await fixture.ok(recommendSession({ attendees: ['dono'] }))

    const out = await fixture.ok(
      billboard({ session: session.session.id }),
      NO_TMDB,
    )

    for (const film of out.billboard.films)
      expect(film).not.toHaveProperty('watchProviders')
    expect(out.warnings.some((w) => w.includes('FILMES_TMDB_CHAVE'))).toBe(true)
  })

  test('Hoje é este carries its card’s (#482)', async () => {
    const fixture = useFixture()
    const session = await fixture.ok(recommendSession({ attendees: ['dono'] }))
    const id = session.session.id
    const { attendees } = await fixture.ok(billboardModel({ session: id }))
    await fixture.ok(
      confirmTonight({ session: id, film: 'tt9000104' }),
      undefined,
      { owner: attendees[0]!.slug },
    )

    const known = await fixture.ok(billboardModel({ session: id }), TMDB)
    expect(known.tonight?.watchProviders).toEqual(HOURS)
  })
})
