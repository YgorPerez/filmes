import { expect, test } from 'vite-plus/test'
import { drawnFilms, tipPath, tipSearch, tipWhere } from './tip-address'

test('the query keeps each part only in its own shape', () => {
  expect(
    tipSearch({ tipo: 'serie', clima: 'leve', onde: 8, fora: 'tt1,tt22' }),
  ).toEqual({ tipo: 'serie', clima: 'leve', onde: '8', fora: 'tt1,tt22' })
  expect(
    tipSearch({ tipo: 'livro', clima: '', onde: 'casa:', fora: 'tt1;x' }),
  ).toEqual({})
})

test('the path writes only what was chosen', () => {
  expect(tipPath()).toBe('/dica')
  expect(tipPath({ tipo: 'filme', clima: 'pra pensar' })).toBe(
    '/dica?tipo=filme&clima=pra+pensar',
  )
})

test('where: a Casa, a service or anywhere', () => {
  expect(tipWhere('casa:casa-do-bruno')).toEqual({ household: 'casa-do-bruno' })
  expect(tipWhere('8')).toEqual({ service: 8 })
  expect(tipWhere('tanto-faz')).toBeNull()
  expect(drawnFilms({ fora: 'tt1,tt2' })).toEqual(['tt1', 'tt2'])
  expect(drawnFilms({})).toEqual([])
})
