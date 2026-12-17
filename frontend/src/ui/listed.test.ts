import { expect, test } from 'vite-plus/test'
import { listed } from './listed'

test('a list in words: "a, b e c", or "ou" for the choices', () => {
  expect(listed([])).toBe('')
  expect(listed(['Trakt de Teo'])).toBe('Trakt de Teo')
  expect(listed(['Trakt', 'Letterboxd'])).toBe('Trakt e Letterboxd')
  expect(listed(['Ana', 'Bia', 'Caio'])).toBe('Ana, Bia e Caio')
  expect(listed(['leve', 'tenso', 'sombrio'], 'ou')).toBe(
    'leve, tenso ou sombrio',
  )
})
