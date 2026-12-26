import { afterEach, expect, test, vi } from 'vite-plus/test'
import { catalogPreferences } from './catalog-preferences'

// The filters Explorar opens with again, as the browser kept them.

const kept = (filters: object) => {
  const store = new Map([
    ['finder:catalog:bruno:filme', JSON.stringify(filters)],
  ])
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    },
  })
  return catalogPreferences('bruno')
}

afterEach(() => vi.unstubAllGlobals())

test('filters saved with two tags still ask for any of them, and "all" is saved with them (#3843)', () => {
  const saved = { tag: 'christmas,romance' }
  const { read, save } = kept(saved)
  expect(read({ tipo: 'filme' })).toEqual({ ...saved, tipo: 'filme' })

  const all = { ...saved, tipo: 'filme', todas_tags: 'sim' } as const
  save(all)
  expect(read({ tipo: 'filme' })).toEqual(all)
})
