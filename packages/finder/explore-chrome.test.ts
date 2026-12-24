import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { exploreChrome, type ExploreOptions } from './explore-chrome.ts'

// Explorar's chrome (#2154): the sort, the quick chips, the service logos and
// the removable chips the web, the phone and the TV draw from one query.

const options: ExploreOptions = {
  genres: [
    { id: 'Drama', label: 'Drama' },
    { id: 'Horror', label: 'Terror' },
  ],
  moods: ['leve'],
  countries: [{ id: 'Q155', label: 'Brasil' }],
  languages: [],
  services: [{ id: 8, name: 'Netflix' }],
  awards: [],
  curatedLists: [],
  tags: [],
  topRated: { size: 250 },
  serviceRow: [
    { id: 8, name: 'Netflix', logo: 'https://image.tmdb.org/netflix.jpg' },
    { id: 337, name: 'Disney Plus', logo: null },
  ],
}

const quick = (chrome: ReturnType<typeof exploreChrome>, id: string) =>
  chrome.quick.find((chip) => chip.id === id)

void test('the sort chip says the order on and offers the others', () => {
  const chrome = exploreChrome({ ordem: 'nota', genero: 'Drama' }, options)
  assert.equal(chrome.sort?.text, 'Ordenar: Nota do IMDb')
  const votes = chrome.sort?.choices.find((c) => c.key === 'votos')
  // The default order is never written in the query.
  assert.deepEqual(votes?.next, { genero: 'Drama' })
  assert.deepEqual(
    chrome.sort?.choices.filter((c) => c.on).map((c) => c.label),
    ['Nota do IMDb'],
  )
})

void test('a visitor has no Nota prevista among the orders', () => {
  const chrome = exploreChrome({}, options, { visitor: true })
  assert.ok(!chrome.sort?.choices.some((c) => c.key === 'prevista'))
})

void test('the quick chips say what is on, and a choice toggles its value', () => {
  const chrome = exploreChrome({ genero: 'Drama', nota: 7 }, options)
  assert.deepEqual(
    chrome.quick.map((chip) => [chip.id, chip.text, chip.on]),
    [
      ['genres', 'Gênero: Drama', true],
      ['decades', 'Década', false],
      ['rating', 'Nota 7+', true],
      ['services', 'Onde assistir', false],
      ['seen', 'Já vi', false],
    ],
  )
  const genres = quick(chrome, 'genres')!
  assert.equal(genres.choices[0]?.label, 'Tanto faz')
  const horror = genres.choices.find((c) => c.key === 'Horror')
  assert.deepEqual(horror?.next, { genero: 'Drama,Horror', nota: 7 })
  const drama = genres.choices.find((c) => c.key === 'Drama')
  assert.deepEqual(drama?.next, { nota: 7 })
})

void test('Onde assistir offers the row of services with their logos', () => {
  const services = quick(exploreChrome({}, options), 'services')!
  assert.deepEqual(
    services.choices.map((c) => [c.label, c.logo?.logo]),
    [
      ['Netflix', 'https://image.tmdb.org/netflix.jpg'],
      ['Disney Plus', null],
    ],
  )
  assert.equal(services.foot, 'dados: JustWatch')
  assert.deepEqual(services.choices[0]?.next, { servico: 8 })
})

void test('a visitor has neither Onde assistir nor Já vi', () => {
  const chrome = exploreChrome({}, options, { visitor: true })
  assert.deepEqual(
    chrome.quick.map((chip) => chip.id),
    ['genres', 'decades', 'rating'],
  )
})

void test('each filter on is a removable chip, the query without it', () => {
  const chrome = exploreChrome(
    {
      genero: 'Drama',
      'sem-genero': 'Horror',
      pais: 'Q155',
      votos: 100000,
      visto: 'nao',
    },
    options,
  )
  assert.deepEqual(
    chrome.active.map((chip) => [chip.label, chip.state, chip.removed]),
    [
      ['Drama', 'include', 'Tirei Drama.'],
      ['Terror', 'exclude', 'Tirei sem Terror.'],
      ['Brasil', 'include', 'Tirei Brasil.'],
      ['100 mil+ votos', 'single', 'Tirei 100 mil+ votos.'],
    ],
  )
  assert.deepEqual(chrome.active[1]?.without, {
    genero: 'Drama',
    pais: 'Q155',
    votos: 100000,
    visto: 'nao',
  })
  // Mais filtros counts what the quick chips do not show: Brasil and votos.
  assert.equal(chrome.more, 2)
})

void test('Filmes and Séries switch the kind and keep the filters', () => {
  const chrome = exploreChrome({ genero: 'Drama' }, options)
  assert.deepEqual(
    chrome.kinds.map((c) => [c.label, c.on, c.next]),
    [
      ['Filmes', true, { genero: 'Drama' }],
      ['Séries', false, { tipo: 'serie', genero: 'Drama' }],
    ],
  )
  const shows = exploreChrome({ tipo: 'serie', nota: 7 }, options)
  assert.deepEqual(shows.kinds[0]?.next, { nota: 7 })
  assert.equal(shows.kinds[1]?.on, true)
})

void test('the Destaques open their own filters; the one on is exactly them', () => {
  const chrome = exploreChrome({ premio: 'Q179808' }, options)
  assert.deepEqual(
    chrome.shelves.map((c) => [c.label, c.on]),
    [
      ['Palma de Ouro', true],
      ['Criterion', false],
      ['Oscar de melhor filme', false],
      ['Os 250 de maior nota', false],
    ],
  )
  assert.deepEqual(chrome.shelves[3]?.next, {
    maior_nota: 'sim',
    ordem: 'nota',
  })
  // With another filter on, no shelf is the page.
  const more = exploreChrome({ premio: 'Q179808', nota: 7 }, options)
  assert.ok(!more.shelves.some((c) => c.on))
})

void test('the prizes and lists are of films: no Destaques under Séries nor in a group', () => {
  assert.deepEqual(exploreChrome({ tipo: 'serie' }, options).shelves, [])
  assert.deepEqual(exploreChrome({}, options, { group: true }).shelves, [])
})
