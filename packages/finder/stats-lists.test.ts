import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  entryRow,
  listsOf,
  progressRing,
  type StatsEntry,
} from './stats-lists.ts'

// The lists of the Estatísticas, on every client (#3194, spec #3166, D26).

const OWN = { own: true, name: 'Olga', kind: 'all', year: null } as const

const entry = (key: string, over: Partial<StatsEntry> = {}): StatsEntry => ({
  key,
  label: 'Helena Prado',
  titles: 9,
  rated: 9,
  mean: 8.6,
  progress: null,
  ...over,
})

const progress = (
  key: string,
  titles: number,
  total: number,
  over: Partial<NonNullable<StatsEntry['progress']>> = {},
) =>
  entry(key, {
    label: 'na Criterion Collection',
    titles,
    progress: { kind: 'lists', total, by: null, current: null, ...over },
  })

await test('who and what appears most, only the ones with something', () => {
  const found = listsOf(['genres', 'directors', 'studios', 'moods'], true)

  assert.deepEqual(
    found.who.map(({ label }) => label),
    ['Diretores', 'Estúdios'],
  )
  assert.deepEqual(
    found.what.map(({ label }) => label),
    ['Gêneros', 'Climas', 'Décadas'],
  )
  assert.equal(listsOf(['genres'], false).what.length, 1)
})

await test('a row says how many and her mean', () => {
  const row = entryRow(entry('directors/Q1'), OWN)

  assert.deepEqual(
    [row.name, row.count, row.caption],
    [
      'Helena Prado',
      '9 títulos',
      'Helena Prado: 9 títulos, média 4,3 de 5 estrelas',
    ],
  )
  const alone = entryRow(entry('studios/Q1', { titles: 1, mean: null }), {
    ...OWN,
    kind: 'films',
  })
  assert.equal(alone.caption, 'Helena Prado: 1 filme')
  const spoken = entryRow(entry('languages/Q1', { label: 'língua hindi' }), OWN)
  assert.equal(spoken.name, 'Hindi')
})

await test('a ring counts to its total, and names both sides', () => {
  const ring = progressRing(progress('lists/Q1', 8, 1654), OWN)

  assert.deepEqual(
    [ring.name, ring.count, ring.of, ring.caption],
    [
      'Criterion Collection',
      '8',
      'de 1.654',
      'Criterion Collection: 8 de 1.654',
    ],
  )
  assert.deepEqual(
    ring.sides.map(({ key, label, caption }) => [key, label, caption]),
    [
      ['lists/Q1/left', 'Faltam 1.646', 'Criterion Collection: faltam 1.646'],
      ['lists/Q1/seen', 'Vistos 8', 'Criterion Collection: vistos 8'],
    ],
  )
})

await test('a finished ring has one side, an untouched one the other', () => {
  const sides = (seen: number, total: number) =>
    progressRing(progress('series/Q1', seen, total), OWN).sides.map(
      ({ label }) => label,
    )

  assert.deepEqual(sides(3, 3), ['Vistos 3'])
  assert.deepEqual(sides(0, 2), ['Faltam 2'])
  assert.deepEqual(sides(1, 2), ['Falta 1', 'Visto 1'])
  assert.equal(progressRing(progress('series/Q1', 3, 3), OWN).note, 'Completa')
})

await test('in a year, the rest was not seen in it', () => {
  const ring = progressRing(progress('lists/Q1', 1, 3), { ...OWN, year: 2025 })

  assert.deepEqual(
    ring.sides.map(({ label }) => label),
    ['Não vistos em 2025: 2', 'Visto em 2025: 1'],
  )
})

await test('the lists the engine leaves without a name have one', () => {
  const name = (key: string, over = {}) =>
    progressRing({ ...progress(key, 1, 250, over), label: '' }, OWN)

  assert.equal(name('lists/top-rated').name, 'Maiores notas do IMDb')
  const watchlist = name('filmLists/watchlist', {
    kind: 'filmLists',
    current: 12,
  })
  assert.equal(watchlist.name, 'Watchlist')
  assert.equal(watchlist.note, '12 na lista agora')
  assert.equal(
    progressRing(
      progress('filmLists/a', 1, 2, { kind: 'filmLists', by: 'Beto' }),
      OWN,
    ).note,
    'De Beto',
  )
})
