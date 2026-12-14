import { describe, expect, test } from 'vite-plus/test'
import {
  personDelete,
  personCreate,
  personSeen,
  personView,
  recommend,
  stremioAnswer,
  stremioConnect,
  stremioDisconnect,
  stremioOpened,
  stremioOwner,
  stremioQuestions,
  stremioStatus,
  confirmTonight,
  importLetterboxd,
  recordFeedback,
  recommendSession,
  shelves,
  stremioCatalog,
  stremioCatalogs,
  type StremioCatalogKey,
  type Vars,
} from '../../src/index.ts'
import { FIXTURE_TODAY, useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'
import { weightsWith } from '../recommendation/support.ts'
import { RECORDINGS } from '../sources/support.ts'

// Stremio

// The Stremio add-on (#698): a personal, revocable link per Pessoa whose
// token filmes-dados keeps only as a hash, and the "abriu no Stremio"
// marks that become a next-day question. Teo has no Nota (the fixture's
// LEIAME), so nothing he has seen gets in the way.

const MILAGRES = 'tt9000601'
const CASA = 'tt9000602'

const dayAfter = (days: number) =>
  new Date(Date.parse(FIXTURE_TODAY) + days * 86_400_000)
    .toISOString()
    .slice(0, 10)

/** Vars of an engine whose Hoje is `days` after the fixture's. */
const on = (days: number) => ({ FILMES_HOJE: dayAfter(days) })

const connect = async (fixture: Fixture, person = 'teo') =>
  (await fixture.ok(stremioConnect({ person }))).token

const questions = async (fixture: Fixture, days: number, person = 'teo') =>
  (await fixture.ok(stremioQuestions({ person }), on(days))).questions

describe('Stremio link', () => {
  test('connect gives a token whose hash alone is stored', async () => {
    const fixture = useFixture()

    const token = await connect(fixture)

    const file = fixture.docs.read('stremio/teo.json')
    expect(token).toMatch(/^[\w-]{43}$/)
    expect(file).not.toContain(token)
    expect(await fixture.ok(stremioOwner(token))).toBe('teo')
    expect(await fixture.ok(stremioStatus({ person: 'teo' }))).toEqual({
      person: 'teo',
      connected: true,
      since: FIXTURE_TODAY,
    })
  })

  test('a new link replaces the old one, which stops working', async () => {
    const fixture = useFixture()
    const old = await connect(fixture)

    const fresh = await connect(fixture)

    expect(await fixture.ok(stremioOwner(fresh))).toBe('teo')
    expect((await fixture.run(stremioOwner(old))).output).toMatchObject({
      error: { code: 'unknown_target' },
    })
  })

  test('disconnecting stops the link and keeps the questions', async () => {
    const fixture = useFixture()
    const token = await connect(fixture)
    await fixture.ok(stremioOpened({ token, film: MILAGRES }))

    await fixture.ok(stremioDisconnect({ person: 'teo' }))

    expect((await fixture.run(stremioOwner(token))).output).toMatchObject({
      error: { code: 'unknown_target' },
    })
    expect((await fixture.ok(stremioStatus({ person: 'teo' }))).connected).toBe(
      false,
    )
    expect((await questions(fixture, 1)).map((q) => q.film)).toEqual([MILAGRES])
  })

  test('disconnecting with no marks leaves no file', async () => {
    const fixture = useFixture()
    await connect(fixture)

    await fixture.ok(stremioDisconnect({ person: 'teo' }))

    expect(fixture.docs.exists('stremio/teo.json')).toBe(false)
    expect(await fixture.ok(stremioStatus({ person: 'teo' }))).toEqual({
      person: 'teo',
      connected: false,
      since: null,
    })
  })

  test('a file in the folder that is not a link is skipped', async () => {
    const fixture = useFixture()
    const token = await connect(fixture)
    fixture.docs.write('stremio/README.md', 'not a link\n')

    expect(await fixture.ok(stremioOwner(token))).toBe('teo')
  })

  test('each Pessoa has her own link', async () => {
    const fixture = useFixture()
    const teo = await connect(fixture, 'teo')
    const iara = await connect(fixture, 'iara')

    expect(await fixture.ok(stremioOwner(teo))).toBe('teo')
    expect(await fixture.ok(stremioOwner(iara))).toBe('iara')
  })

  test('a Pessoa taken out takes her link with her', async () => {
    const fixture = useFixture()
    await fixture.ok(personCreate({ name: 'Zeca', aliases: [], owner: false }))
    const token = await connect(fixture, 'zeca')

    await fixture.ok(personDelete({ person: 'zeca' }))

    expect((await fixture.run(stremioOwner(token))).output).toMatchObject({
      error: { code: 'unknown_target' },
    })
  })
})

describe('Abriu no Stremio', () => {
  test('the next day, opening a film is a question; the same day it is not', async () => {
    const fixture = useFixture()
    const token = await connect(fixture)

    const opened = await fixture.ok(stremioOpened({ token, film: MILAGRES }))

    expect(opened).toEqual({ person: 'teo', recorded: true })
    expect(await questions(fixture, 0)).toEqual([])
    expect(await questions(fixture, 1)).toEqual([
      {
        film: MILAGRES,
        title: 'Pequenos Milagres',
        year: expect.any(Number),
        date: FIXTURE_TODAY,
      },
    ])
  })

  test('the mark is no Fato: it changes neither her page nor her Recomendação', async () => {
    const fixture = useFixture()
    const token = await connect(fixture)
    const before = await fixture.ok(recommend({ attendees: ['teo'] }))
    const page = await fixture.ok(personView('teo'))

    await fixture.ok(stremioOpened({ token, film: MILAGRES }))

    expect(await fixture.ok(recommend({ attendees: ['teo'] }))).toEqual(before)
    expect(await fixture.ok(personView('teo'))).toEqual(page)
  })

  test('opened again within 7 days, no second mark nor question', async () => {
    const fixture = useFixture()
    const token = await connect(fixture)
    await fixture.ok(stremioOpened({ token, film: MILAGRES }))
    await fixture.ok(stremioAnswer({ person: 'teo', film: MILAGRES }), on(1))

    const again = await fixture.ok(
      stremioOpened({ token, film: MILAGRES }),
      on(6),
    )
    const later = await fixture.ok(
      stremioOpened({ token, film: MILAGRES }),
      on(7),
    )

    expect(again.recorded).toBe(false)
    expect(await questions(fixture, 7)).toEqual([])
    expect(later.recorded).toBe(true)
    expect((await questions(fixture, 8)).map((q) => q.date)).toEqual([
      dayAfter(7),
    ])
  })

  test('a film outside the Catálogo, or not a film id, leaves no mark', async () => {
    const fixture = useFixture()
    const token = await connect(fixture)

    const outside = await fixture.ok(
      stremioOpened({ token, film: 'tt0000001' }),
    )
    const episode = await fixture.ok(
      stremioOpened({ token, film: `${MILAGRES}:1:2` }),
    )

    expect([outside.recorded, episode.recorded]).toEqual([false, false])
    expect(await questions(fixture, 1)).toEqual([])
  })

  test('an unknown token is unknown_target', async () => {
    const fixture = useFixture()

    const out = await fixture.run(
      stremioOpened({ token: 'nope', film: MILAGRES }),
    )

    expect(out.output).toMatchObject({ error: { code: 'unknown_target' } })
  })

  test('a Já visto from the day she opened it on closes the question silently', async () => {
    const fixture = useFixture()
    const token = await connect(fixture)
    await fixture.ok(stremioOpened({ token, film: MILAGRES }))
    await fixture.ok(stremioOpened({ token, film: CASA }))

    // As the Trakt import brings it: a Já visto dated the day she watched.
    await fixture.ok(
      personSeen({
        person: 'teo',
        film: MILAGRES,
        date: FIXTURE_TODAY,
        source: 'Trakt de Teo',
      }),
    )
    // An older Já visto of the other film does not answer this viewing.
    await fixture.ok(
      personSeen({ person: 'teo', film: CASA, date: dayAfter(-30) }),
    )

    expect((await questions(fixture, 1)).map((q) => q.film)).toEqual([CASA])
  })

  test('the questions last 7 days, the latest first', async () => {
    const fixture = useFixture()
    const token = await connect(fixture)
    await fixture.ok(stremioOpened({ token, film: MILAGRES }))
    await fixture.ok(stremioOpened({ token, film: CASA }), on(2))

    expect((await questions(fixture, 3)).map((q) => q.film)).toEqual([
      CASA,
      MILAGRES,
    ])
    expect((await questions(fixture, 8)).map((q) => q.film)).toEqual([CASA])
    expect(await questions(fixture, 10)).toEqual([])
  })
})

describe('Pergunta do Stremio', () => {
  test('a Nota records the Já visto on the day she opened it, Fonte Stremio', async () => {
    const fixture = useFixture()
    const token = await connect(fixture)
    await fixture.ok(stremioOpened({ token, film: MILAGRES }))

    const out = await fixture.ok(
      stremioAnswer({ person: 'teo', film: MILAGRES, rating: 8 }),
      on(1),
    )

    expect(out).toEqual({ person: 'teo', film: MILAGRES, seen: true })
    expect(await questions(fixture, 1)).toEqual([])
    const seen = (await fixture.ok(personView('teo'))).seen
    expect(seen).toContainEqual(
      expect.objectContaining({
        film: MILAGRES,
        date: FIXTURE_TODAY,
        source: 'Stremio',
        rating: 4,
      }),
    )
  })

  test('answering one question leaves the others open', async () => {
    const fixture = useFixture()
    const token = await connect(fixture)
    await fixture.ok(stremioOpened({ token, film: MILAGRES }))
    await fixture.ok(stremioOpened({ token, film: CASA }))

    await fixture.ok(stremioAnswer({ person: 'teo', film: MILAGRES }), on(1))

    expect((await questions(fixture, 1)).map((q) => q.film)).toEqual([CASA])
  })

  test('a Nota she already recorded the same way is not recorded twice', async () => {
    const fixture = useFixture()
    const token = await connect(fixture)
    await fixture.ok(stremioOpened({ token, film: MILAGRES }))
    await fixture.ok(
      personSeen({
        person: 'teo',
        film: MILAGRES,
        rating: '8/10',
        date: FIXTURE_TODAY,
        source: 'Stremio',
      }),
    )
    const page = await fixture.ok(personView('teo'))

    const out = await fixture.ok(
      stremioAnswer({ person: 'teo', film: MILAGRES, rating: 8 }),
      on(1),
    )

    expect(out.seen).toBe(true)
    expect(await fixture.ok(personView('teo'))).toEqual(page)
  })

  test('"não vi" closes the question and records nothing', async () => {
    const fixture = useFixture()
    const token = await connect(fixture)
    await fixture.ok(stremioOpened({ token, film: MILAGRES }))
    const page = await fixture.ok(personView('teo'))

    const out = await fixture.ok(
      stremioAnswer({ person: 'teo', film: MILAGRES }),
      on(1),
    )

    expect(out.seen).toBe(false)
    expect(await questions(fixture, 2)).toEqual([])
    expect(await fixture.ok(personView('teo'), on(1))).toEqual(page)
  })

  test('no open question, or a Nota off the scale, is refused', async () => {
    const fixture = useFixture()
    const token = await connect(fixture)
    await fixture.ok(stremioOpened({ token, film: MILAGRES }))

    const sameDay = await fixture.run(
      stremioAnswer({ person: 'teo', film: MILAGRES, rating: 8 }),
    )
    const offScale = await fixture.run(
      stremioAnswer({ person: 'teo', film: MILAGRES, rating: 11 }),
      on(1),
    )

    expect(sameDay.output).toMatchObject({
      error: { code: 'unknown_target' },
    })
    expect(offScale.exitCode).not.toBe(0)
  })
})

// Catalogs

// The Stremio add-on's catalogs (#698): "Recomendados pra você" (her "Para
// você" Prateleira), "Sessão de hoje" (the open Session she is in, its Hoje
// é este first), one per Prateleira by Clima and the Aposta (#1008), and
// "Minha lista" (her watchlist), each film with the Cartaz's title and
// poster. Teo's watchlist comes from a Letterboxd import, as in
// shelves.test.ts.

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

const catalogsConnect = async (fixture: Fixture, person: string) =>
  (await fixture.ok(stremioConnect({ person }))).token

describe('Stremio catalogs', () => {
  test('Recomendados pra você is her Para você shelf', async () => {
    const fixture = useFixture()
    const token = await catalogsConnect(fixture, 'teo')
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
    const token = await catalogsConnect(fixture, 'bruno')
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
    const token = await catalogsConnect(fixture, 'bruno')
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
    const token = await catalogsConnect(fixture, 'bruno')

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
    const token = await catalogsConnect(fixture, 'teo')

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
    const token = await catalogsConnect(fixture, 'teo')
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
    const bruno = await catalogsConnect(fixture, 'bruno')

    expect(
      (await catalog(fixture, token, 'watchlist')).map((f) => f.id),
    ).toEqual(['tt9000301'])
    expect(await catalog(fixture, bruno, 'watchlist')).toEqual([])
  })

  test('Sessão de hoje is the open Session she is in, and empty once told', async () => {
    const fixture = useFixture()
    const token = await catalogsConnect(fixture, 'teo')
    const rosa = await catalogsConnect(fixture, 'rosa')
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
    const token = await catalogsConnect(fixture, 'teo')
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
    const token = await catalogsConnect(fixture, 'teo')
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
