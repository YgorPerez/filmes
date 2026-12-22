import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { Group } from './discovery.ts'
import {
  FILTER_SCREEN_WORDS,
  anyOn,
  chooseValue,
  clearAll,
  clearFacet,
  facetRows,
  facetValues,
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

await test('a facet line says what it includes, then what it leaves out', () => {
  const [genres] = facetRows([GENRES], {
    genero: 'Drama',
    'sem-genero': 'Horror',
  })
  assert.deepEqual(genres, {
    key: 'genero',
    title: 'Gênero',
    summary: 'Drama, sem Terror',
    on: true,
  })
  assert.equal(facetRows([GENRES], {})[0]?.summary, null)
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

await test('Incluir and Excluir put a value on either side, and a press again takes it off', () => {
  const included = chooseValue(GENRES, {}, 'Drama')
  assert.deepEqual(included, { genero: 'Drama' })
  const excluded = chooseValue(GENRES, included, 'Horror', { excluding: true })
  assert.deepEqual(excluded, { genero: 'Drama', 'sem-genero': 'Horror' })
  assert.deepEqual(
    facetValues(GENRES, excluded).map((v) => v.state),
    ['include', 'exclude'],
  )
  assert.deepEqual(chooseValue(GENRES, excluded, 'Horror'), { genero: 'Drama' })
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
    facetRows([people], on, found)[0]?.summary,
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
