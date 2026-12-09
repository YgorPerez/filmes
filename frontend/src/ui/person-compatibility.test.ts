// The Compatibilidade's line of two Notas.
import { expect, it } from 'vite-plus/test'
import { COMPATIBILITY } from './person-compatibility.copy'

it('writes a half Nota with a comma, as Brazil does (#1098)', () => {
  expect(COMPATIBILITY.ratings('Você', 8.5, 'Lilise', 8.5)).toBe(
    'Você 8,5 · Lilise 8,5',
  )
  expect(COMPATIBILITY.ratings('Você', 9, 'Lilise', 7.5)).toBe(
    'Você 9 · Lilise 7,5',
  )
})
