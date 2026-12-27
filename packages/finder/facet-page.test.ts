import { strict as assert } from 'node:assert'
import { test } from 'node:test'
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

void test('its address keeps the filters and the order, and what is not the page’s is dropped', () => {
  const search = facetSearch({
    genero: 'Drama',
    visto: 'nao',
    ordem: 'votos',
    q: 'mar',
    lista_id: '0123456789',
  })

  assert.deepEqual(search, { genero: 'Drama', visto: 'nao', ordem: 'votos' })
  assert.equal(
    facetHref(JAPAN, search),
    '/pais/Q17?genero=Drama&visto=nao&ordem=votos',
  )
  assert.equal(facetHref(JAPAN, facetSearch({ ordem: 'nota' })), '/pais/Q17')
})

void test('its query is the newest first in Explorar’s, and comes back the same', () => {
  assert.deepEqual(facetGallery({ genero: 'Drama' }), {
    genero: 'Drama',
    ordem: 'ano',
  })
  assert.deepEqual(facetGallery({ ordem: 'votos' }), {})
  for (const search of [{ genero: 'Drama' }, { ordem: 'votos' }] as const)
    assert.deepEqual(facetOfGallery(facetGallery(search)), search)
})

void test('it leads to Explorar with its filter on', () => {
  assert.equal(facetInExplore(JAPAN), '/explorar?pais=Q17')
  assert.equal(
    facetInExplore({ kind: 'studio', id: 'Q1' }),
    '/explorar?estudio=Q1',
  )
})

void test('no page has a kind or an id that is not one', () => {
  assert.deepEqual(facetOf(JAPAN), JAPAN)
  assert.equal(facetOf({ kind: 'toString', id: 'Q17' }), undefined)
  assert.equal(facetOf({ kind: 'country', id: 'Japão' }), undefined)
  assert.equal(facetOf(undefined), undefined)
})

void test('TMDB’s id is a studio’s page, and nothing else’s (#3819)', () => {
  const studio = { kind: 'studio', id: 'tmdb-company-601' } as const
  assert.deepEqual(facetOf(studio), studio)
  assert.equal(facetHref(studio), '/estudio/tmdb-company-601')
  assert.equal(facetOf({ ...studio, kind: 'country' }), undefined)
  assert.equal(facetOf({ ...studio, id: 'tmdb-person-601' }), undefined)
})

for (const [counts, words] of [
  [{ total: 126, shows: 0, seen: 15 }, '126 filmes, 12% vistos'],
  [{ total: 126, shows: 0, seen: null }, '126 filmes'],
  [{ total: 1260, shows: 3, seen: 1 }, '1.260 títulos, 1% vistos'],
  [{ total: 300, shows: 0, seen: 299 }, '300 filmes, 99% vistos'],
  [{ total: 9, shows: 9, seen: 0 }, '9 séries, nenhuma vista'],
  [{ total: 9, shows: 0, seen: 9 }, '9 filmes, todos vistos'],
  [{ total: 1, shows: 0, seen: 0 }, '1 filme, não visto'],
  [{ total: 0, shows: 0, seen: 0 }, 'Nenhum título'],
] as const)
  void test(`${JSON.stringify(counts)} is said as "${words}"`, () => {
    assert.equal(facetCount(counts), words)
  })
