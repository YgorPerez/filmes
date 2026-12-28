import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import { makeEngine } from '@filmes/engine'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import * as engines from './engine'
import {
  appCatalogSearch,
  appTagSearch,
  appVisitorGallery,
  galleryPage,
} from './people'
import { openPageResponse, visitorCache } from './open-page'
import { OPEN_PAGE_HEADER, openPageHeaders } from '#/content/open-page'

// Explorar for a visitor (#2061): the Catálogo by votes with its filters, and nothing of a Pessoa; a Dono's page as
// before. Through the engine over the fixture, as the app reads it.

function useFixtureEngine() {
  const engine = makeEngine(useFixture().vars)
  onTestFinished(engine.dispose)
  return engine
}

const ids = (page: Awaited<ReturnType<typeof galleryPage>>) =>
  page?.films.map((film) => film.id) ?? []

test('a visitor reads the Catálogo by votes, with no taste of anyone', async () => {
  const engine = useFixtureEngine()
  const visitor = await galleryPage(engine, null, {})
  const owner = await galleryPage(engine, 'bruno', { ordem: 'votos' })
  expect(visitor).not.toBeNull()
  expect(ids(visitor).length).toBeGreaterThan(1)
  // The Catálogo's order by votes is the same for anyone.
  expect(ids(visitor)).toEqual(ids(owner))
  for (const film of visitor!.films) {
    expect(film).not.toHaveProperty('seen')
    expect(film).not.toHaveProperty('watchlist')
    expect(film).not.toHaveProperty('predicted')
    expect(film).not.toHaveProperty('progress')
  }
  expect(visitor!.options?.serviceRow).toEqual([])
  expect(visitor).not.toHaveProperty('computing')
})

test('a visitor’s filters work, and what reads a Pessoa is dropped', async () => {
  const engine = useFixtureEngine()
  const all = await galleryPage(engine, null, {})
  const dramas = await galleryPage(engine, null, { genero: 'Drama' })
  expect(dramas!.total).toBeGreaterThan(0)
  expect(dramas!.total).toBeLessThan(all!.total)
  const asked = await galleryPage(engine, null, {
    genero: 'Drama',
    ordem: 'prevista',
    visto: 'sim',
    lista: 'sim',
  })
  expect(ids(asked)).toEqual(ids(dramas))
  expect(asked!.total).toBe(dramas!.total)
})

test('a Dono’s page still reads her own marks', async () => {
  const engine = useFixtureEngine()
  const seen = await galleryPage(engine, 'bruno', { visto: 'sim' })
  expect(seen!.films.length).toBeGreaterThan(0)
  for (const film of seen!.films) expect(film.seen).not.toBeNull()
})

test('only the app’s cards say where a Já vi came from', async () => {
  const engine = useFixtureEngine()
  const site = await galleryPage(engine, 'bruno', { visto: 'sim' })
  const app = await galleryPage(
    engine,
    'bruno',
    { visto: 'sim' },
    { app: true },
  )
  expect(app!.films.some((film) => film.seenElsewhere)).toBe(true)
  for (const film of site!.films)
    expect(film).not.toHaveProperty('seenElsewhere')
  expect(ids(site)).toEqual(ids(app))
})

test('the app keeps a visitor’s page by its query and cursor', async () => {
  const engine = useFixtureEngine()
  const run = vi.spyOn(engine, 'run')
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  const search = { genero: 'Comedy' }
  const first = await appVisitorGallery(search)
  const calls = run.mock.calls.length
  // The same query, with what a visitor cannot ask, is the same page.
  expect(await appVisitorGallery({ ...search, visto: 'nao' })).toBe(first)
  expect(run.mock.calls.length).toBe(calls)
  await appVisitorGallery({ genero: 'Drama' })
  expect(run.mock.calls.length).toBeGreaterThan(calls)
})

test('a visitor’s page without its posters answers, and is read again', async () => {
  const engine = useFixtureEngine()
  const run = engine.run
  // The tile metadata, the one read of the page that answers a list, fails.
  const refused = {
    exitCode: 1,
    output: { error: { code: 'x', message: 'x' } },
  }
  const failing = vi
    .spyOn(engine, 'run')
    .mockImplementation(async (effect, options) => {
      const outcome = await run(effect, options)
      return Array.isArray(outcome.output) ? (refused as never) : outcome
    })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  const search = {}
  const partial = await appVisitorGallery(search)
  expect(partial!.films.length).toBeGreaterThan(0)
  for (const film of partial!.films) expect(film).not.toHaveProperty('poster')
  failing.mockRestore()
  const calls = vi.spyOn(engine, 'run')
  const whole = await appVisitorGallery(search)
  expect(calls).toHaveBeenCalled()
  expect(whole).not.toBe(partial)
  expect(ids(whole)).toEqual(ids(partial))
})

test('a visitor cache keeps a read for its time, and not a failed one', async () => {
  let now = 0
  const cache = visitorCache<string | null>({
    ttl: 1000,
    max: 2,
    now: () => now,
  })
  const compute = vi.fn<() => Promise<string | null>>(async () => 'page')
  expect(await cache.read('a', compute)).toBe('page')
  now = 999
  expect(await cache.read('a', compute)).toBe('page')
  expect(compute).toHaveBeenCalledTimes(1)
  now = 1000
  await cache.read('a', compute)
  expect(compute).toHaveBeenCalledTimes(2)

  const failing = vi.fn<() => Promise<string | null>>(async () => null)
  await cache.read('b', failing)
  await cache.read('b', failing)
  expect(failing).toHaveBeenCalledTimes(2)
  const thrown = vi.fn<() => Promise<string | null>>(async () => {
    throw new Error('engine')
  })
  await expect(cache.read('c', thrown)).rejects.toThrow('engine')
  await expect(cache.read('c', thrown)).rejects.toThrow('engine')
  expect(thrown).toHaveBeenCalledTimes(2)
  // A read without a part the engine refused answers, and is not kept.
  const spoiled = vi.fn<(spoil: () => void) => Promise<string | null>>(
    async (spoil) => {
      spoil()
      return 'partial'
    },
  )
  expect(await cache.read('s', spoiled)).toBe('partial')
  await cache.read('s', spoiled)
  expect(spoiled).toHaveBeenCalledTimes(2)

  // Past `max`, the oldest key goes.
  await cache.read('d', compute)
  await cache.read('e', compute)
  const calls = compute.mock.calls.length
  await cache.read('a', compute)
  expect(compute).toHaveBeenCalledTimes(calls + 1)
})

test('a visitor’s open page may be kept 10 minutes; a Dono’s stays private', () => {
  const page = (headers: Record<string, string>, status = 200) =>
    new Response('<html></html>', {
      status,
      headers: { 'Cache-Control': 'private, no-store', ...headers },
    })
  const visitor = openPageResponse(page(openPageHeaders(null)))
  expect(visitor.headers.get('Cache-Control')).toBe('public, max-age=600')
  expect(visitor.headers.get('Vary')).toContain('Cookie')
  expect(visitor.headers.has(OPEN_PAGE_HEADER)).toBe(false)

  const owner = openPageResponse(page(openPageHeaders({ person: 'bruno' })))
  expect(owner.headers.get('Cache-Control')).toBe('private, no-store')

  const failed = openPageResponse(page(openPageHeaders(null), 500))
  expect(failed.headers.get('Cache-Control')).toBe('private, no-store')
  expect(failed.headers.has(OPEN_PAGE_HEADER)).toBe(false)
})

test('the filter sheet’s Com and Tags searches answer with the Catálogo alone', async () => {
  // A visitor's sheet asks them too: they take no Pessoa, and give none.
  vi.spyOn(engines, 'appEngine').mockReturnValue(useFixtureEngine())
  const people = await appCatalogSearch('Helena', 'people')
  if (!('found' in people)) throw new Error('search refused')
  expect(people.found.people.map((p) => p.label)).toContain('Helena Prado')
  expect(people.found.films).toEqual([])
  const tags = await appTagSearch('omanc')
  if (!('found' in tags)) throw new Error('search refused')
  expect(tags.found.map((tag) => tag.name)).toEqual(['Romance'])
})
