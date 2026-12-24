import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { Filters, Group } from './discovery.ts'
import { discoveryGroups } from './filter-groups.ts'
import { EXPLORE_FILTERS, filterPage, fitting } from './filter-layout.ts'
import { pageSections } from './filter-page.ts'

// A page of Filtros (#3177, D23 of #3166), read the same way by the site, the
// phone and the TV: its filters, what her search leaves and what it finds.

const same = (...names: string[]) => names.map((id) => ({ id, label: id }))
const GROUPS: readonly Group[] = discoveryGroups(
  {
    genres: same(...Array.from({ length: 14 }, (_, i) => `Gênero ${i}`)),
    moods: [],
    countries: same('Brasil', 'França'),
    languages: same('português', 'francês'),
    services: [],
    awards: [],
    curatedLists: [],
    tags: [],
    topRated: { size: 250 },
  },
  [],
)

const sections = (
  key: string,
  filters: Filters,
  asked: Partial<Parameters<typeof pageSections>[2]> = {},
) => {
  const page = filterPage(EXPLORE_FILTERS, GROUPS, key, filters)
  assert.ok(page)
  return pageSections(page, filters, {
    text: '',
    opened: filters,
    found: [],
    ...asked,
  }).map(({ group, named, values }) => ({
    key: group.key,
    named,
    labels: values.map((value) => value.label),
  }))
}

await test('a page heads each of its filters, but the one its title names', () => {
  assert.deepEqual(sections('pais', {}), [
    { key: 'pais', named: false, labels: ['Brasil', 'França'] },
    { key: 'idioma', named: false, labels: ['português', 'francês'] },
  ])
  assert.equal(sections('genero', {})[0]?.named, true)
})

await test('one search narrows all the filters of a page, whatever the accents', () => {
  const left = (text: string) =>
    sections('pais', {}, { text }).map(({ labels }) => labels)
  assert.deepEqual(left('fran'), [['França'], ['francês']])
  assert.deepEqual(left('frances'), [['francês']])
})

await test('a value on far down its list opens the page, and stays there', () => {
  const on = { genero: 'Gênero 13' }
  const first = (filters: Filters, opened: Filters) =>
    sections('genero', filters, { opened })[0]?.labels[0]
  assert.equal(first(on, on), 'Gênero 13')
  assert.equal(first({}, on), 'Gênero 13')
  assert.equal(first(on, {}), 'Gênero 0')
})

await test('what a search finds shows under the filter it is of', () => {
  const answer = new Map([
    ['com', [{ value: 'Q1', label: 'Fernanda Torres' }]],
    ['estudio', []],
  ])
  assert.deepEqual(sections('com', {}, { text: 'torres', answer }), [
    { key: 'com', named: false, labels: ['Fernanda Torres'] },
  ])
})

await test('a line fits the chips its room holds', () => {
  const widths = new Map([
    ['a', 100],
    ['b', 100],
    ['c', 100],
  ])
  const of = (room: number, lines = 1) =>
    fitting(['a', 'b', 'c'], { widths, room, gap: 8, lines })
  assert.equal(of(208), 2)
  assert.equal(of(207), 1)
  assert.equal(of(316), 3)
  assert.equal(of(208, 2), 3)
})
