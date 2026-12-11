// The groups of the list filters' sheet (#989): what each offers, the
// values on that it does not list, and the searches of tags and people.
import { expect, it, vi } from 'vite-plus/test'
import type { ListOptions } from '#/content/list-filter-params'
import { findPeople, listGroups } from './list-filter-groups'

const tagAnswer = vi.hoisted(() => ({ value: {} as unknown }))
const catalogAnswer = vi.hoisted(() => ({ value: null as unknown }))

vi.mock('#/content/tag-search', () => ({
  searchTagsFor: () => Promise.resolve(tagAnswer.value),
}))
vi.mock('./kit/film-search', () => ({
  searchCatalog: () => Promise.resolve(catalogAnswer.value),
}))

const OPTIONS: ListOptions = {
  genres: [{ id: 'Drama', label: 'Drama', count: 3 }],
  moods: ['leve'],
  countries: [{ id: 'Q155', label: 'Brasil', count: 2 }],
  languages: [
    { id: 'Q5146', label: 'Língua portuguesa', count: 2 },
    { id: 'Q1860', label: 'inglês', count: 1 },
  ],
  services: [{ id: 8, name: 'Netflix', logo: null }],
  awards: [{ id: 'Q179808', label: 'Palma de Ouro', won: 1, nominated: 2 }],
  curatedLists: [{ id: 'criterion', label: 'Criterion', count: 1 }],
  tags: [
    // A tag with a genre's name is the genre's: it does not show twice.
    { name: 'drama', label: 'Drama', count: 4 },
    { name: 'leve', label: null, count: 2 },
    { name: 'time loop', label: 'loop temporal', count: 3 },
    { name: 'heist', label: null, count: 2 },
  ],
} as unknown as ListOptions

it('says a language of "idioma", in the masculine (#1556)', () => {
  const labels = (names: readonly string[]) =>
    listGroups(
      {
        ...OPTIONS,
        languages: names.map((label, i) => ({ id: `Q${i}`, label, films: 1 })),
      },
      {},
      {},
      ['languages'],
    )[0]?.options.map((o) => o.label)
  expect(
    labels([
      'língua turca',
      'Língua alemã',
      'língua espanhola',
      'língua persa',
      'Língua tâmil',
      'hindi',
    ]),
  ).toEqual(['turco', 'alemão', 'espanhol', 'persa', 'tâmil', 'hindi'])
})

const group = (id: string, state = {}, learned = {}) =>
  listGroups(OPTIONS, state, learned).find((g) => g.id === id)!

it('offers each group, the language without its "língua" and the tags another group has left out', () => {
  expect(group('languages').options.map((o) => o.label)).toEqual([
    'português',
    'inglês',
  ])
  expect(group('tags').options).toEqual([
    { value: 'time loop', label: 'loop temporal' },
    { value: 'heist', label: 'heist' },
  ])
  expect(group('services').options).toEqual([{ value: '8', label: 'Netflix' }])
  expect(group('services')).toMatchObject({ uncounted: true })
  expect(group('decades').options[0]?.value).toBe('2020')
  expect(group('people').options).toEqual([])
  expect(
    listGroups(OPTIONS, {}, {}, ['moods', 'awards']).map((g) => g.id),
  ).toEqual(['moods', 'awards'])
})

it('names a value on that the group does not list: learned, a nominee, else itself', () => {
  expect(
    group(
      'people',
      { people: { Q1: 'include', Q2: 'exclude' } },
      { people: { Q1: 'Stanley Kubrick' } },
    ).options,
  ).toEqual([
    { value: 'Q1', label: 'Stanley Kubrick' },
    { value: 'Q2', label: 'Q2' },
  ])
  expect(
    group('awards', {
      awards: {
        'Q179808-indicado': 'include',
        'Q1-indicado': 'include',
        Q179808: 'exclude',
      },
    }).options.slice(0, 3),
  ).toEqual([
    { value: 'Q179808-indicado', label: 'Palma de Ouro (indicados)' },
    { value: 'Q1-indicado', label: 'Q1 (indicados)' },
    { value: 'Q179808', label: 'Palma de Ouro' },
  ])
})

it('searches the tags and the people, and finds nothing when the search did not answer', async () => {
  const tags = group('tags').search!
  tagAnswer.value = {
    found: [
      { name: 'feel-good', label: 'para se sentir bem' },
      { name: 'noir', label: null },
    ],
  }
  expect(await tags.find('fe')).toEqual([
    { value: 'feel-good', label: 'para se sentir bem' },
    { value: 'noir', label: 'noir' },
  ])
  tagAnswer.value = { error: 'unavailable' }
  expect(await tags.find('fe')).toEqual([])

  const people = group('people').search!
  expect(people.find).toBe(findPeople)
  catalogAnswer.value = {
    found: { people: [{ id: 'Q1', label: 'Stanley Kubrick' }] },
  }
  expect(await findPeople('kub')).toEqual([
    { value: 'Q1', label: 'Stanley Kubrick' },
  ])
  catalogAnswer.value = null
  expect(await findPeople('kub')).toEqual([])
  catalogAnswer.value = { error: 'short' }
  expect(await findPeople('k')).toEqual([])
})
