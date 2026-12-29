import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  TITAN,
  TITAN_SEASONS,
  useAnime,
} from '../../../packages/engine/test/anime-shows.ts'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  test,
  vi,
} from 'vite-plus/test'
import { makeEngine, refreshReleases, type Engine } from '@filmes/engine'
import { suiteFixture } from '../../../packages/engine/test/fixture.ts'
import {
  RECORDINGS,
  recordFailure,
} from '../../../packages/engine/test/sources/support'
import * as engines from './engine'
import type { ReleasesSearch } from '#/content/paths'
import { releasesPage } from '#/content/gallery'
import { releaseCalendar, type ReleasesPage } from './open-releases'

// The Lançamentos for a visitor (#2062, map #2059): Nos cinemas and Chegando by popularity or by date, with no Nota
// prevista and nothing of a Pessoa; a Dono's page as before. Through the engine over the fixture and its TMDB
// recordings (Today 2026-11-20), as the app reads it (`releasesPage`).

const appReleases = (viewer: string, search: ReleasesSearch) =>
  releasesPage({ person: viewer }, search)
const appVisitorReleases = (search: ReleasesSearch) =>
  releasesPage(null, search)

const fixture = suiteFixture((copy) => copy)
let engine: Engine
beforeAll(async () => {
  engine = makeEngine({
    ...fixture().vars,
    FILMES_TMDB_CHAVE: 'x',
    FILMES_GRAVACOES: RECORDINGS,
  })
  // Pages serve the last complete daily read while new shows load in the background.
  const read = await engine.run(refreshReleases)
  if (read.exitCode !== 0 || !read.output)
    throw new Error('Incomplete daily releases in the fixture')
})
beforeEach(() => {
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
})
afterEach(() => {
  vi.restoreAllMocks()
})
afterAll(() => engine?.dispose())

const ids = (page: ReleasesPage | null) =>
  page?.items.map((item) => item.tmdbId) ?? []

// Guardiões: Hora Final is the most popular; Pequenos Milagres the oldest date.
// 65001 to 65003 are shows, and 9501 is a new season (#4085).
const BY_POPULARITY = [
  64006, 65003, 64004, 64001, 64002, 65001, 64005, 65002, 9501,
]
const BY_DATE = [64001, 65001, 64002, 64006, 65002, 9501, 64004, 65003, 64005]

test('a visitor reads the Lançamentos by popularity, with no taste of anyone', async () => {
  const page = await appVisitorReleases({})
  expect(page).not.toBeNull()
  expect(page!.today).toBe('2026-11-20')
  expect(page!.animeCalendar).toBe(false)
  expect(ids(page)).toEqual(BY_POPULARITY)
  for (const item of page!.items)
    expect(item).toMatchObject({
      predicted: null,
      confidence: null,
      safe: null,
    })
  expect(page!.services).toEqual([])
  expect(page).not.toHaveProperty('outside')
})

test('a visitor sorts by date, and what reads a Pessoa is dropped', async () => {
  expect(ids(await appVisitorReleases({ ordem: 'data' }))).toEqual(BY_DATE)
  expect(
    ids(
      await appVisitorReleases({
        ordem: 'nota',
        lista: 'sim',
        visto: 'nao',
        prevista: 8,
        onde: '8',
      }),
    ),
  ).toEqual(BY_POPULARITY)
})

test('a visitor reads Nos cinemas alone, the Ver todos of her Hoje’s row', async () => {
  // A service of Onde assistir is a Casa's: only the cinemas stay.
  const cinema = await appVisitorReleases({ onde: 'cinema,8' })
  expect(ids(cinema)).toEqual([64006, 64001, 64002])
  for (const item of cinema!.items)
    expect(item.date <= cinema!.today).toBe(true)
})

test('a visitor reads the kinds she chose, each cover with its own (#4084)', async () => {
  expect(ids(await appVisitorReleases({ 'sem-tipo': 'serie' }))).toEqual([
    64006, 64004, 64001, 64002, 64005,
  ])
  const shows = await appVisitorReleases({ tipo: 'serie' })
  expect(ids(shows)).toEqual([65003, 65001, 65002, 9501])
  expect(shows!.items[1]).toMatchObject({
    where: { name: 'Netflix' },
    film: { id: 'tt9408201', kind: 'show' },
  })
})

test('a season of a show she follows is on her page and no other (#4085)', async () => {
  const NORTE = 9503
  const hers = await appReleases('vera', {})
  expect(hers!.items.find((item) => item.tmdbId === NORTE)).toMatchObject({
    kind: 'season',
    season: 2,
    film: { id: 'tt9050703', kind: 'show' },
  })
  // The visitor's page is kept for ten minutes, for everyone.
  for (const search of [{}, { tipo: 'serie' }, { ordem: 'data' }] as const) {
    expect(ids(await appReleases('vera', search))).toContain(NORTE)
    expect(ids(await appVisitorReleases(search))).not.toContain(NORTE)
    expect(ids(await appReleases('bruno', search))).not.toContain(NORTE)
  }
})

test('the app keeps a visitor’s Lançamentos by the query', async () => {
  const run = vi.spyOn(engine, 'run')
  const first = await appVisitorReleases({ genero: 'Drama' })
  const calls = run.mock.calls.length
  // The same query, with what a visitor cannot ask, is the same page.
  expect(await appVisitorReleases({ genero: 'Drama', visto: 'sim' })).toBe(
    first,
  )
  expect(run.mock.calls.length).toBe(calls)
  await appVisitorReleases({ genero: 'Comédia' })
  expect(run.mock.calls.length).toBeGreaterThan(calls)
})

test('a Dono’s Lançamentos still read her marks', async () => {
  const unseen = await appReleases('bruno', { visto: 'nao' })
  expect(unseen).not.toBeNull()
  // Her Já vi filter keeps the Catálogo's films and says how many others left.
  expect(unseen!.outside).toBeGreaterThan(0)
  for (const item of unseen!.items) expect(item.filmId).not.toBeNull()
  expect(ids(await appReleases('bruno', {}))).toEqual(BY_POPULARITY)
})

test('an outage keeps the visitor’s anime controls and schedule until Simkl is switched off', async () => {
  const { fixture, vars, recordings, add, update } = useAnime()
  add(TITAN, TITAN_SEASONS)
  await update()
  writeFileSync(
    join(recordings, 'anime', 'calendar-2026-11.json'),
    JSON.stringify({
      calendar: [
        {
          simkl_id: 931899,
          date: '2026-11-19T16:30:00Z',
          has_time: true,
          episode: { episode: 1 },
        },
      ],
      metadata: { 931899: { url: '/anime/931899/attack-on-titan' } },
    }),
  )
  const read = releaseCalendar(
    { vista: 'semana', data: '2026-11-19', tipo: 'anime' },
    'Europe/Lisbon',
  )
  const configured = { ...vars, FILMES_SIMKL_CLIENT_ID: 'fixture' }
  const page = await fixture.ok(read, configured)
  expect(page).toMatchObject({
    animeCalendar: true,
    items: [{ show: TITAN, source: 'simkl' }],
  })
  recordFailure(recordings, 'anime', 'calendar-2026-11', { motivo: 'HTTP 503' })
  const tomorrow = { ...configured, FILMES_HOJE: '2026-11-21' }
  expect(await fixture.ok(read, tomorrow)).toEqual(page)
  expect(
    await fixture.ok(read, { ...tomorrow, FILMES_CONNECTIONS_OFF: 'simkl' }),
  ).toMatchObject({ animeCalendar: false, items: [] })
})
