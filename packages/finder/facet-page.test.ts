import { describe, expect, test } from 'vite-plus/test'
import {
  facetCount,
  facetGallery,
  facetHref,
  facetInExplore,
  facetOf,
  facetOfGallery,
} from './facet-page.ts'
import { facetSearch } from './facet-search.ts'

// The page of a studio, a country or an original language (#3817).

const JAPAN = { kind: 'country', id: 'Q17' } as const

describe('its address', () => {
  test('keeps the filters and the order, and what is not the page’s is dropped', () => {
    const search = facetSearch({
      genero: 'Drama',
      visto: 'nao',
      ordem: 'votos',
      q: 'mar',
      lista_id: '0123456789',
    })

    expect(search).toEqual({ genero: 'Drama', visto: 'nao', ordem: 'votos' })
    expect(facetHref(JAPAN, search)).toBe(
      '/pais/Q17?genero=Drama&visto=nao&ordem=votos',
    )
    expect(facetHref(JAPAN, facetSearch({ ordem: 'nota' }))).toBe('/pais/Q17')
  })

  test('is the newest first in Explorar’s query, and comes back the same', () => {
    expect(facetGallery({ genero: 'Drama' })).toEqual({
      genero: 'Drama',
      ordem: 'ano',
    })
    expect(facetGallery({ ordem: 'votos' })).toEqual({})
    for (const search of [{ genero: 'Drama' }, { ordem: 'votos' }] as const)
      expect(facetOfGallery(facetGallery(search))).toEqual(search)
  })

  test('leads to Explorar with its filter on', () => {
    expect(facetInExplore(JAPAN)).toBe('/explorar?pais=Q17')
    expect(facetInExplore({ kind: 'studio', id: 'Q1' })).toBe(
      '/explorar?estudio=Q1',
    )
  })

  test('names no page with a kind or an id that is not one', () => {
    expect(facetOf(JAPAN)).toEqual(JAPAN)
    expect(facetOf({ kind: 'toString', id: 'Q17' })).toBeUndefined()
    expect(facetOf({ kind: 'country', id: 'Japão' })).toBeUndefined()
    expect(facetOf(undefined)).toBeUndefined()
  })

  test('takes TMDB’s id of a studio, and of nothing else (#3819)', () => {
    const studio = { kind: 'studio', id: 'tmdb-company-601' } as const
    expect(facetOf(studio)).toEqual(studio)
    expect(facetHref(studio)).toBe('/estudio/tmdb-company-601')
    expect(facetOf({ ...studio, kind: 'country' })).toBeUndefined()
    expect(facetOf({ ...studio, id: 'tmdb-person-601' })).toBeUndefined()
  })
})

test.for([
  [{ total: 126, shows: 0, seen: 15 }, '126 filmes, 12% vistos'],
  [{ total: 126, shows: 0, seen: null }, '126 filmes'],
  [{ total: 1260, shows: 3, seen: 1 }, '1.260 títulos, 1% vistos'],
  [{ total: 300, shows: 0, seen: 299 }, '300 filmes, 99% vistos'],
  [{ total: 9, shows: 9, seen: 0 }, '9 séries, nenhuma vista'],
  [{ total: 9, shows: 0, seen: 9 }, '9 filmes, todos vistos'],
  [{ total: 1, shows: 0, seen: 0 }, '1 filme, não visto'],
  [{ total: 0, shows: 0, seen: 0 }, 'Nenhum título'],
] as const)('%o is said as "%s"', ([counts, words]) => {
  expect(facetCount(counts)).toBe(words)
})
