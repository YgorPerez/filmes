import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import { makeEngine } from '@filmes/engine'
import { facetGallery } from '@filmes/finder/facet-page'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import * as engines from './engine'
import type { Owner } from './owners'
import {
  appGallery,
  appGalleryCount,
  appVisitorGallery,
  appVisitorGalleryCount,
} from './people'
import { appFacetPage } from './title-card'

// The page of a studio, a country or a language (#3817) for a Dono and for a visitor; a child's, whose profile someone
// else opened, is in `acting-routes.test.ts`.

const BRASIL = { kind: 'country', id: 'Q9055401' } as const

function useSite() {
  const fixture = useFixture()
  const engine = makeEngine(fixture.vars)
  onTestFinished(engine.dispose)
  vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  return fixture
}

const IARA: Owner = {
  person: 'iara',
  name: 'Iara',
  email: 'iara@example.com',
  admin: false,
}

test('a Dono reads what she has seen of it, and a visitor nothing of anyone', async () => {
  useSite()
  expect(await appFacetPage(BRASIL, IARA)).toMatchObject({
    name: 'Brasil',
    total: 3,
    seen: 1,
  })
  expect(await appFacetPage(BRASIL, null)).toMatchObject({
    total: 3,
    seen: null,
  })

  const visited = await appVisitorGallery({}, undefined, BRASIL)
  expect(visited?.total).toBe(3)
  for (const film of visited!.films) {
    expect(film).not.toHaveProperty('seen')
    expect(film).not.toHaveProperty('watchlist')
  }
})

test('the filters narrow its titles alone, the newest first', async () => {
  useSite()
  const page = await appGallery(
    'iara',
    facetGallery({ visto: 'nao' }),
    undefined,
    BRASIL,
  )
  expect(page?.total).toBe(2)
  const years = page!.films.map((film) => film.year ?? 0)
  expect(years).toEqual(years.toSorted((a, b) => b - a))
  expect(
    await appGalleryCount('iara', { visto: 'nao' }, { within: BRASIL }),
  ).toBe(2)
})

test('a visitor’s kept pages of two countries are not one', async () => {
  useSite()
  const { total } = (await appVisitorGallery({}))!
  expect((await appVisitorGallery({}, undefined, BRASIL))?.total).toBe(3)
  expect(await appVisitorGalleryCount({}, BRASIL)).toBe(3)
  expect(total).toBeGreaterThan(3)
})

test('an id the Catálogo has not is unknown', async () => {
  useSite()
  expect(await appFacetPage({ kind: 'studio', id: 'Q999999999' }, null)).toBe(
    'unknown',
  )
})
