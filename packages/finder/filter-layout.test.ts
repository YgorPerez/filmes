import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { pick, type Filters, type Group } from './discovery.ts'
import type { ExploreOptions } from './explore-chrome.ts'
import { discoveryGroups } from './filter-groups.ts'
import {
  EXPLORE_FILTERS,
  RELEASE_FILTERS,
  arrangeLine,
  chooseWritten,
  clearPage,
  excludesAny,
  filterLines,
  filterPage,
  filterRows,
  namedValues,
  openingOrder,
  pageOn,
  withoutServices,
} from './filter-layout.ts'

// Filtros as the Owner chose it (#3176, D23 of #3166): the lines open on the
// first screen and the rows of Mais filtros, once for every client.

const OPTIONS: ExploreOptions = {
  genres: [
    { id: 'Drama', label: 'Drama' },
    { id: 'Horror', label: 'Terror' },
  ],
  moods: ['leve'],
  countries: [{ id: 'Q155', label: 'Brasil' }],
  languages: [{ id: 'Q5146', label: 'português' }],
  services: [
    { id: 119, name: 'Prime Video' },
    { id: 8, name: 'Netflix' },
  ],
  awards: [{ id: 'Q179808', label: 'Palma de Ouro' }],
  curatedLists: [{ id: 'Q1204187', label: 'Criterion' }],
  tags: [{ name: 'heist', label: 'assalto' }],
  topRated: { size: 250 },
  serviceRow: [{ id: 8, name: 'Netflix', logo: null }],
}
const GROUPS = discoveryGroups(OPTIONS, [])

await test('Filtros opens on seven lines in one order, then five rows', () => {
  assert.deepEqual(
    filterLines(EXPLORE_FILTERS, GROUPS, {}).map((line) => [
      line.group.title,
      line.pattern,
      line.opens,
    ]),
    [
      ['Tipo', 'seats', false],
      ['Já vi', 'written', false],
      ['Gênero', 'seats', true],
      ['Clima', 'seats', true],
      ['Nota do IMDb', 'seats', false],
      ['Ano', 'seats', true],
      ['Onde assistir', 'seats', true],
    ],
  )
  assert.deepEqual(
    filterRows(EXPLORE_FILTERS, GROUPS, {}).map((row) => row.title),
    [
      'Prêmios e listas',
      'País e idioma',
      'Pessoas, saga e estúdio',
      'Tags',
      'Votos e classificação',
    ],
  )
})

const ALL_GROUPS = discoveryGroups(
  {
    ...OPTIONS,
    animeSources: [{ id: 'manga', label: 'Mangá' }],
    demographics: [{ id: 'seinen', label: 'Seinen' }],
    animeTags: [{ id: 'coming of age', label: 'amadurecimento' }],
  },
  [],
)

await test('the anime page groups source, demographic and tags and disappears without choices', () => {
  const page = (groups: readonly Group[]) =>
    filterPage(EXPLORE_FILTERS, groups, 'obra', {})
  assert.equal(page(GROUPS), undefined)
  assert.deepEqual(
    page(ALL_GROUPS)?.groups.map((g) => g.key),
    ['obra', 'publico', 'tag-anime'],
  )
  const tagsOnly = discoveryGroups(
    {
      ...OPTIONS,
      animeTags: [{ id: 'coming of age', label: 'amadurecimento' }],
    },
    [],
  )
  assert.deepEqual(
    page(tagsOnly)?.groups.map((g) => g.key),
    ['tag-anime'],
  )
  assert.ok(
    filterRows(EXPLORE_FILTERS, tagsOnly, {}).some((row) => row.key === 'obra'),
  )
})

await test('every filter of Explorar is on a line, on a page or the order', () => {
  const on = { servico: '8' }
  const placed = [
    ...filterLines(EXPLORE_FILTERS, ALL_GROUPS, on).map(
      (line) => line.group.key,
    ),
    ...['servico', ...EXPLORE_FILTERS.rows.map((row) => row.key)].flatMap(
      (key) =>
        filterPage(EXPLORE_FILTERS, ALL_GROUPS, key, on)!.groups.map(
          (g) => g.key,
        ),
    ),
    'ordem',
  ]
  assert.deepEqual(
    ALL_GROUPS.map((group) => group.key).filter((key) => !placed.includes(key)),
    [],
  )
})

await test('a group starts at Assistir com, and one switch takes the place of Já vi', () => {
  const groups = discoveryGroups(OPTIONS, [{ person: 'p2', name: 'Iara' }])
  const lines = filterLines(EXPLORE_FILTERS, groups, { grupo: 'p2' })
  assert.deepEqual(
    lines.slice(0, 3).map((line) => [line.group.key, line.pattern]),
    [
      ['grupo', 'seats'],
      ['tipo', 'seats'],
      ['visto', 'switch'],
    ],
  )
  // Her own list is no filter of a group.
  assert.deepEqual(
    filterPage(EXPLORE_FILTERS, groups, 'premio', {
      grupo: 'p2',
    })!.groups.map((group) => group.key),
    ['premio', 'curadoria', 'maior_nota'],
  )
})

await test('a visitor has no line of what she lacks, and no empty row', () => {
  const hers = GROUPS.filter(
    ({ key }) => !['visto', 'servico', 'oferta', 'lista', 'tag'].includes(key),
  )
  assert.deepEqual(
    filterLines(EXPLORE_FILTERS, hers, {}).map((line) => line.group.key),
    ['tipo', 'genero', 'clima', 'nota', 'decada'],
  )
  assert.equal(
    filterRows(EXPLORE_FILTERS, hers, {}).some((row) => row.key === 'tag'),
    false,
  )
})

await test('a row says what is on in all its filters, each in its own words', () => {
  const summary = (
    filters: Filters,
    key: string,
    found = [] as Group['options'],
  ) =>
    filterRows(EXPLORE_FILTERS, GROUPS, filters, found).find(
      (row) => row.key === key,
    )!.summary?.text
  assert.equal(summary({}, 'premio'), undefined)
  assert.equal(
    summary(
      { 'sem-premio': 'Q179808', curadoria: 'Q1204187', lista: 'sim' },
      'premio',
    ),
    'Criterion, Na minha lista, sem Palma de Ouro',
  )
  assert.equal(
    summary({ 'sem-votos': '10000', classificacao: '12' }, 'votos'),
    'Menos de 10 mil votos, Até 12 anos',
  )
  assert.equal(
    summary({ com: 'Q1' }, 'com', [{ value: 'Q1', label: 'Helena Prado' }]),
    'Helena Prado',
  )
})

await test('the page of Onde assistir has the offers once a service is on', () => {
  const keys = (filters: Filters) =>
    filterPage(EXPLORE_FILTERS, GROUPS, 'servico', filters)!.groups.map(
      (group) => group.key,
    )
  assert.deepEqual(keys({}), ['servico'])
  assert.deepEqual(keys({ 'sem-servico': '8' }), ['servico', 'oferta'])
})

await test("the Casa's services come before the others", () => {
  const services = GROUPS.find((group) => group.key === 'servico')!
  assert.deepEqual(
    services.options.map((option) => option.label),
    ['Netflix', 'Prime Video'],
  )
})

await test('the Notas read as marks, from the lowest', () => {
  const rating = GROUPS.find((group) => group.key === 'nota')!
  assert.deepEqual(
    rating.options.map((option) => option.label),
    ['6+', '7+', '7,5+', '8+', '8,5+', '9+', '9,5+'],
  )
})

await test('people, sagas, composers and studios share one search', () => {
  const page = filterPage(EXPLORE_FILTERS, GROUPS, 'com', {})!
  assert.equal(page.search, 'Buscar pessoa, saga ou estúdio')
  assert.deepEqual(
    page.groups.map((group) => group.key),
    ['com', 'saga', 'estudio', 'compositor'],
  )
  assert.equal(filterPage(EXPLORE_FILTERS, GROUPS, 'votos', {})!.search, null)
})

await test('the page of Tags starts with the switch for all of them (#3843)', () => {
  const page = filterPage(EXPLORE_FILTERS, GROUPS, 'tag', {})!
  assert.deepEqual(
    page.groups.map((group) => group.key),
    ['todas_tags', 'tag'],
  )
  const [together] = page.groups
  const on = pick({ tag: 'heist' }, together!, 'sim')
  // Kept before a second tag is chosen, and off with a second tap.
  assert.deepEqual(on, { tag: 'heist', todas_tags: 'sim' })
  assert.deepEqual(pick(on, together!, 'sim'), { tag: 'heist' })
  assert.deepEqual(clearPage(page, { ...on, nota: '7' }), { nota: '7' })
  const row = filterRows(EXPLORE_FILTERS, GROUPS, on).find(
    (each) => each.key === 'tag',
  )
  assert.equal(row?.summary?.text, 'assalto')
})

await test('Limpar on a page takes off that page alone', () => {
  const filters = {
    genero: 'Drama',
    servico: '8',
    oferta: 'aluguel',
    nota: '7',
  }
  const page = filterPage(EXPLORE_FILTERS, GROUPS, 'servico', filters)!
  assert.equal(pageOn(page, filters), true)
  const cleared = clearPage(page, filters)
  assert.deepEqual(cleared, { genero: 'Drama', nota: '7' })
  assert.equal(pageOn(page, cleared), false)
})

await test('Já vi is chosen by name, and Tanto faz is none', () => {
  const seen = GROUPS.find((group) => group.key === 'visto')!
  const on = chooseWritten(seen, { genero: 'Drama' }, 'nao')
  assert.deepEqual(on, { genero: 'Drama', visto: 'nao' })
  assert.deepEqual(chooseWritten(seen, on, 'nao'), on)
  assert.deepEqual(chooseWritten(seen, on, null), { genero: 'Drama' })
})

await test('what is on beyond the first values comes first, the rest as it was', () => {
  const values = ['a', 'b', 'c', 'd', 'e']
  const on =
    (...which: string[]) =>
    (value: string) =>
      which.includes(value)
  assert.deepEqual(openingOrder(values, on('b', 'e'), 3), [
    'e',
    'a',
    'b',
    'c',
    'd',
  ])
  assert.deepEqual(openingOrder(values, on('a'), 3), values)
})

await test('a line keeps in view all that is on, however few fit', () => {
  const values = ['a', 'b', 'c', 'd', 'e']
  const on = (value: string) => ['c', 'e'].includes(value)
  assert.deepEqual(
    arrangeLine(values, on, () => 3),
    { values: ['c', 'e', 'a', 'b', 'd'], fit: 3 },
  )
  assert.deepEqual(
    arrangeLine(values, on, () => 5),
    { values, fit: 5 },
  )
})

await test('the line of the taps goes once something was excluded', () => {
  assert.equal(excludesAny({ genero: 'Drama', visto: 'nao' }), false)
  assert.equal(excludesAny({ 'sem-nota': '7' }), true)
})

await test('the count leaves the streaming services out', () => {
  assert.deepEqual(
    withoutServices({ genero: 'Drama', servico: '8', 'sem-servico': '119' }),
    { genero: 'Drama' },
  )
})

await test('Lançamentos has only its own filters, in the same order', () => {
  const group = (key: string): Group => ({ key, title: key, options: [] })
  const own = ['genero', 'onde', 'prevista', 'lista', 'visto'].map(group)
  assert.deepEqual(
    filterLines(RELEASE_FILTERS, own, {}).map((line) => line.group.key),
    ['visto', 'genero', 'prevista', 'onde', 'lista'],
  )
  assert.deepEqual(filterRows(RELEASE_FILTERS, own, {}), [])
})

await test('a name goes only with the filter it is on in', () => {
  const names = [{ value: 'Q1', label: 'Fernanda Torres' }]
  const [people, sagas] = ['com', 'saga'].map((key) => {
    const group = GROUPS.find((each) => each.key === key)
    assert.ok(group)
    return namedValues(group, { com: 'Q1' }, names)
  })
  assert.deepEqual(people, [
    { value: 'Q1', label: 'Fernanda Torres', state: 'include' },
  ])
  assert.deepEqual(sagas, [])
})
