import { expect, test } from 'vite-plus/test'
import { tabOfAnchor } from './film-sections'

test.each([
  'sinopse',
  'por-que',
  'onde-assistir',
  'videos',
  'ficha',
  'estreias',
  'outros-titulos',
])('#%s leads to Sobre', (id) => expect(tabOfAnchor(id)).toBe('about'))

test('an address no section has opens no tab', () =>
  expect(tabOfAnchor('nada')).toBeNull())

test('a direct link to showtimes opens No cinema', () =>
  expect(tabOfAnchor('no-cinema')).toBe('cinema'))
