import { expect, test } from 'vite-plus/test'
import { exploreRouteSearch, highlightOf } from './explore-search'

test('a Destaque of its own keeps only its filters, and anything else is the Galeria', () => {
  const releases = exploreRouteSearch({
    destaque: 'lancamentos',
    onde: 'cinema',
    ordem: 'data',
    tipo: 'serie',
    decada: '1990',
  })
  expect(releases).toEqual({
    destaque: 'lancamentos',
    tipo: 'serie',
    onde: 'cinema',
    ordem: 'data',
  })
  expect(exploreRouteSearch({ destaque: 'chegou', genero: 'Drama' })).toEqual({
    destaque: 'chegou',
  })
  const gallery = exploreRouteSearch({ destaque: 'outro', genero: 'Drama' })
  expect(gallery).toEqual({ genero: 'Drama' })
  expect(highlightOf(releases)).toBe('lancamentos')
  expect(highlightOf(gallery)).toBeUndefined()
})
