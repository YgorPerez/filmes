import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { Group } from './discovery.ts'
import { exploreChrome, type ExploreOptions } from './explore-chrome.ts'
import {
  FILTER_SCREEN_WORDS,
  anyOn,
  chooseValue,
  clearAll,
  clearFacet,
  facetRows,
  facetValues,
  firstScreen,
  shownChip,
} from './filter-facets.ts'
import { discoveryGroups } from './filter-options.ts'

// The app's two filter screens (#2770, spec #2709 D7): the facets with what
// each has on, and one facet's values, included or excluded.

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
const SEEN: Group = {
  key: 'visto',
  title: 'Já vistos',
  options: [{ value: 'sim', label: 'Esconder' }],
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

await test('a facet line says what it includes, then what it leaves out', () => {
  const [genres] = facetRows([GENRES], {
    genero: 'Drama',
    'sem-genero': 'Horror',
  })
  assert.deepEqual(genres, {
    key: 'genero',
    title: 'Gênero',
    summary: {
      picks: [
        { label: 'Drama', excluded: false },
        { label: 'Terror', excluded: true },
      ],
      rest: 0,
      text: 'Drama, sem Terror',
    },
    on: true,
  })
  assert.equal(facetRows([GENRES], {})[0]?.summary, null)
})

await test('Filtros opens on Rápidos and the main facets, the others under Mais filtros', () => {
  const group = (key: string): Group => ({
    key,
    title: key,
    exclude: `sem-${key}`,
    options: [{ value: 'x', label: 'X' }],
  })
  const rating: Group = {
    key: 'nota',
    title: 'Nota mínima no IMDb',
    options: [{ value: '7', label: '7' }],
  }
  const groups = [
    GENRES,
    group('clima'),
    group('decada'),
    group('servico'),
    group('pais'),
    rating,
    SEEN,
    // Ordenar's own button opens it (#2942): no row here.
    ORDER,
  ]
  const chips = exploreChrome({}, OPTIONS).quick
  const draft = {
    genero: 'Drama',
    'sem-clima': 'leve',
    pais: 'Q155',
    'sem-pais': 'Q30',
    nota: '7',
  }
  const screen = firstScreen(groups, draft, [], chips)
  assert.deepEqual(
    screen.quick.map((chip) => chip.text),
    ['Nota 7+', 'Já vi'],
  )
  assert.deepEqual(
    screen.main.map((g) => g.key),
    ['genero', 'clima', 'decada', 'servico'],
  )
  assert.deepEqual(
    screen.rows.map((row) => row.key),
    ['pais'],
  )
  assert.equal(screen.more, 2)
  // In a group, "Só o que ninguém viu" is a switch, no quick filter.
  const together = firstScreen(groups, { grupo: 'p2' }, [], chips)
  assert.deepEqual(
    together.quick.map((chip) => chip.id),
    ['rating'],
  )
  assert.deepEqual(
    together.rows.map((row) => row.key),
    ['pais', 'visto'],
  )
})

await test('in a group, Ordenar leaves and Já vistos becomes a switch', () => {
  const rows = facetRows([GENRES, ORDER, SEEN], { grupo: 'p2' })
  assert.deepEqual(
    rows.map((row) => [row.key, row.title, row.toggle ?? false]),
    [
      ['genero', 'Gênero', false],
      ['visto', FILTER_SCREEN_WORDS.nobodySaw, true],
    ],
  )
})

await test('three taps on a value include it, exclude it and take it off', () => {
  const states = (filters: Record<string, string>) =>
    facetValues(GENRES, filters).map((v) => v.state)
  const drama = { genero: 'Drama' }
  const included = chooseValue(GENRES, drama, 'Horror')
  assert.deepEqual(included, { genero: 'Drama,Horror' })
  assert.deepEqual(states(included), ['include', 'include'])
  const excluded = chooseValue(GENRES, included, 'Horror')
  assert.deepEqual(excluded, { genero: 'Drama', 'sem-genero': 'Horror' })
  assert.deepEqual(states(excluded), ['include', 'exclude'])
  assert.deepEqual(chooseValue(GENRES, excluded, 'Horror'), drama)
})

await test('a facet that excludes nothing stays on and off', () => {
  const on = chooseValue(ORDER, {}, 'nota')
  assert.deepEqual(on, { ordem: 'nota' })
  assert.deepEqual(chooseValue(ORDER, on, 'nota'), {})
})

await test('Tipo goes around the cycle, each combination with its own filters (#3172)', () => {
  const kind: Group = {
    key: 'tipo',
    title: 'Tipo',
    exclude: 'sem-tipo',
    options: [
      { value: 'filme', label: 'Filmes' },
      { value: 'serie', label: 'Séries' },
      { value: 'anime', label: 'Anime' },
    ],
  }
  const states = (filters: Record<string, string>) =>
    facetValues(kind, filters).map((v) => [v.label, v.state])
  assert.deepEqual(states({ nota: '7' }), [
    ['Filmes', 'none'],
    ['Séries', 'none'],
    ['Anime', 'none'],
  ])
  assert.equal(facetRows([kind], {})[0]?.summary, null)
  const memory = { 'serie+sem-anime': { genero: 'Drama' } }
  const both = chooseValue(kind, { tipo: 'serie' }, 'anime', { memory })
  assert.deepEqual(both, { tipo: 'serie,anime' })
  const without = chooseValue(kind, both, 'anime', { memory })
  assert.deepEqual(without, {
    tipo: 'serie',
    'sem-tipo': 'anime',
    genero: 'Drama',
  })
  assert.equal(
    facetRows([kind], without)[0]?.summary?.text,
    'Séries, sem Anime',
  )
  assert.deepEqual(chooseValue(kind, without, 'anime', { memory }), {
    tipo: 'serie',
  })
  assert.deepEqual(clearFacet(kind, without), {})
})

await test('Nota mínima and the highest rated take the three taps, one Nota at a time (#3173)', () => {
  const groups = discoveryGroups(OPTIONS, [])
  const group = (key: string) => groups.find((g) => g.key === key)!
  const press = (key: string, ...taps: readonly string[]) =>
    taps.reduce<Record<string, string>>(
      (filters, value) => chooseValue(group(key), filters, value),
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
      (filters, value) => chooseValue(group(key), filters, value),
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
  assert.equal(
    facetRows([group('decada')], { decada: 'este', 'sem-decada': '1990' })[0]
      ?.summary?.text,
    'Este ano, sem anos 90',
  )
  assert.deepEqual(press('votos', '1000', '1000'), { 'sem-votos': '1000' })
  assert.deepEqual(press('votos', '1000', '1000', '10000'), { votos: '10000' })
  assert.deepEqual(press('classificacao', '12', '12'), {
    'sem-classificacao': '12',
  })
  assert.deepEqual(press('lista', 'sim', 'sim'), { 'sem-lista': 'sim' })
  assert.deepEqual(press('lista', 'sim', 'sim', 'sim'), {})
  // A group keeps the year, and leaves what is of one person.
  assert.deepEqual(
    chooseValue(group('decada'), { grupo: 'p2', 'sem-lista': 'sim' }, 'este'),
    { grupo: 'p2', decada: 'este' },
  )
})

await test('in a group, a Nota takes the same taps (#3173)', () => {
  const nota = discoveryGroups(OPTIONS, []).find((g) => g.key === 'nota')!
  const once = chooseValue(nota, { grupo: 'p2' }, '8')
  assert.deepEqual(chooseValue(nota, once, '8'), {
    grupo: 'p2',
    'sem-nota': '8',
  })
})

await test('a value a search found stays listed once it is on', () => {
  const people: Group = {
    key: 'pessoa',
    title: 'Pessoas',
    lookup: true,
    options: [],
  }
  const found = [{ value: 'nm1', label: 'Fernanda Montenegro' }]
  const on = chooseValue(people, {}, 'nm1')
  assert.deepEqual(facetValues(people, on, found), [
    { value: 'nm1', label: 'Fernanda Montenegro', state: 'include' },
  ])
  assert.equal(
    facetRows([people], on, found)[0]?.summary?.text,
    'Fernanda Montenegro',
  )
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
  assert.equal(anyOn(filters), true)
  assert.equal(anyOn({ tipo: 'filme', ordem: 'nota' }), false)
})

await test('the velvet says how many titles the filters leave', () => {
  assert.equal(FILTER_SCREEN_WORDS.apply(1240), 'Ver 1.240 títulos')
  assert.equal(FILTER_SCREEN_WORDS.apply(1), 'Ver 1 título')
  assert.equal(FILTER_SCREEN_WORDS.apply(0), 'Nenhum título com esses filtros')
  assert.equal(FILTER_SCREEN_WORDS.apply(null), 'Ver títulos')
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
