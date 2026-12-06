// The Stremio add-on's catalogs (#698): "Recomendados pra você" (her "Para
// você" Prateleira), "Sessão de hoje" (the open Session she is in) and
// "Minha lista" (her watchlist), each film with the Cartaz's title and
// poster. Teo's watchlist comes from a Letterboxd import, as in
// shelves.test.ts.

import { describe, expect, test } from 'vite-plus/test'
import {
  importLetterboxd,
  recordFeedback,
  recommendSession,
  shelves,
  stremioCatalog,
  stremioConnect,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'
import { RECORDINGS } from '../sources/support.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }
const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }

const catalog = async (
  fixture: Fixture,
  token: string,
  key: 'recommended' | 'session' | 'watchlist',
) => (await fixture.ok(stremioCatalog({ token, catalog: key }), TMDB)).films

const connect = async (fixture: Fixture, person: string) =>
  (await fixture.ok(stremioConnect({ person }))).token

describe('Stremio catalogs', () => {
  test('Recomendados pra você is her Para você shelf', async () => {
    const fixture = useFixture()
    const token = await connect(fixture, 'teo')
    const forYou = (await fixture.ok(shelves({ person: 'teo' }))).shelves.find(
      (s) => s.key === 'for_you',
    )!

    const films = await catalog(fixture, token, 'recommended')

    expect(films.map((f) => f.id)).toEqual(forYou.films.map((f) => f.id))
    expect(films.length).toBeGreaterThan(0)
  })

  test('a film TMDB knows has its poster and Portuguese title; the others the Catálogo title', async () => {
    const fixture = useFixture()
    const token = await connect(fixture, 'teo')

    const films = await catalog(fixture, token, 'recommended')

    const milagres = films.find((f) => f.id === 'tt9000601')
    expect(milagres).toEqual({
      id: 'tt9000601',
      title: 'Pequenos Milagres',
      year: expect.any(Number),
      poster: 'https://image.tmdb.org/t/p/w185/pEqUeNoSmIlAgReS9601.jpg',
    })
    expect(films.some((f) => f.poster === null)).toBe(true)
  })

  test('Minha lista is her watchlist, without what she has seen', async () => {
    const fixture = useFixture()
    const token = await connect(fixture, 'teo')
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
        author: AUTHOR,
      }),
    )
    const bruno = await connect(fixture, 'bruno')

    expect(
      (await catalog(fixture, token, 'watchlist')).map((f) => f.id),
    ).toEqual(['tt9000301'])
    expect(await catalog(fixture, bruno, 'watchlist')).toEqual([])
  })

  test('Sessão de hoje is the open Session she is in, and empty once told', async () => {
    const fixture = useFixture()
    const token = await connect(fixture, 'teo')
    const rosa = await connect(fixture, 'rosa')
    expect(await catalog(fixture, token, 'session')).toEqual([])
    const out = await fixture.ok(
      recommendSession({ attendees: ['dono', 'teo'], count: 3 }),
    )

    const films = await catalog(fixture, token, 'session')

    expect(films.map((f) => f.id)).toEqual(out.films.map((f) => f.id))
    // Rosa is not in it.
    expect(await catalog(fixture, rosa, 'session')).toEqual([])
    await fixture.ok(
      recordFeedback({ session: out.session.id, film: out.films[0]!.id }),
    )
    expect(await catalog(fixture, token, 'session')).toEqual([])
  })

  test('an unknown token is unknown_target', async () => {
    const fixture = useFixture()

    const out = await fixture.run(
      stremioCatalog({ token: 'nope', catalog: 'watchlist' }),
    )

    expect(out.output).toMatchObject({ error: { code: 'unknown_target' } })
  })
})
