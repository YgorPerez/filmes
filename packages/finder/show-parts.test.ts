import { expect, test } from 'vite-plus/test'
import { absoluteText, partPlace, partSeen, type Part } from './show-parts.ts'

const part: Part = {
  label: 'Temporada 3, parte 2',
  from: { season: 3, number: 13 },
  to: { season: 3, number: 15 },
  absolute: { from: 50, to: 52 },
  year: 2019,
  endYear: 2019,
  episodes: ['tt1', 'tt2', 'tt3'],
  rating: null,
}

test('a part says where it is, with the absolute numbers only in a show of more than one season', () => {
  expect(partPlace(part, 4)).toBe('T3E13 a T3E15 · nº 50 a 52 · 2019')
  expect(partPlace({ ...part, endYear: 2020 }, 1)).toBe(
    'T3E13 a T3E15 · 2019–2020',
  )
  expect(
    partPlace(
      { ...part, to: part.from, absolute: { from: 50, to: 50 }, year: null },
      4,
    ),
  ).toBe('T3E13 · nº 50')
})

test('a part says how much of it she watched', () => {
  expect(partSeen(part, new Set(['tt9']))).toBe('3 episódios')
  expect(partSeen(part, new Set(['tt1', 'tt3']))).toBe('2 de 3 vistos')
  expect(partSeen(part, new Set(part.episodes))).toBe('Vista')
})

test('an Episódio says its absolute number only where it is not the one of the season', () => {
  expect(absoluteText(26, 2)).toBe('Nº 26 na série')
  expect(absoluteText(26, 1)).toBeNull()
  expect(absoluteText(undefined, 2)).toBeNull()
})
