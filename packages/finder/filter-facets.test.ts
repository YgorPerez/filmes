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
    // The lists open below are no quick filter here (#2947).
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
  assert.equal(together.quick.length, 1)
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

await test('Tipo starts on Todos, and Todos leads back to it', () => {
  const kind: Group = {
    key: 'tipo',
    title: 'Tipo',
    options: [
      { value: 'filme', label: 'Filmes' },
      { value: 'serie', label: 'Séries' },
    ],
  }
  const states = (filters: Record<string, string>) =>
    facetValues(kind, filters).map((v) => [v.label, v.state])
  assert.deepEqual(states({ nota: '7' }), [
    ['Todos', 'include'],
    ['Filmes', 'none'],
    ['Séries', 'none'],
  ])
  const films = chooseValue(kind, {}, 'filme')
  assert.deepEqual(films, { tipo: 'filme' })
  assert.deepEqual(states(films)[0], ['Todos', 'none'])
  const all = facetValues(kind, films)[0]
  assert.ok(all)
  assert.deepEqual(chooseValue(kind, films, all.value), {})
  // Todos again keeps what she chose since, whatever the device remembers.
  const memory = { todos: { genero: 'Drama' } }
  assert.deepEqual(chooseValue(kind, { nota: '7' }, all.value, { memory }), {
    nota: '7',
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
  const both = exploreChrome({ maior_nota: 'sim', genero: 'Drama' }, OPTIONS)
  assert.equal(shownChip(both), 'maior_nota')
  assert.equal(shownChip(both, 'genero'), 'genres')
  // A chip she took out is no longer there to show.
  assert.equal(shownChip(both, 'Q1204187'), 'maior_nota')
  const releases = exploreChrome({}, OPTIONS, { highlight: 'lancamentos' })
  assert.equal(shownChip(releases), 'lancamentos')
})
