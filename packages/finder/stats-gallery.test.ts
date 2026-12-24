import { test } from 'node:test'
import assert from 'node:assert/strict'
import { linkFilters } from './explore-link.ts'
import { galleryHref } from './filter-query.ts'
import { galleryOf } from './stats-gallery.ts'

// "Ver na Galeria" of the Estatísticas in the app (#3195): the Explorar of the phone and the TV takes what the site's
// does.

const hers = { own: true, kind: 'all' } as const

const filtersOf = (of: string) => {
  const search = galleryOf(of, hers)
  return search && linkFilters(galleryHref(search).split('?')[1] ?? '')
}

await test('the lists of the page open in the Explorar of the app, with every filter', () => {
  assert.deepEqual(filtersOf('genres/Drama'), { genero: 'Drama' })
  assert.deepEqual(filtersOf('decade:1990'), { decada: '1990' })
  assert.deepEqual(filtersOf('awards/Q102427/left'), {
    premio: 'Q102427',
    visto: 'nao',
  })
  for (const of of [
    'directors/Q1',
    'composers/Q1',
    'studios/Q1',
    'countries/Q155',
    'languages/Q5146',
    'themes/viagem-no-tempo',
    'moods/leve',
    'lists/Q1',
    'lists/top-rated',
    'series/Q1',
  ])
    assert.ok(filtersOf(of), of)
})

await test('a month has no place in Explorar', () => {
  assert.equal(filtersOf('month:11'), null)
})
