import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  CLOSED_FILTERS,
  back,
  facetSummary,
  FILTER_WORDS,
  OPEN_VALUES,
  openValues,
  openFacet,
  openFilters,
} from './filter-navigation.ts'

// Spec #2709 D7 (#2717): the phone's filters are two full screens, the
// facets and one facet; Back goes up one level.

await test('Filtros opens the facets, a facet opens over them, and Back pops one level at a time', () => {
  const facets = openFilters()
  assert.deepEqual(facets, { level: 'facets' })
  const genres = openFacet(facets, 'genres')
  assert.deepEqual(genres, { level: 'facet', facet: 'genres' })
  assert.deepEqual(back(genres), { level: 'facets' })
  assert.deepEqual(back(back(genres)), CLOSED_FILTERS)
  assert.deepEqual(back(CLOSED_FILTERS), CLOSED_FILTERS)
})

await test('a quick chip opens straight into its facet, and Back still goes to the facets', () => {
  const genres = openFilters('genres')
  assert.deepEqual(genres, { level: 'facet', facet: 'genres' })
  assert.deepEqual(back(genres), { level: 'facets' })
})

await test('a facet opens only from the facets', () => {
  assert.deepEqual(openFacet(CLOSED_FILTERS, 'genres'), CLOSED_FILTERS)
})

await test('the facet line says what is on: the included, then the excluded, at most three names', () => {
  const genres = [
    { value: 'Drama', label: 'Drama' },
    { value: 'Comedy', label: 'Comédia' },
    { value: 'Horror', label: 'Terror' },
    { value: 'War', label: 'Guerra' },
  ]
  const line = (on: Parameters<typeof facetSummary>[1]) =>
    facetSummary(genres, on)
  assert.equal(line({}), null)
  assert.equal(line({ Horror: 'exclude' })?.text, 'sem Terror')
  // The screen strikes the excluded one; a screen reader hears "sem".
  assert.deepEqual(line({ Horror: 'exclude', Drama: 'include' }), {
    picks: [
      { label: 'Drama', excluded: false },
      { label: 'Terror', excluded: true },
    ],
    rest: 0,
    text: 'Drama, sem Terror',
  })
  assert.equal(
    line({
      Drama: 'include',
      Comedy: 'include',
      Horror: 'exclude',
      War: 'exclude',
    })?.text,
    'Drama, Comédia, sem Terror +1',
  )
  // A value the list does not name yet (a person found by search) goes
  // by its id until its name comes.
  assert.equal(line({ Q1: 'include' })?.text, 'Q1')
})

await test('an open facet shows its first values, and any on beyond them', () => {
  const values = Array.from({ length: OPEN_VALUES + 3 }, (_, i) => i)
  assert.deepEqual(
    openValues(values, (n) => n === 14),
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 14],
  )
  const few = values.slice(0, OPEN_VALUES)
  assert.deepEqual(
    openValues(few, () => false),
    few,
  )
})

await test('a section says how many are set', () => {
  assert.equal(FILTER_WORDS.groupCount(1, 0), '1 escolhido')
  assert.equal(FILTER_WORDS.groupCount(2, 1), '2 escolhidos · 1 excluído')
  assert.equal(FILTER_WORDS.moreOn(1), '1 ligado')
  assert.equal(FILTER_WORDS.moreOn(3), '3 ligados')
})
