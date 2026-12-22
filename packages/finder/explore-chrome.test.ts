import { DiscoveryFilters, type Filters } from './discovery.ts'
import { discoveryGroups } from './filter-options.ts'
import { preferredHighlight } from './title-search.ts'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  exploreChrome,
  EXPLORE_ROW,
  highlightChoices,
  type ExploreOptions,
} from './explore-chrome.ts'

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
  assert.deepEqual(
    quick(chrome, 'rating')?.choices.find((choice) => choice.on)?.next,
    { genero: 'Drama' },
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

void test('Destaques toggle independently and preserve search, order and ordinary alternatives', () => {
  const base = { q: 'Mar', genero: 'Drama,Horror', ordem: 'ano' } as const
  const shelves = (search: Parameters<typeof exploreChrome>[0]) =>
    exploreChrome(search, options).shelves
  const first = shelves(base)[0]!.next
  const both = shelves(first)[2]!.next
  assert.deepEqual(both, { ...base, premio: 'Q179808,Q102427' })
  assert.deepEqual(
    shelves(both).map((item) => item.on),
    [true, false, true, false],
  )
  assert.deepEqual(shelves(both)[0]!.next, { ...base, premio: 'Q102427' })
  const all = shelves(shelves(both)[1]!.next)[3]!.next
  assert.deepEqual(all, { ...both, curadoria: 'Q1204187', maior_nota: 'sim' })
  assert.deepEqual(shelves(shelves(all)[1]!.next)[3]!.next, both)
})

void test('Todos, Filmes, Séries and Anime switch the kind and keep the filters, Todos by default', () => {
  const chrome = exploreChrome({ genero: 'Drama' }, options)
  assert.deepEqual(
    chrome.kinds.map((c) => [c.label, c.on, c.next]),
    [
      ['Todos', true, { genero: 'Drama' }],
      ['Filmes', false, { tipo: 'filme', genero: 'Drama' }],
      ['Séries', false, { tipo: 'serie', genero: 'Drama' }],
      ['Anime', false, { tipo: 'anime', genero: 'Drama' }],
    ],
  )
  const shows = exploreChrome({ tipo: 'serie', nota: 7 }, options)
  assert.deepEqual(shows.kinds[0]?.next, { nota: 7 })
  assert.equal(shows.kinds[2]?.on, true)
})

void test('the Destaques show under every kind, none in a group', () => {
  assert.equal(
    exploreChrome({ tipo: 'serie' }, options).shelves.length > 0,
    true,
  )
  assert.equal(
    exploreChrome({ tipo: 'anime' }, options).shelves.length > 0,
    true,
  )
  assert.deepEqual(exploreChrome({}, options, { group: true }).shelves, [])
})

void test('TV returns to the pressed Destaque even after removing it, without targeting it on phone', () => {
  const initial = exploreChrome({}, options)
  const oscar = initial.shelves[2]!
  const included = exploreChrome(oscar.next, options)
  const removed = exploreChrome(included.shelves[2]!.next, options)
  for (const chrome of [included, removed]) {
    assert.equal(preferredHighlight(chrome, oscar.key, true), oscar.key)
    assert.equal(preferredHighlight(chrome, oscar.key, false), undefined)
    assert.equal(preferredHighlight(chrome, undefined, true), undefined)
  }
})

void test('Mais filtros exposes Excluir for Prêmio without replacing the other award or order', () => {
  const groups = discoveryGroups(
    {
      ...options,
      awards: [{ id: 'Q102427', label: 'Oscar de melhor filme' }],
    },
    [],
  )
  let filters: Filters = { premio: 'Q179808', ordem: 'ano' }
  let excluding = false
  let active: string | undefined
  const press = (label: string) => {
    const buttons = new Map<string, () => void>()
    void DiscoveryFilters({
      groups,
      filters,
      active,
      excluding,
      change: (next) => {
        filters = next
      },
      open: (key) => {
        active = key
      },
      setExcluding: (value) => {
        excluding = value
      },
      button: (_key, text, action) => {
        buttons.set(text, action)
        return null
      },
    })
    const action = buttons.get(label)
    assert.ok(action, label)
    action()
  }
  press('Prêmio · Q179808')
  press('Excluir')
  press('Oscar de melhor filme')
  assert.deepEqual(filters, {
    premio: 'Q179808',
    ordem: 'ano',
    'sem-premio': 'Q102427',
  })
})

/** The chips of the row, as `part:key`, in the order every client draws. */
function chipRow(chrome: ReturnType<typeof exploreChrome>): string[] {
  const keys = {
    kinds: chrome.kinds.map((c) => c.key),
    highlights: chrome.highlights.map((c) => c.key),
    shelves: chrome.shelves.map((c) => c.key),
    quick: chrome.quick.map((c) => c.id),
    sort: chrome.sort ? ['ordem'] : [],
    active: chrome.active.map((c) => c.key),
  }
  return EXPLORE_ROW.flatMap((part) =>
    keys[part].map((key) => `${part}:${key}`),
  )
}

void test('the chip row reads kind, Destaques, quick filters, Ordenar and what is on, in that order', () => {
  const chrome = exploreChrome({ tipo: 'filme', genero: 'Drama' }, options, {
    arrivals: true,
  })
  assert.deepEqual(chipRow(chrome), [
    'kinds:todos',
    'kinds:filme',
    'kinds:serie',
    'kinds:anime',
    'highlights:lancamentos',
    'highlights:chegou',
    'shelves:Q179808',
    'shelves:Q1204187',
    'shelves:Q102427',
    'shelves:maior_nota',
    'quick:genres',
    'quick:decades',
    'quick:rating',
    'quick:services',
    'quick:seen',
    'sort:ordem',
    'active:genres:Drama',
  ])
})

void test('Lançamentos is a Destaque, and Chegou only with a Casa that has Serviços', () => {
  const without = exploreChrome({}, options)
  assert.deepEqual(
    without.highlights.map((c) => [c.label, c.on, c.next]),
    [['Lançamentos', false, { destaque: 'lancamentos' }]],
  )
  const picked = highlightChoices('chegou', { arrivals: false })
  // The Destaque on shows Chegou even with no Serviço now, and a second
  // tap goes back to the plain Explorar.
  assert.deepEqual(
    picked.map((c) => [c.label, c.on, c.next]),
    [
      ['Lançamentos', false, { destaque: 'lancamentos' }],
      ['Chegou', true, {}],
    ],
  )
})

void test('with Lançamentos on, the row has the kinds, the Destaques and nothing of the Galeria (#2716)', () => {
  const chrome = exploreChrome({ tipo: 'filme', genero: 'Drama' }, options, {
    highlight: 'lancamentos',
  })
  assert.deepEqual(chipRow(chrome), [
    'kinds:todos',
    'kinds:filme',
    'kinds:serie',
    'kinds:anime',
    'highlights:lancamentos',
    'shelves:Q179808',
    'shelves:Q1204187',
    'shelves:Q102427',
    'shelves:maior_nota',
  ])
  assert.ok(chrome.kinds.every((choice) => !choice.on))
  assert.deepEqual(chrome.kinds[1]?.next, { tipo: 'filme' })
  assert.deepEqual(
    chrome.highlights.map((c) => [c.on, c.next]),
    [[true, {}]],
  )
  assert.equal(chrome.more, 0)
  // A group has no Destaques: its Recomendação stays.
  const group = exploreChrome({}, options, {
    group: true,
    highlight: 'lancamentos',
  })
  assert.deepEqual(group.highlights, [])
  assert.ok(group.quick.length > 0)
})

void test('Mais filtros offers the four kinds with Todos as none, each with its own filters (#2714)', () => {
  const groups = discoveryGroups(options, [])
  let filters: Filters = { q: 'vale', decada: '2020' }
  let active: string | undefined
  const labels: string[] = []
  const press = (label: string) => {
    const buttons = new Map<string, () => void>()
    labels.length = 0
    void DiscoveryFilters({
      groups,
      filters,
      active,
      memory: { anime: { tipo: 'anime', ordem: 'ano' } },
      change: (next) => {
        filters = next
      },
      open: (key) => {
        active = key
      },
      button: (_key, text, action) => {
        buttons.set(text, action)
        labels.push(text)
        return null
      },
    })
    const action = buttons.get(label)
    assert.ok(action, label)
    action()
  }
  press('Tipo · Todos')
  press('Anime')
  assert.ok(['Filmes', 'Séries', 'Anime'].every((l) => labels.includes(l)))
  assert.deepEqual(filters, { tipo: 'anime', ordem: 'ano', q: 'vale' })
  press('Anime')
  assert.deepEqual(filters, { q: 'vale' })
  press('Séries')
  assert.deepEqual(filters, { tipo: 'serie', q: 'vale' })
})
