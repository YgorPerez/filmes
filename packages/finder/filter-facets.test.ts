import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { pick, type Group } from './discovery.ts'
import { exploreChrome, type ExploreOptions } from './explore-chrome.ts'
import {
  FILTER_SCREEN_WORDS,
  clearAll,
  clearFacet,
  facetValues,
  shownChip,
} from './filter-facets.ts'
import { discoveryGroups } from './filter-groups.ts'

// One filter of Filtros on every client (#2770, #3176): its values, included
// or excluded, and how it goes off.

const GENRES: Group = {
  key: 'genero',
  title: 'Gênero',
  exclude: 'sem-genero',
  options: [
    { value: 'Drama', label: 'Drama' },
    { value: 'Horror', label: 'Terror' },
  ],
}
const ORDER: Group = {
  key: 'ordem',
  title: 'Ordenar',
  options: [
    { value: 'votos', label: 'Mais votados' },
    { value: 'nota', label: 'Maior nota' },
  ],
}
const OPTIONS: ExploreOptions = {
  genres: [{ id: 'Drama', label: 'Drama' }],
  moods: [],
  countries: [],
  languages: [],
  services: [],
  awards: [],
  curatedLists: [],
  tags: [],
  topRated: { size: 250 },
  serviceRow: [],
}

await test('three taps on a value include it, exclude it and take it off', () => {
  const states = (filters: Record<string, string>) =>
    facetValues(GENRES, filters).map((v) => v.state)
  const drama = { genero: 'Drama' }
  const included = pick(drama, GENRES, 'Horror')
  assert.deepEqual(included, { genero: 'Drama,Horror' })
  assert.deepEqual(states(included), ['include', 'include'])
  const excluded = pick(included, GENRES, 'Horror')
  assert.deepEqual(excluded, { genero: 'Drama', 'sem-genero': 'Horror' })
  assert.deepEqual(states(excluded), ['include', 'exclude'])
  assert.deepEqual(pick(excluded, GENRES, 'Horror'), drama)
})

await test('a facet that excludes nothing stays on and off', () => {
  const on = pick({}, ORDER, 'nota')
  assert.deepEqual(on, { ordem: 'nota' })
  assert.deepEqual(pick(on, ORDER, 'nota'), {})
})

await test('Nota mínima and the highest rated take the three taps, one Nota at a time (#3173)', () => {
  const groups = discoveryGroups(OPTIONS, [])
  const group = (key: string) => groups.find((g) => g.key === key)!
  const press = (key: string, ...taps: readonly string[]) =>
    taps.reduce<Record<string, string>>(
      (filters, value) => pick(filters, group(key), value),
      { genero: 'Drama' },
    )
  const on = { genero: 'Drama' }
  assert.deepEqual(press('nota', '7'), { ...on, nota: '7' })
  assert.deepEqual(press('nota', '7', '7'), { ...on, 'sem-nota': '7' })
  assert.deepEqual(press('nota', '7', '7', '7'), on)
  assert.deepEqual(press('nota', '7', '7', '8'), { ...on, nota: '8' })
  assert.deepEqual(press('nota', '7', '8', '8'), { ...on, 'sem-nota': '8' })
  assert.deepEqual(press('maior_nota', 'sim', 'sim'), {
    ...on,
    'sem-maior_nota': 'sim',
  })
  assert.deepEqual(press('maior_nota', 'sim', 'sim', 'sim'), on)
  const below = { 'sem-nota': '7' }
  assert.equal(
    facetValues(group('nota'), below).find((v) => v.value === '7')?.state,
    'exclude',
  )
  assert.deepEqual(clearFacet(group('nota'), below), {})
})

await test('Ano, the votes, the Classificação and Na minha lista take the three taps in the app (#3175)', () => {
  const groups = discoveryGroups(OPTIONS, [])
  const group = (key: string) => groups.find((g) => g.key === key)!
  const press = (key: string, ...taps: readonly string[]) =>
    taps.reduce<Record<string, string>>(
      (filters, value) => pick(filters, group(key), value),
      {},
    )
  assert.equal(group('decada').title, 'Ano')
  assert.equal(
    groups.some((g) => g.key === 'ano'),
    false,
  )
  assert.deepEqual(press('decada', 'este', '1990', 'passado', 'passado'), {
    decada: 'este,1990',
    'sem-decada': 'passado',
  })
  assert.deepEqual(press('votos', '1000', '1000'), { 'sem-votos': '1000' })
  assert.deepEqual(press('votos', '1000', '1000', '10000'), { votos: '10000' })
  assert.deepEqual(press('classificacao', '12', '12'), {
    'sem-classificacao': '12',
  })
  assert.deepEqual(press('lista', 'sim', 'sim'), { 'sem-lista': 'sim' })
  assert.deepEqual(press('lista', 'sim', 'sim', 'sim'), {})
  // A group keeps the year, and leaves what is of one person.
  assert.deepEqual(
    pick({ grupo: 'p2', 'sem-lista': 'sim' }, group('decada'), 'este'),
    { grupo: 'p2', decada: 'este' },
  )
})

await test('in a group, a Nota takes the same taps (#3173)', () => {
  const nota = discoveryGroups(OPTIONS, []).find((g) => g.key === 'nota')!
  const once = pick({ grupo: 'p2' }, nota, '8')
  assert.deepEqual(pick(once, nota, '8'), {
    grupo: 'p2',
    'sem-nota': '8',
  })
})

await test('an app from before the second tap still gets one value at a time', () => {
  // Its `pick` reads `exclude` as a list of values, and the address drops a
  // list in these filters: the filter went off in silence (#3166).
  const groups = discoveryGroups(OPTIONS, [])
  for (const key of ['nota', 'votos', 'classificacao', 'lista', 'maior_nota'])
    assert.equal(groups.find((g) => g.key === key)!.exclude, undefined, key)
})

await test('a value a search found stays listed once it is on', () => {
  const people: Group = {
    key: 'pessoa',
    title: 'Pessoas',
    lookup: true,
    options: [],
  }
  const found = [{ value: 'nm1', label: 'Fernanda Montenegro' }]
  const on = pick({}, people, 'nm1')
  assert.deepEqual(facetValues(people, on, found), [
    { value: 'nm1', label: 'Fernanda Montenegro', state: 'include' },
  ])
})

await test('Limpar clears the facet on its screen and every facet on the first', () => {
  const filters = {
    tipo: 'filme',
    genero: 'Drama',
    'sem-genero': 'Horror',
    nota: '7',
  }
  assert.deepEqual(clearFacet(GENRES, filters), { tipo: 'filme', nota: '7' })
  assert.deepEqual(clearAll(filters), { tipo: 'filme' })
})

await test('the velvet says how many titles the filters leave', () => {
  assert.equal(FILTER_SCREEN_WORDS.apply(1240), 'Ver 1.240 títulos')
  assert.equal(FILTER_SCREEN_WORDS.apply(1), 'Ver 1 título')
  assert.equal(FILTER_SCREEN_WORDS.apply(0), 'Nenhum título com esses filtros')
  assert.equal(FILTER_SCREEN_WORDS.apply(null), 'Ver títulos')
  const { apply } = FILTER_SCREEN_WORDS
  assert.equal(apply(9, { tipo: 'filme' }), 'Ver 9 filmes')
  assert.equal(apply(1, { tipo: 'serie' }, true), 'Ver até 1 série')
  assert.equal(apply(0, { tipo: 'serie' }), 'Nenhuma série com esses filtros')
  assert.equal(apply(9, { tipo: 'anime' }), 'Ver 9 títulos')
  assert.equal(apply(null, { 'sem-tipo': 'serie' }), 'Ver filmes')
})

await test('the row shows the chip she just picked, else the Destaque on, else the kind (#2970)', () => {
  const anime = exploreChrome({ tipo: 'anime' }, OPTIONS)
  assert.equal(shownChip(anime), 'anime')
  // One she just excluded is as much on as an included one (#3172).
  const mixed = { tipo: 'serie', 'sem-tipo': 'anime' }
  assert.equal(shownChip(exploreChrome(mixed, OPTIONS), 'anime'), 'anime')
  const both = exploreChrome({ maior_nota: 'sim', genero: 'Drama' }, OPTIONS)
  assert.equal(shownChip(both), 'maior_nota')
  assert.equal(shownChip(both, 'genero'), 'genres')
  // One of the three taps keeps its place when it goes off (#3173).
  assert.equal(shownChip(both, 'seen'), 'seen')
  const without = exploreChrome({ 'sem-maior_nota': 'sim' }, OPTIONS)
  assert.equal(shownChip(without), 'maior_nota')
  // A chip she took out is no longer there to show.
  assert.equal(shownChip(both, 'Q1204187'), 'maior_nota')
  const releases = exploreChrome({}, OPTIONS, { highlight: 'lancamentos' })
  assert.equal(shownChip(releases), 'lancamentos')
})
