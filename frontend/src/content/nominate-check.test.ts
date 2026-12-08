// The films an Indicação's check takes (#1077): IMDb ids only, each once,
// at most one search's.
import { expect, it } from 'vite-plus/test'
import { checkFilms } from './nominate-check'

it('keeps IMDb ids, each once, in order', () => {
  expect(checkFilms(['tt1', 'x', 'tt2', 'tt1', 3, 'Q1'])).toEqual([
    'tt1',
    'tt2',
  ])
  expect(checkFilms('tt1')).toEqual([])
})

it('takes at most one search', () => {
  const many = Array.from({ length: 40 }, (_, i) => `tt${i}`)
  expect(checkFilms(many)).toHaveLength(30)
})
