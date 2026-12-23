import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DIARY, diaryMonths, entryLabel } from './diary.ts'

const watch = (id: string, day: string | null) => ({ id, day })

await test('the Diário gathers by month, newest first, and what has no day stands at the end', () => {
  assert.deepEqual(
    diaryMonths([
      watch('a', '2026-12-20'),
      watch('b', '2026-12-01'),
      watch('c', '2025-12-31'),
      watch('d', null),
      watch('e', null),
    ]).map(({ title, items }) => [title, items.map(({ id }) => id)]),
    [
      ['Dezembro de 2026', ['a', 'b']],
      ['Dezembro de 2025', ['c']],
      ['Sem data', ['d', 'e']],
    ],
  )
  assert.deepEqual(diaryMonths([]), [])
})

await test('a poster says the title, the day, the Nota and what only she sees', () => {
  const entry = {
    title: 'O Farol de Areia',
    year: 2012,
    day: '2026-11-20',
    rating: 9,
    rewatch: true,
    visibility: 'private' as const,
  }
  assert.equal(
    entryLabel(entry),
    'O Farol de Areia (2012), 20 nov 2026, 4,5 de 5 estrelas, revisto, só você',
  )
  assert.equal(
    entryLabel({
      ...entry,
      year: null,
      day: null,
      rating: null,
      rewatch: false,
      visibility: 'public',
    }),
    'O Farol de Areia, sem data',
  )
})

await test('an imported entry says where to change it', () => {
  assert.equal(DIARY.readOnly('letterboxd'), 'Veio do Letterboxd: mude lá.')
  assert.equal(DIARY.readOnly('other'), 'Veio de um import: mude lá.')
  assert.equal(DIARY.source('session'), 'numa Sessão')
})
