import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  CLOSED_FILTERS,
  back,
  facetSummary,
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
  assert.equal(facetSummary(genres, {}), null)
  assert.equal(facetSummary(genres, { Horror: 'exclude' }), 'sem Terror')
  assert.equal(
    facetSummary(genres, { Horror: 'exclude', Drama: 'include' }),
    'Drama, sem Terror',
  )
  assert.equal(
    facetSummary(genres, {
      Drama: 'include',
      Comedy: 'include',
      Horror: 'exclude',
      War: 'exclude',
    }),
    'Drama, Comédia, sem Terror +1',
  )
  // A value the list does not name yet (a person found by search) goes
  // by its id until its name comes.
  assert.equal(facetSummary(genres, { Q1: 'include' }), 'Q1')
})
