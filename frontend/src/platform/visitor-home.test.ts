import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  TITAN,
  TITAN_SEASONS,
  useAnime,
} from '../../../packages/engine/test/anime-shows.ts'
import { homeRows } from './shelf-context'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  accountShelves,
  addHouseholdMember,
  browseCatalog,
  childBirthYearSet,
  type Engine,
  makeEngine,
  personCreate,
  personRate,
  refreshReleases,
  releases,
  setupGuide,
  watchlistAdd,
} from '@filmes/engine'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { RECORDINGS } from '../../../packages/engine/test/sources/support'
import * as engines from './engine'
import { pairedDevice, tvCasa, withRecordings } from '../../test/finder'
import { appHomeShelves, appShelfPage, type ShelfView } from './sessions'
import { logEngineError, warmOnStart, warmWhileServing } from './engine'
import { appVisitorHome } from './operations'
import { visitorHome, visitorHomeReader } from './visitor-home'

// Hoje for a visitor (#2063): Nos cinemas and the Catálogo's most voted films by genre, nothing of a Pessoa; a Dono's
// Prateleiras as before. Through the engine over the fixture, as the app reads it.

function useFixtureEngine(today?: string) {
  // TMDB's lists of the Lançamentos, from the recordings.
  const engine = makeEngine({
    ...useFixture().vars,
    ...(today && { FILMES_HOJE: today }),
    FILMES_TMDB_CHAVE: 'x',
    FILMES_GRAVACOES: RECORDINGS,
  })
  onTestFinished(engine.dispose)
  return afterDailyRead(engine)
}

/** No page waits for the shows: the daily read brings them. */
async function afterDailyRead(engine: Engine) {
  expect((await engine.run(refreshReleases)).exitCode).toBe(0)
  return engine
}

test.each([
  ['2026-11-20', 'tt9200601'],
  ['2027-02-18', 'tt9200602'],
])(
  'Nos cinemas includes the film added on its Brazilian release date %s',
  async (today, id) => {
    const { shelves } = await visitorHome(
      await useFixtureEngine(today),
      logEngineError,
    )
    const cinema = shelves.find((row) => row.key === 'cinema')
    expect(cinema?.films.map((film) => film.id)).toContain(id)
  },
)

test('a visitor’s Hoje is Nos cinemas, then the genres by votes, with no taste of anyone', async () => {
  const engine = await useFixtureEngine()
  const { shelves } = await visitorHome(engine, logEngineError)
  const [cinema, openings, ...genres] = shelves
  expect(cinema).toMatchObject({
    key: 'cinema',
    title: 'Nos cinemas',
    href: '/explorar?destaque=lancamentos&onde=cinema',
  })
  expect(cinema!.films.length).toBeGreaterThan(0)
  for (const film of cinema!.films) expect(film).not.toHaveProperty('kind')
  // The shows that open (#4087), apart from the films.
  expect(openings).toMatchObject({
    key: 'openings',
    title: 'Estreias de séries',
    href: '/explorar?destaque=lancamentos&tipo=serie',
    films: [
      { id: 'tt9408203', kind: 'show' },
      { id: 'tt9408201', kind: 'show' },
      { id: 'tt9050701', kind: 'show', newSeason: 4 },
    ],
  })
  expect(genres.map((row) => row.title)).toContain('Drama')
  expect(genres.map((row) => row.title)).toContain('Comédia')
  const drama = genres.find((row) => row.title === 'Drama')!
  expect(drama).toMatchObject({ key: 'genre', href: '/explorar?genero=Drama' })
  // The Catálogo's order by votes, the same for anyone.
  const byVotes = await engine.run(
    browseCatalog({ genres: ['Drama'], sort: 'votes', limit: 12 }),
  )
  if (byVotes.exitCode !== 0) throw new Error('browse failed')
  expect(drama.films.map((film) => film.id)).toEqual(
    byVotes.output.films.map((film) => film.id),
  )
  expect(drama.total).toBe(byVotes.output.total)
  for (const row of shelves) {
    expect(row.films.length).toBeGreaterThan(0)
    for (const film of row.films) {
      expect(film).not.toHaveProperty('seen')
      expect(film).not.toHaveProperty('predicted')
    }
  }
})

/** The engine with a backdrop in the Ficha of the films in `art` alone. */
function withBackdrops(engine: Engine, art: readonly string[]): Engine {
  return {
    ...engine,
    run: async (effect, options) => {
      const outcome = await engine.run(effect, options)
      if (outcome.exitCode !== 0 || !Array.isArray(outcome.output))
        return outcome
      const items = outcome.output as ReadonlyArray<{ id: string }>
      const output = items.map((item) =>
        'backdrop' in item
          ? {
              ...item,
              backdrop: art.includes(item.id) ? artOf(item.id) : null,
            }
          : item,
      )
      return { ...outcome, output: output as never }
    },
  }
}

const artOf = (id: string) => `https://image.tmdb.org/t/p/w1280/${id}.jpg`

test('a visitor’s Hoje opens on the first film in cinemas that has art', async () => {
  const engine = await useFixtureEngine()
  const { shelves } = await visitorHome(engine, logEngineError)
  const [, second] = shelves[0]!.films
  const { hero } = await visitorHome(
    withBackdrops(engine, [second!.id]),
    logEngineError,
  )
  expect(hero).toEqual({
    id: second!.id,
    title: second!.title,
    year: second!.year,
    backdrop: artOf(second!.id),
  })
})

test('with no art in cinemas, it opens on a genre’s first film; with none at all, on no film', async () => {
  const engine = await useFixtureEngine()
  const { shelves, hero } = await visitorHome(
    withBackdrops(engine, []),
    logEngineError,
  )
  expect(hero).toBeNull()
  expect(shelves.length).toBeGreaterThan(0)
  const lead = shelves.find((row) => row.key === 'genre')!.films[0]!
  const drawn = await visitorHome(
    withBackdrops(engine, [lead.id]),
    logEngineError,
  )
  expect(drawn.hero?.id).toBe(lead.id)
  expect(drawn.shelves).toEqual(shelves)
})

test('art that TMDB holds leaves the page without it, and the next load has it', async () => {
  const engine = await useFixtureEngine()
  const { shelves } = await visitorHome(engine, logEngineError)
  const lead = shelves[0]!.films[0]!
  const drawn = withBackdrops(engine, [lead.id])
  const tmdb = Promise.withResolvers<void>()
  let asked = 0
  const slow: Engine = {
    ...drawn,
    run: async (effect, options) => {
      const outcome = await drawn.run(effect, options)
      const [first] = [outcome.output].flat() as object[]
      const isFichas = first !== undefined && 'backdrop' in first
      if (isFichas) {
        asked += 1
        await tmdb.promise
      }
      return outcome
    },
  }
  let late: Promise<void> = Promise.resolve()
  const read = visitorHomeReader(
    () => slow,
    logEngineError,
    () => late,
  )
  expect(await read()).toEqual({ hero: null, shelves })
  expect(await read()).toEqual({ hero: null, shelves })
  // One read of the Fichas for both loads.
  expect(asked).toBe(1)

  tmdb.resolve()
  late = new Promise(() => {})
  expect((await read()).hero?.id).toBe(lead.id)
  expect(asked).toBe(1)
})

test('a visitor’s Hoje the engine refused is left without its rows, and read again', async () => {
  const engine = await useFixtureEngine()
  const refused = {
    exitCode: 1,
    output: { error: { code: 'x', message: 'x' } },
  }
  const failing = vi.spyOn(engine, 'run').mockResolvedValue(refused as never)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  expect(await appVisitorHome()).toEqual({ hero: null, shelves: [] })
  failing.mockRestore()
  const { shelves } = await appVisitorHome()
  expect(shelves.length).toBeGreaterThan(0)
})

// The weekly publish opens "/" with no login as soon as the app is live, and
// undoes the swap when it takes over 8 s (#5181).
test('a visitor’s Hoje is ready as the app goes live, while the homes left and the imported titles wait', async () => {
  const engine = await useFixtureEngine()
  const home = visitorHomeReader(() => engine, logEngineError)
  await warmOnStart(
    engine,
    () => {},
    () => home(() => new Promise(() => {})),
  )
  const run = vi.spyOn(engine, 'run').mockReturnValue(new Promise(() => {}))
  void warmWhileServing(engine, () => {})
  expect(run).toHaveBeenCalledOnce()
  const { shelves } = await home()
  expect(shelves.map((row) => row.key)).toContain('genre')
  expect(run).toHaveBeenCalledOnce()
})

test('the app keeps a visitor’s Hoje, and a Dono still gets her own Prateleiras', async () => {
  const engine = await useFixtureEngine()
  const run = vi.spyOn(engine, 'run')
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  const first = await appVisitorHome()
  const calls = run.mock.calls.length
  expect(await appVisitorHome()).toBe(first)
  expect(run.mock.calls.length).toBe(calls)

  // Bruno has fewer than twenty ratings, yet his own row is already available.
  const own = await appHomeShelves('bruno')
  expect(own.shelves[0]?.title).toBe('Para você')
  expect(own.shelves[0]?.films.length).toBeGreaterThan(0)
})

test('a season of a show she follows is on her home and never on a visitor’s or another’s (#4087)', async () => {
  const engine = await useFixtureEngine()
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  const NORTE = 'tt9050703'
  // Her Lançamentos asked TMDB about the shows she follows.
  expect((await engine.run(releases({ viewer: 'vera' }))).exitCode).toBe(0)
  const seasonsOf = (home: { shelves: readonly ShelfView[] }) =>
    home.shelves
      .find((row) => row.key === 'openings')
      ?.films.map(({ id, newSeason }) => [id, newSeason])
  for (let turn = 0; turn < 2; turn++) {
    expect(seasonsOf(await appHomeShelves('vera'))).toContainEqual([NORTE, 2])
    // The visitor's page is kept for everyone.
    const visitors = JSON.stringify(await visitorHome(engine, logEngineError))
    expect(visitors).not.toContain(NORTE)
    expect(JSON.stringify(await appVisitorHome())).not.toContain(NORTE)
    for (const other of ['bruno', 'iara'])
      expect(seasonsOf(await appHomeShelves(other))).not.toContainEqual([
        NORTE,
        2,
      ])
  }
})

test('the home reads the shelves as their own Dono, and draws the ones with films in order', async () => {
  const engine = await useFixtureEngine()
  const run = vi.spyOn(engine, 'run')
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  const { shelves } = await appHomeShelves('iara')
  expect(run.mock.calls.length).toBeGreaterThan(1)
  for (const [, options] of run.mock.calls)
    expect(options).toMatchObject({ owner: 'iara' })

  // The same shelves, in the same order, as the engine gives her.
  const own = await engine.run(accountShelves('iara'), { owner: 'iara' })
  if (own.exitCode !== 0) throw new Error('shelves failed')
  const filled = own.output.filter((row) => row.films.length > 0)
  expect(filled.length).toBeGreaterThan(0)
  expect(
    shelves.map((row) => [row.title, row.films.map((film) => film.id)]),
  ).toEqual(filled.map((row) => [row.title, row.films.map((film) => film.id)]))
})

test('only the film the home opens on carries its synopsis, backdrop and trailer', async () => {
  const { engine } = await pairedDevice(withRecordings(useFixture()))
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  const own = await engine.run(accountShelves('bruno'), { owner: 'bruno' })
  if (own.exitCode !== 0) throw new Error('shelves failed')
  const lead = own.output.find((row) => row.slug === 'para-voce')!.films[0]!
  // The rows are shared by every read of them: this one says its own.
  const rows = own.output.map((row) => ({
    ...row,
    films: row.films.map((film) => ({
      ...film,
      synopsis: `Sinopse de ${film.id}`,
      backdrop: `https://image.tmdb.org/t/p/w1280/${film.id}.jpg`,
      trailer: `https://www.youtube.com/watch?v=${film.id}`,
    })),
  }))
  const run = engine.run.bind(engine)
  vi.spyOn(engine, 'run').mockImplementation(async (effect, options) => {
    const outcome = await run(effect, options)
    return JSON.stringify(outcome.output) === JSON.stringify(own.output)
      ? { ...outcome, output: rows as never }
      : outcome
  })
  const { shelves } = await appHomeShelves('bruno')
  const told = shelves
    .flatMap((row) => row.films)
    .filter((film) => film.synopsis || film.backdrop || film.trailer)
  expect(new Set(told.map((film) => film.id))).toEqual(new Set([lead.id]))
  expect(told[0]).toMatchObject({
    synopsis: `Sinopse de ${lead.id}`,
    backdrop: `https://image.tmdb.org/t/p/w1280/${lead.id}.jpg`,
    trailer: `https://www.youtube.com/watch?v=${lead.id}`,
  })
})

test('the same viewer can browse the home, full shelf and paired device at zero, one and twenty ratings', async () => {
  const { engine, api, deviceToken } = await pairedDevice(
    withRecordings(useFixture()),
  )
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  const person = 'nova'
  const owner = { owner: 'bruno' }
  expect(
    (await engine.run(personCreate({ name: 'Nova' }), owner)).exitCode,
  ).toBe(0)
  expect(
    (await engine.run(addHouseholdMember({ household: tvCasa, person }), owner))
      .exitCode,
  ).toBe(0)
  const read = async (count: number) => {
    const guide = await engine.run(setupGuide({ person, connected: false }))
    expect(guide.output).toMatchObject({ ratings: count })
    const title = count ? 'Para você' : 'Filmes do catálogo'
    const home = await appHomeShelves(person)
    const lead = home.shelves[0]!
    expect(lead.title).toBe(title)
    expect(lead.films.length).toBeGreaterThan(0)
    const page = await appShelfPage(person, {
      slug: 'para-voce',
      cursor: 0,
      size: 24,
    })
    if (!page || page === 'unknown') throw new Error('missing shelf')
    expect(page.title).toBe(title)
    const ids = lead.films.map((f) => f.id)
    expect(page.films.slice(0, ids.length).map((f) => f.id)).toEqual(ids)
    const response = await api('prateleiras', deviceToken, { person })
    const device = (await response.json()) as {
      invite: boolean
      shelves: { title: string; films: { id: string }[] }[]
    }
    expect(
      home.shelves.map((row) => [row.title, row.films.map((f) => f.id)]),
    ).toEqual(
      device.shelves.map((row) => [row.title, row.films.map((f) => f.id)]),
    )
    expect(device.invite).toBe(!count)
    expect(device.shelves[0]?.title).toBe(title)
    expect(device.shelves[0]?.films.map((f) => f.id)).toEqual(ids)
    return page.films
  }
  const films = await read(0)
  for (const count of [1, 20]) {
    const ratings = films
      .slice(count === 1 ? 0 : 1, count)
      .map((f) => ({ film: f.id, rating: 8 }))
    expect(
      (await engine.run(personRate({ person, ratings }), owner)).exitCode,
    ).toBe(0)
    await read(count)
  }
})

test('a duplicate release keeps its own extras and the first prediction', async () => {
  const engine = await useFixtureEngine()
  const predicted = { value: 8, confidence: 0.7 }
  const rows = [undefined, predicted, { value: 5, confidence: 0.1 }].map(
    (prediction, index) => ({
      slug: 'releases',
      title: 'Lançamentos',
      films: [{ id: 'tt9000101', predicted: prediction, index }],
    }),
  )
  const { shelves } = await homeRows(engine, 'iara', rows, (film, card) => [
    { ...film, ...card },
  ])
  expect(shelves.map((row) => row.films[0])).toMatchObject(
    [0, 1, 2].map((index) => ({ index, predicted })),
  )
})

test('only the follower gets the next broadcast, on the card of the show', async () => {
  const fixture = withRecordings(useFixture())
  const { engine, api, deviceToken } = await pairedDevice({
    ...fixture,
    vars: { ...fixture.vars, FILMES_HOJE: '2026-11-18' },
  })
  await afterDailyRead(engine)
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  const person = 'bruno'
  const film = 'tt9408201'
  const upcoming = async () =>
    (await appHomeShelves(person)).shelves.find(
      (row) => row.title === 'Próximos episódios',
    )
  expect(await upcoming()).toBeUndefined()
  const added = await engine.run(watchlistAdd({ person, film }), {
    owner: person,
  })
  expect(added.exitCode).toBe(0)
  const row = await upcoming()
  expect(row).toMatchObject({
    films: [
      {
        id: film,
        kind: 'show',
        airing: { date: '2026-11-19', season: 1, number: 2, airsAt: null },
      },
    ],
  })
  const deviceRow = async (attendees: string[]) => {
    const response = await api('prateleiras', deviceToken, {
      person,
      attendees,
      timeZone: 'America/Sao_Paulo',
    })
    expect(response.status).toBe(200)
    const { shelves } = (await response.json()) as { shelves: ShelfView[] }
    return shelves.find((shelf) => shelf.key === 'episodes')
  }
  expect(await deviceRow([person])).toEqual(row)
  const child = childBirthYearSet({ person: 'teo', birthYear: 2018 })
  expect((await engine.run(child, { owner: person })).exitCode).toBe(0)
  expect(await deviceRow([person, 'teo'])).toBeUndefined()
})

test('the seventh evening in Manaus is already day eight in São Paulo', async () => {
  const { fixture, vars, recordings, add, update } = useAnime()
  add(TITAN, TITAN_SEASONS)
  await update()
  writeFileSync(
    join(recordings, 'anime', 'calendar-2026-11.json'),
    JSON.stringify({
      calendar: [
        {
          simkl_id: 931899,
          date: '2026-11-27T03:30:00Z',
          has_time: true,
          episode: { episode: 1 },
        },
      ],
      metadata: { 931899: { url: '/anime/931899/attack-on-titan' } },
    }),
  )
  const { engine, api, deviceToken } = await pairedDevice({
    ...fixture,
    vars: { ...fixture.vars, ...vars, FILMES_SIMKL_CLIENT_ID: 'test' },
  })
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-27T14:00Z'))
  const person = 'bruno'
  await engine.run(watchlistAdd({ person, film: TITAN }), { owner: person })
  const row = (page: { shelves: readonly ShelfView[] }) =>
    page.shelves.find((shelf) => shelf.key === 'episodes')
  const zone = 'America/Manaus'
  const expected = { films: [{ id: TITAN, airing: { date: '2026-11-26' } }] }
  expect(row(await appHomeShelves(person, zone))).toMatchObject(expected)
  expect(row(await appHomeShelves(person, 'America/Sao_Paulo'))).toBeUndefined()
  const response = await api('prateleiras', deviceToken, {
    person,
    timeZone: zone,
  })
  expect(
    row((await response.json()) as { shelves: ShelfView[] }),
  ).toMatchObject(expected)
})
