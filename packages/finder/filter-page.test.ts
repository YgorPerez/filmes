import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { pick, type Filters, type Group } from './discovery.ts'
import { discoveryGroups } from './filter-groups.ts'
import { EXPLORE_FILTERS, filterPage, fitting } from './filter-layout.ts'
import { pageSections, partSections } from './filter-page.ts'
import { longParts } from './long-list.ts'
import { groupAsOn, namedOptions } from './option-names.ts'
import { tagParts, type TagMenu } from './tag-menu.ts'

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

// The page of tags (#3371): the most used, then every group.
const MENU: TagMenu = {
  total: 1283,
  top: [{ value: 'violence', label: 'violência' }],
  groups: [
    {
      id: 'themes',
      title: 'Temas',
      total: 266,
      tags: [
        { value: 'violence', label: 'violência' },
        { value: 'love', label: 'amor' },
      ],
    },
    {
      id: 'places',
      title: 'Lugares e países',
      total: 1,
      tags: [{ value: 'japan', label: 'Japão' }],
    },
  ],
}

const tagsOn = (filters: Filters, opened = filters, narrowed = false) => {
  const group = GROUPS.find(({ key }) => key === 'tag')!
  const asked = { opened, found: [] }
  return partSections(group, tagParts(MENU, narrowed), filters, asked)
}

await test('the tags open with the most used and how many there are, then their groups', () => {
  const [top, ...groups] = tagsOn({})
  assert.equal(top?.title, 'Mais usadas')
  assert.match(top?.hint ?? '', /^1\.283 tags ao todo/)
  assert.deepEqual(
    groups.map(({ title, rest, values }) => [title, rest, values.length]),
    [
      ['Temas', 264, 2],
      ['Lugares e países', 0, 1],
    ],
  )
  assert.match(tagsOn({}, {}, true)[0]?.hint ?? '', /filtros que você escolheu/)
})

await test('a tag on is said wherever it shows, and comes first when no group shows it', () => {
  const states = (filters: Filters) =>
    tagsOn(filters).map(({ values }) =>
      values
        .filter(({ state }) => state !== 'none')
        .map(({ label, state }) => label + ' ' + state),
    )
  assert.deepEqual(states({ tag: 'violence', 'sem-tag': 'japan' }), [
    ['violência include', 'Japão exclude'],
    ['violência include'],
    ['Japão exclude'],
  ])
  assert.deepEqual(states({ tag: 'heist' })[0], ['heist include'])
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

// País and Idioma (#3372): the ones with the most titles, then every letter.
const LONG: Group = {
  key: 'idioma',
  exclude: 'sem-idioma',
  title: 'Idioma original',
  letters: true,
  options: [
    {
      value: 'Q1860',
      label: 'inglês',
      also: [{ value: 'Q7976', label: 'inglês americano' }],
    },
    ...Array.from({ length: 12 }, (_, i) => ({
      value: `Q${i}`,
      label: `b${i}`,
    })),
    { value: 'Q13955', label: 'árabe' },
    { value: 'Q8752', label: 'basco' },
  ],
}
const longOn = (open: boolean, filters: Filters = {}, letter?: string) => {
  const group = groupAsOn(LONG, [filters])
  const asked = { opened: filters, found: [] }
  return partSections(group, longParts(group, open, letter), filters, asked)
}
const labelsOf = (section?: { values: readonly { label: string }[] }) =>
  section?.values.map(({ label }) => label)

await test('a long list opens with the common ones and says how many there are', () => {
  const [common, ...others] = longOn(false)
  assert.deepEqual(others, [])
  assert.equal(common?.values.length, 12)
  assert.match(common?.hint ?? '', /^15 ao todo/)
  assert.equal(common?.rest, 15)
})

await test('all of it comes by letter, whatever the accents', () => {
  const [common, ...letters] = longOn(true)
  assert.equal(common?.rest, 0)
  assert.deepEqual(
    letters.map(({ title, under }) => [title, under]),
    ['A', 'B', 'I'].map((letter) => [letter, 'Idioma original']),
  )
  assert.deepEqual(labelsOf(letters[0]), ['árabe'])
  assert.equal(labelsOf(letters[1])?.at(-1), 'basco')
})

await test('the TV shows one letter at a time, the first as it opens', () => {
  const [, first] = longOn(true, {}, '')
  assert.deepEqual(first?.letters, ['A', 'B', 'I'])
  assert.deepEqual(labelsOf(first), ['árabe'])
  assert.deepEqual(labelsOf(longOn(true, {}, 'I')[1]), ['inglês'])
})

await test('an old link to a variant has its language on, and a tap takes it off', () => {
  const old = { idioma: 'Q7976' }
  const on = longOn(false, old)[0]?.values.filter(
    ({ state }) => state !== 'none',
  )
  assert.deepEqual(on, [{ value: 'Q7976', label: 'inglês', state: 'include' }])
  const group = groupAsOn(LONG, [old])
  assert.deepEqual(pick(pick(old, group, 'Q7976'), group, 'Q7976'), {})
})

await test('a search finds a language by the name of a variant', () => {
  const page = {
    key: 'pais',
    title: 'País e idioma',
    groups: [LONG],
    search: '',
  }
  const asked = { text: 'AMERICANO', opened: {}, found: [] }
  assert.deepEqual(labelsOf(pageSections(page, {}, asked)[0]), ['inglês'])
})

await test('two a search finds under one name say a title of theirs, and the chip only the name (#3820)', () => {
  const named = (id: string, label: string, title: string) => ({
    id,
    label,
    knownFor: [{ title }],
  })

  assert.deepEqual(
    namedOptions([
      named('Q1', 'José Lima', 'Maré'),
      named('tmdb-person-2', 'Jose Lima', 'Sal'),
      named('Q3', 'Rita Lobo', 'Cais'),
    ]),
    [
      { value: 'Q1', label: 'José Lima (Maré)', chip: 'José Lima' },
      { value: 'tmdb-person-2', label: 'Jose Lima (Sal)', chip: 'Jose Lima' },
      { value: 'Q3', label: 'Rita Lobo' },
    ],
  )
})
