import { Effect } from 'effect'
import { DatabaseSync } from 'node:sqlite'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  aniListOf,
  browseCatalog,
  Fetch,
  filmPage,
  makeEngine,
  recommend,
  searchTags,
  updateAnimeMap,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { makeAnime } from '../make-anime.ts'
import { RECORDED as sources } from './support.ts'

// Spirited Away, with a slice of the AniList response of 2026-12-27.
const RECORDED = { ...sources, FILMES_CONNECTIONS_OFF: undefined }
const id = 'tt0245429'
const source = async (fixture: Fixture, votes = 900) => {
  using db = new DatabaseSync(fixture.database)
  db.prepare(
    'INSERT INTO filmes (id, titulo, ano, votos, kind) VALUES (?, ?, 2001, ?, ?)',
  ).run(id, 'Spirited Away', votes, 'film')
  makeAnime(fixture, id)
  await fixture.ok(updateAnimeMap, RECORDED)
  const engine = makeEngine({ ...fixture.vars, ...RECORDED })
  onTestFinished(() => engine.dispose())
  return { fixture, engine, page: () => engine.run(filmPage({ id })) }
}

test('the cold page returns before AniList, the next shows the score and ranked Portuguese tags with spoilers marked', async () => {
  const { engine, page } = await source(useFixture())
  const cold = await page()
  expect(cold.output).toMatchObject({ id, anime: true })
  expect(cold.output).not.toHaveProperty('aniList')
  await engine.run(Effect.yieldNow)
  expect((await page()).output).toMatchObject({
    aniList: [
      {
        id: 199,
        fetchedOn: '2026-11-20',
        score: 86,
        tags: [
          {
            tag: 'coming of age',
            label: 'amadurecimento',
            rank: 88,
            spoiler: false,
          },
          {
            tag: 'shapeshifting',
            label: 'metamorfose',
            rank: 78,
            spoiler: true,
          },
        ],
      },
    ],
  })
})

test('the server switch hides even fresh entries and after a week a visit must ask again', async () => {
  const { engine, page, fixture } = await source(useFixture())
  await page()
  await engine.run(Effect.yieldNow)
  const read = (vars: Record<string, string>) =>
    fixture.ok(filmPage({ id }), { ...RECORDED, ...vars })
  expect((await read({ FILMES_HOJE: '2026-11-26' })).aniList?.[0]?.score).toBe(
    86,
  )
  const off = await read({ FILMES_CONNECTIONS_OFF: 'trakt, anilist' })
  expect(off).toMatchObject({ id, anime: true })
  expect(off.aniList).toBeUndefined()
  expect((await read({ FILMES_HOJE: '2026-11-27' })).aniList).toBeUndefined()
})

test('a fresh tag joins the searchable vocabulary by its Brazilian label and leaves with the source', async () => {
  const { engine, page, fixture } = await source(useFixture())
  await page()
  await engine.run(Effect.yieldNow)
  const query = searchTags({ query: 'amadurecimento' })
  expect((await engine.run(query)).output).toMatchObject({
    tags: [
      {
        name: 'coming of age',
        label: 'amadurecimento',
        sources: expect.arrayContaining(['anilist']),
      },
    ],
  })
  const queryOnly = { query: 'metamorfose' }
  expect((await engine.run(searchTags(queryOnly))).output).toMatchObject({
    tags: [
      { name: 'shapeshifting', sources: ['anilist'], filter: 'animeTags' },
    ],
  })
  expect(
    (await engine.run(searchTags({ ...queryOnly, recommendation: true })))
      .output,
  ).toMatchObject({ tags: [] })
  const off = await fixture.ok(query, {
    ...RECORDED,
    FILMES_CONNECTIONS_OFF: 'anilist',
  })
  expect(off.tags.flatMap((tag) => tag.sources)).not.toContain('anilist')
})

test('the same anime request still recommends a title with cached tags when AniList is off', async () => {
  const { engine, page, fixture } = await source(useFixture(), 20000)
  const other = 'tt9000101'
  makeAnime(fixture, other)
  await page()
  await engine.run(Effect.yieldNow)
  const cached = await fixture.ok(filmPage({ id }), RECORDED)
  expect(cached.aniList?.[0]?.tags).toContainEqual(
    expect.objectContaining({ tag: 'coming of age' }),
  )

  const request = recommend({ attendees: ['bruno'], anime: true })
  const on = await fixture.ok(request, RECORDED)
  const off = await fixture.ok(request, {
    ...RECORDED,
    FILMES_CONNECTIONS_OFF: 'anilist',
  })
  expect(on.films.map((film) => film.id).sort()).toEqual([id, other])
  expect(off.films).toEqual(on.films)
})

test('one queue deduplicates misses, respects Retry-After and spaces subsequent requests', async () => {
  const { fixture } = await source(useFixture())
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  onTestFinished(() => void vi.useRealTimers())
  const request = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(
      new Response(null, { status: 429, headers: { 'Retry-After': '70' } }),
    )
    .mockImplementation(() =>
      Promise.resolve(new Response(null, { status: 503 })),
    )
  const ask = (title: string) =>
    aniListOf(title).pipe(Effect.provideService(Fetch, request))
  const engine = makeEngine({
    ...fixture.vars,
    FILMES_CONNECTIONS_OFF: undefined,
  })
  onTestFinished(() => engine.dispose())
  await engine.run(ask(id))
  await engine.run(ask('tt0409591'))
  await engine.run(ask('tt0409591'))
  await engine.run(Effect.yieldNow)
  await vi.advanceTimersByTimeAsync(69_000)
  expect(request).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(2000)
  expect(request).toHaveBeenCalledTimes(2)
  await engine.run(ask(id))
  await vi.advanceTimersByTimeAsync(900)
  expect(request).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(4000)
  expect(request).toHaveBeenCalledTimes(3)
})

test('an unavailable cache leaves the title with no AniList entries', async () => {
  const { fixture } = await source(useFixture())
  const entries = await fixture.ok(aniListOf(id), {
    FILMES_GRAVACOES: RECORDED.FILMES_GRAVACOES,
    FILMES_CONNECTIONS_OFF: undefined,
    FILMES_CACHE: fixture.root,
  })
  expect(entries).toEqual([])
})

test('an anime film links its public scores to the exact entries and respects each service switch', async () => {
  const { fixture, engine, page } = await source(useFixture())
  await page()
  await engine.run(Effect.yieldNow)
  const read = (off: string) =>
    fixture.ok(filmPage({ id }), {
      ...RECORDED,
      FILMES_MAL_CLIENT_ID: 'fixture',
      FILMES_SIMKL_CLIENT_ID: 'fixture',
      FILMES_CONNECTIONS_OFF: off,
    })
  expect((await read('')).animeScores).toEqual([
    {
      source: 'MyAnimeList',
      value: 8.77,
      scale: 10,
      url: 'https://myanimelist.net/anime/199',
    },
    {
      source: 'AniList',
      value: 86,
      scale: 100,
      url: 'https://anilist.co/anime/199',
    },
    {
      source: 'Simkl',
      value: 8.8,
      scale: 10,
      url: 'https://simkl.com/anime/39079/spirited-away',
    },
  ])
  expect(
    (await read('myanimelist,anilist')).animeScores?.map(
      (score) => score.source,
    ),
  ).toEqual(['Simkl'])
  expect((await read('myanimelist,anilist,simkl')).animeScores).toBeUndefined()
})

test('discovery includes and excludes cached anime tags without collecting a catalogue', async () => {
  const { engine, page, fixture } = await source(useFixture())
  await page()
  await engine.run(Effect.yieldNow)
  const tags = { animeTags: ['shapeshifting'] }
  const titles = async (
    input: Parameters<typeof browseCatalog>[0],
    off = false,
  ) =>
    (
      await fixture.ok(browseCatalog({ kind: 'anime', ...input }), {
        ...RECORDED,
        ...(off && { FILMES_CONNECTIONS_OFF: 'anilist' }),
      })
    ).films.map((f) => f.id)
  expect(await titles({ include: tags })).toEqual([id])
  expect(await titles({ exclude: tags })).not.toContain(id)
  expect(await titles({ include: tags }, true)).toEqual([])
})
