import assert from 'node:assert/strict'
import { test } from 'node:test'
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

void test('a part says where it is, with the absolute numbers only in a show of more than one season', () => {
  assert.equal(partPlace(part, 4), 'T3E13 a T3E15 · nº 50 a 52 · 2019')
  assert.equal(
    partPlace({ ...part, endYear: 2020 }, 1),
    'T3E13 a T3E15 · 2019–2020',
  )
  assert.equal(
    partPlace(
      { ...part, to: part.from, absolute: { from: 50, to: 50 }, year: null },
      4,
    ),
    'T3E13 · nº 50',
  )
})

void test('a part says how much of it she watched', () => {
  assert.equal(partSeen(part, new Set(['tt9'])), '3 episódios')
  assert.equal(partSeen(part, new Set(['tt1', 'tt3'])), '2 de 3 vistos')
  assert.equal(partSeen(part, new Set(part.episodes)), 'Vista')
})

void test('an Episódio says its absolute number only where it is not the one of the season', () => {
  assert.equal(absoluteText(26, 2), 'Nº 26 na série')
  assert.equal(absoluteText(26, 1), null)
  assert.equal(absoluteText(undefined, 2), null)
})
