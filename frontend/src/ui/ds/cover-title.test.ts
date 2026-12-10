import { expect, test } from 'vite-plus/test'
import { coverWordStyle } from './cover-title'

test('the cover sizes its type by the title’s longest word', () => {
  expect(coverWordStyle('O Farol de Areia')).toEqual({ '--cover-word': 5 })
  expect(coverWordStyle('Casablanca')).toEqual({ '--cover-word': 10 })
  expect(coverWordStyle('')).toEqual({ '--cover-word': 1 })
})
