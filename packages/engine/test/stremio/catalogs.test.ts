// The Stremio add-on's catalogs (#698): "Recomendados pra você" (her "Para
// você" Prateleira), "Sessão de hoje" (the open Session she is in, its Hoje
// é este first), one per Prateleira by Clima and the Aposta (#1008), and
// "Minha lista" (her watchlist), each film with the Cartaz's title and
// poster. Teo's watchlist comes from a Letterboxd import, as in
// shelves.test.ts.

import { describe, expect, test } from 'vite-plus/test'
import {
  confirmTonight,
  importLetterboxd,
  recordFeedback,
  recommendSession,
  shelves,
  stremioCatalog,
  stremioCatalogs,
  stremioConnect,
  type StremioCatalogKey,
  type Vars,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'
import { weightsWith } from '../recommendation/support.ts'
import { RECORDINGS } from '../sources/support.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }
const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }

const catalog = async (
  fixture: Fixture,
  token: string,
  key: StremioCatalogKey,
  vars: Vars = {},
) =>
  (
    await fixture.ok(stremioCatalog({ token, catalog: key }), {
      ...TMDB,
      ...vars,
    })
  ).films

// Bruno's taste neighbours on, as in shelves.test.ts: he has an Aposta shelf.
const withBets = (fixture: Fixture) =>
  weightsWith(fixture, 'k = 50\nmin_shared = 10', 'k = 3\nmin_shared = 5')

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

  test('one catalog per Clima shelf, by place, and the Aposta shelf', async () => {
    const fixture = useFixture()
    const vars = withBets(fixture)
    const token = await connect(fixture, 'bruno')
    const all = (await fixture.ok(shelves({ person: 'bruno' }), vars)).shelves
    const moods = all.filter((s) => s.key === 'mood')
    const bet = all.find((s) => s.key === 'bet')!
    expect(moods.length).toBeGreaterThan(0)

    for (const [i, shelf] of moods.entries())
      expect(
        (await catalog(fixture, token, `mood-${i + 1}`, vars)).map((f) => f.id),
      ).toEqual(shelf.films.map((f) => f.id))
    expect(
      (await catalog(fixture, token, 'bet', vars)).map((f) => f.id),
    ).toEqual(bet.films.map((f) => f.id))
    // A place past her Clima shelves has no film.
    expect(
      await catalog(fixture, token, `mood-${moods.length + 1}`, vars),
    ).toEqual([])
  })

  test('her manifest names the Clima shelves she has today, and the Aposta', async () => {
    const fixture = useFixture()
    const vars = withBets(fixture)
    const token = await connect(fixture, 'bruno')
    const all = (await fixture.ok(shelves({ person: 'bruno' }), vars)).shelves

    const out = await fixture.ok(stremioCatalogs({ token }), vars)

    expect(out.person).toBe('bruno')
    expect(out.catalogs).toEqual([
      { id: 'recommended', name: 'Recomendados pra você' },
      { id: 'session', name: 'Sessão de hoje' },
      ...all
        .filter((s) => s.key === 'mood')
        .map((s, i) => ({ id: `mood-${i + 1}`, name: s.title })),
      { id: 'bet', name: 'Aposta' },
      { id: 'watchlist', name: 'Minha lista' },
    ])
  })

  test('without an Aposta shelf, the manifest has no Aposta catalog', async () => {
    const fixture = useFixture()
    const token = await connect(fixture, 'bruno')

    const out = await fixture.ok(stremioCatalogs({ token }))

    expect(out.catalogs.map((c) => c.id)).not.toContain('bet')
    expect(await catalog(fixture, token, 'bet')).toEqual([])
  })

  test('an unknown token has no manifest', async () => {
    const fixture = useFixture()

    const out = await fixture.run(stremioCatalogs({ token: 'nope' }))

    expect(out.output).toMatchObject({ error: { code: 'unknown_target' } })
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

  test('the confirmed Hoje é este comes first in Sessão de hoje', async () => {
    const fixture = useFixture()
    const token = await connect(fixture, 'teo')
    const out = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'teo'], count: 3 }),
    )
    const last = out.films.at(-1)!

    await fixture.ok(
      confirmTonight({ session: out.session.id, film: last.id }),
      {},
      { owner: 'bruno' },
    )
    const films = await catalog(fixture, token, 'session')

    expect(films.map((f) => f.id)).toEqual([
      last.id,
      ...out.films.slice(0, -1).map((f) => f.id),
    ])
  })

  test('a Hoje é este the list lost since still comes first', async () => {
    const fixture = useFixture()
    const token = await connect(fixture, 'teo')
    const out = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'teo'], count: 3 }),
    )
    const tonight = out.films[0]!
    await fixture.ok(
      confirmTonight({ session: out.session.id, film: tonight.id }),
      {},
      { owner: 'bruno' },
    )
    const redone = await fixture.ok(
      recommendSession({
        session: out.session.id,
        attendees: ['bruno', 'teo'],
        swap: [tonight.id],
      }),
    )
    expect(redone.films.map((f) => f.id)).not.toContain(tonight.id)

    const films = await catalog(fixture, token, 'session')

    expect(films[0]).toMatchObject({ id: tonight.id, year: tonight.year })
    expect(films.slice(1).map((f) => f.id)).toEqual(
      redone.films.map((f) => f.id),
    )
  })

  test('an unknown token is unknown_target', async () => {
    const fixture = useFixture()

    const out = await fixture.run(
      stremioCatalog({ token: 'nope', catalog: 'watchlist' }),
    )

    expect(out.output).toMatchObject({ error: { code: 'unknown_target' } })
  })
})
