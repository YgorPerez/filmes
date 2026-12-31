import { preferredHighlight } from './title-search.ts'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  ageRatingChoices,
  exploreChrome,
  EXPLORE_ROW,
  highlightChoices,
  listChoices,
  serviceChoices,
  unfiltered,
  type ExploreOptions,
  votesChoices,
  watchlistChoice,
} from './explore-chrome.ts'
import {
  filtersOn,
  galleryHref,
  gallerySearch,
  type GallerySearch,
} from './filter-query.ts'
import { groupKind, singleKind } from './kind-choices.ts'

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
      ['decades', 'Ano', false],
      ['rating', 'Nota 7+', true],
      ['services', 'Onde assistir', false],
      ['seen', 'Já vi', false],
    ],
  )
  assert.deepEqual(
    quick(chrome, 'rating')?.choices.find((choice) => choice.on)?.next,
    { genero: 'Drama', 'sem-nota': 7 },
  )
  const genres = quick(chrome, 'genres')!
  assert.equal(genres.choices[0]?.label, 'Tanto faz')
  const horror = genres.choices.find((c) => c.key === 'Horror')
  assert.deepEqual(horror?.next, { genero: 'Drama,Horror', nota: 7 })
  const drama = genres.choices.find((c) => c.key === 'Drama')
  assert.deepEqual(drama?.next, { 'sem-genero': 'Drama', nota: 7 })
})

void test('a quick chip says what it leaves out too', () => {
  const chrome = exploreChrome(
    { 'sem-genero': 'Horror', decada: 1990, 'sem-decada': 2000 },
    options,
  )
  assert.deepEqual(
    chrome.quick.slice(0, 2).map((chip) => [chip.text, chip.on]),
    [
      ['Gênero: sem Terror', true],
      ['Ano · 2', true],
    ],
  )
})

void test('three taps on a value of a quick menu include it, exclude it and take it off', () => {
  const drama = (search: Parameters<typeof exploreChrome>[0]) =>
    quick(exploreChrome(search, options), 'genres')?.choices.find(
      (c) => c.key === 'Drama',
    )
  assert.equal(drama({})?.state, 'none')
  assert.equal(drama({ genero: 'Drama' })?.state, 'include')
  const excluded = drama({ genero: 'Drama' })?.next ?? {}
  assert.deepEqual(excluded, { 'sem-genero': 'Drama' })
  assert.equal(drama(excluded)?.state, 'exclude')
  assert.equal(drama(excluded)?.on, false)
  assert.deepEqual(drama(excluded)?.next, {})
  // A service excluded outside the row of logos stays in the menu, to go.
  const services = quick(
    exploreChrome({ 'sem-servico': 119 }, options),
    'services',
  )
  assert.equal(services?.choices[0]?.key, '119')
  assert.equal(services?.choices[0]?.state, 'exclude')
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
  // Mais filtros counts what is neither in Rápidos nor in an open facet:
  // Brasil and votos, and not the Clima.
  assert.equal(chrome.more, 2)
  assert.equal(exploreChrome({ clima: 'leve', votos: 1000 }, options).more, 1)
})

void test('every tag asked is one more chip, which goes back to any of them (#3843)', () => {
  const link = { tag: 'christmas,romance', todas_tags: 'sim' }
  const search = gallerySearch(link)
  assert.deepEqual(search, link)
  assert.equal(
    galleryHref(search),
    '/explorar?tag=christmas%2Cromance&todas_tags=sim',
  )
  const { active } = exploreChrome(search, options)
  assert.deepEqual(
    active.map((chip) => chip.label),
    ['christmas', 'romance', 'Com todas as tags'],
  )
  assert.deepEqual(active[2]?.without, { tag: 'christmas,romance' })
  // With one tag left, there is nothing to ask of the others.
  assert.deepEqual(active[0]?.without, { tag: 'romance' })
})

void test('a link from before it still asks for any of its tags (#3843)', () => {
  assert.deepEqual(gallerySearch({ tag: 'christmas,romance' }), {
    tag: 'christmas,romance',
  })
  assert.deepEqual(gallerySearch({ todas_tags: 'sim' }), {})
  assert.deepEqual(
    gallerySearch({ tag: 'christmas,romance', todas_tags: 'nao' }),
    { tag: 'christmas,romance' },
  )
  assert.deepEqual(
    gallerySearch({ 'sem-tag': 'christmas,romance', todas_tags: 'sim' }),
    { 'sem-tag': 'christmas,romance' },
  )
})

void test('each Destaque takes its own three taps, and keeps the search, the order and the other filters (#3173)', () => {
  const base = { q: 'Mar', genero: 'Drama,Horror', ordem: 'ano' } as const
  const shelves = (search: GallerySearch) =>
    exploreChrome(search, options).shelves
  const states = (search: GallerySearch) =>
    shelves(search).map((item) => [item.label, item.on, item.state])
  const palme = shelves(base)[0]!.next
  assert.deepEqual(palme, { ...base, premio: 'Q179808' })
  const both = shelves(palme)[2]!.next
  assert.deepEqual(both, { ...base, premio: 'Q179808,Q102427' })
  const mixed = shelves(shelves(shelves(both)[2]!.next)[3]!.next)[3]!.next
  assert.deepEqual(mixed, {
    ...base,
    premio: 'Q179808',
    'sem-premio': 'Q102427',
    'sem-maior_nota': 'sim',
  })
  assert.deepEqual(states(mixed), [
    ['Palma de Ouro', true, 'include'],
    ['Criterion', false, 'none'],
    ['Oscar de melhor filme', false, 'exclude'],
    ['Top 250', false, 'exclude'],
  ])
  assert.deepEqual(shelves(shelves(mixed)[3]!.next)[2]!.next, palme)
})

void test('Já vi goes around in the row, and its chip says which (#3173)', () => {
  const seen = (search: GallerySearch) => {
    const chip = quick(exploreChrome(search, options), 'seen')!
    return [chip.text, chip.on, chip.next]
  }
  const drama = { genero: 'Drama' }
  assert.deepEqual(seen(drama), ['Já vi', false, { ...drama, visto: 'sim' }])
  assert.deepEqual(seen({ visto: 'sim' }), ['Já vi', true, { visto: 'nao' }])
  assert.deepEqual(seen({ visto: 'nao' }), ['Não vi', true, {}])
  // The others open their list.
  assert.ok(
    exploreChrome({}, options).quick.every(
      (chip) => chip.id === 'seen' || chip.next === undefined,
    ),
  )
})

void test('a second tap on a Nota means below it, one bound at a time (#3173)', () => {
  const rating = (search: GallerySearch) =>
    quick(exploreChrome(search, options), 'rating')!
  const of = (search: GallerySearch, key: string) =>
    rating(search).choices.find((c) => c.key === key)!
  assert.deepEqual(of({}, '7').next, { nota: 7 })
  assert.deepEqual(of({ nota: 7 }, '7').next, { 'sem-nota': 7 })
  const below = { 'sem-nota': 7 }
  assert.deepEqual(
    [of(below, '7').state, of(below, '7').on, of(below, '7').next],
    ['exclude', false, {}],
  )
  assert.deepEqual(
    [rating(below).text, rating(below).on],
    ['Nota abaixo de 7', true],
  )
  // Another value takes the place of the one on, whichever side it was.
  assert.deepEqual(of(below, '8').next, { nota: 8 })
  assert.deepEqual(of({ nota: 7 }, '8').next, { nota: 8 })
  assert.equal(of(below, 'todas').on, false)
  assert.deepEqual(of(below, 'todas').next, {})
})

void test('Ano is one filter: this year, last year and the decades, each with its three taps (#3175)', () => {
  const ano = (search: GallerySearch) =>
    quick(exploreChrome(search, options), 'decades')!
  assert.deepEqual(
    ano({})
      .choices.slice(0, 4)
      .map((c) => c.label),
    ['Tanto faz', 'Este ano', 'Ano passado', 'anos 2020'],
  )
  const tap = (search: GallerySearch, key: string) =>
    ano(search).choices.find((c) => c.key === key)!.next
  const nineties = { decada: 1990 }
  const both = tap(nineties, 'este')
  assert.deepEqual(both, { decada: '1990,este' })
  const without = tap(both, 'este')
  assert.deepEqual(without, { decada: 1990, 'sem-decada': 'este' })
  assert.deepEqual(tap(without, 'este'), nineties)
  // Away from its title, the chip of what is on says which year it is.
  assert.deepEqual(
    exploreChrome(
      { decada: 'este', 'sem-decada': 'passado' },
      options,
    ).active.map((chip) => [chip.label, chip.state]),
    [
      ['Lançados este ano', 'include'],
      ['Lançados no ano passado', 'exclude'],
    ],
  )
})

void test("an old link's year joins its decades (#3175)", () => {
  assert.deepEqual(gallerySearch({ ano: 'este' }), { decada: 'este' })
  assert.deepEqual(gallerySearch({ ano: 'passado', decada: '1990,2000' }), {
    decada: '1990,2000,passado',
  })
  assert.deepEqual(gallerySearch({ ano: '2024' }), {})
})

void test('the votes, the Classificação and Na minha lista take three taps (#3175)', () => {
  const walk = (
    choice: (search: GallerySearch) => { state: string; next: GallerySearch },
  ) => {
    const once = choice({ q: 'Mar' }).next
    const twice = choice(once).next
    return [once, twice, choice(twice).next, choice(twice).state]
  }
  const of =
    (key: string, choices: typeof votesChoices) => (search: GallerySearch) =>
      choices(search).find((c) => c.key === key)!
  const q = 'Mar'
  assert.deepEqual(walk(of('10000', votesChoices)), [
    { q, votos: 10000 },
    { q, 'sem-votos': 10000 },
    { q },
    'exclude',
  ])
  assert.deepEqual(walk(of('12', ageRatingChoices)), [
    { q, classificacao: 12 },
    { q, 'sem-classificacao': 12 },
    { q },
    'exclude',
  ])
  assert.deepEqual(walk(watchlistChoice), [
    { q, lista: 'sim' },
    { q, 'sem-lista': 'sim' },
    { q },
    'exclude',
  ])
  // Another number takes the place of the one on, and an address's own
  // number has a chip to go by.
  assert.deepEqual(of('1000', votesChoices)({ 'sem-votos': 10000 }).next, {
    votos: 1000,
  })
  assert.equal(of('2500', votesChoices)({ votos: 2500 }).on, true)
  const labels = exploreChrome(
    { 'sem-votos': 10000, 'sem-classificacao': 12, 'sem-lista': 'sim' },
    options,
  ).active.map((chip) => [chip.label, chip.state])
  assert.deepEqual(labels, [
    ['Menos de 10 mil votos', 'single'],
    ['Acima de 12 anos', 'single'],
    ['Na minha lista', 'exclude'],
  ])
})

void test('an address with both bounds, or both sides of the Top 250, reads as the excluded one (#3173)', () => {
  assert.deepEqual(gallerySearch({ nota: '8', 'sem-nota': '7,5' }), { nota: 8 })
  assert.deepEqual(gallerySearch({ nota: '8', 'sem-nota': '7.5' }), {
    'sem-nota': 7.5,
  })
  assert.deepEqual(
    gallerySearch({ maior_nota: 'sim', 'sem-maior_nota': 'sim' }),
    { 'sem-maior_nota': 'sim' },
  )
})

void test('a Nota and a Top 250 taken out are filters on, each with its chip (#3173)', () => {
  const search = { 'sem-nota': 7, 'sem-maior_nota': 'sim' } as const
  const chrome = exploreChrome(search, options)
  assert.deepEqual(
    chrome.active.map((c) => [c.label, c.state, c.removed, c.without]),
    [
      [
        'Nota abaixo de 7',
        'single',
        'Tirei Nota abaixo de 7.',
        { 'sem-maior_nota': 'sim' },
      ],
      ['Top 250', 'exclude', 'Tirei sem Top 250.', { 'sem-nota': 7 }],
    ],
  )
  assert.equal(filtersOn(search), 2)
  assert.equal(chrome.more, 1)
})

void test('Filmes, Séries and Anime go around the cycle and combine, keeping the filters (#3172)', () => {
  const kinds = (search: GallerySearch) =>
    exploreChrome(search, options).kinds.map((c) => [c.label, c.state, c.next])
  assert.deepEqual(kinds({ genero: 'Drama' }), [
    ['Filmes', 'none', { tipo: 'filme', genero: 'Drama' }],
    ['Séries', 'none', { tipo: 'serie', genero: 'Drama' }],
    ['Anime', 'none', { tipo: 'anime', genero: 'Drama' }],
  ])
  assert.deepEqual(kinds({ tipo: 'serie' }), [
    ['Filmes', 'none', { tipo: 'filme,serie' }],
    ['Séries', 'include', { 'sem-tipo': 'serie' }],
    ['Anime', 'none', { tipo: 'serie,anime' }],
  ])
  assert.deepEqual(kinds({ tipo: 'serie', 'sem-tipo': 'anime' }), [
    ['Filmes', 'none', { tipo: 'filme,serie', 'sem-tipo': 'anime' }],
    ['Séries', 'include', { 'sem-tipo': 'serie,anime' }],
    ['Anime', 'exclude', { tipo: 'serie' }],
  ])
})

void test('an address names kinds in any order, and one on both sides is excluded (#3172)', () => {
  assert.deepEqual(gallerySearch({ tipo: 'serie' }), { tipo: 'serie' })
  assert.deepEqual(
    gallerySearch({ tipo: 'anime,filme,novela', 'sem-tipo': 'serie' }),
    { tipo: 'filme,anime', 'sem-tipo': 'serie' },
  )
  assert.deepEqual(gallerySearch({ tipo: ['serie', 'anime'] }), {
    tipo: 'serie,anime',
  })
  assert.deepEqual(gallerySearch({ tipo: 'anime', 'sem-tipo': 'anime' }), {
    'sem-tipo': 'anime',
  })
})

void test('a page of one kind of title says so, and a group is always of one (#3172)', () => {
  const rows = [
    [{}, undefined, 'filme'],
    [{ tipo: 'anime' }, undefined, 'serie'],
    [{ tipo: 'filme,anime' }, undefined, 'filme'],
    [{ tipo: 'serie', 'sem-tipo': 'anime' }, 'serie', 'serie'],
    [{ 'sem-tipo': 'filme' }, 'serie', 'serie'],
    [{ tipo: 'anime', 'sem-tipo': 'serie' }, 'filme', 'filme'],
    [{ tipo: 'serie,anime' }, undefined, 'serie'],
    [{ tipo: 'filme,serie' }, undefined, 'filme'],
  ] as const
  for (const [search, single, group] of rows) {
    assert.equal(singleKind(search), single)
    assert.equal(groupKind(search), group)
  }
})

void test('Limpar keeps the kinds, excluded ones too (#3172)', () => {
  assert.deepEqual(
    unfiltered({ tipo: 'serie', 'sem-tipo': 'anime', nota: 7, ordem: 'ano' }),
    { tipo: 'serie', 'sem-tipo': 'anime', ordem: 'ano' },
  )
})

void test('OK on a kind keeps the focus of the TV on it, on or off (#3172)', () => {
  const off = exploreChrome({}, options)
  assert.equal(preferredHighlight(off, 'serie', true), 'serie')
  assert.equal(preferredHighlight(off, 'serie', false), undefined)
  assert.equal(preferredHighlight(off, 'seen', true), 'seen')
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

/** The chips of the row, as `part:key`, in the order every client draws. */
function chipRow(chrome: ReturnType<typeof exploreChrome>): string[] {
  const keys = {
    kinds: chrome.kinds.map((c) => c.key),
    highlights: chrome.highlights.map((c) => c.key),
    shelves: chrome.shelves.map((c) => c.key),
    quick: chrome.quick.map((c) => c.id),
    active: chrome.active.map((c) => c.key),
  }
  return EXPLORE_ROW.flatMap((part) =>
    keys[part].map((key) => `${part}:${key}`),
  )
}

void test('the chip row reads kind, Destaques, quick filters and what is on, with Ordenar beside Filtros over it', () => {
  const chrome = exploreChrome({ tipo: 'filme', genero: 'Drama' }, options, {
    arrivals: true,
  })
  assert.deepEqual(chipRow(chrome), [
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

void test('with the shows, a kind narrows the Lançamentos and stays in them (#4086)', () => {
  const chrome = exploreChrome(
    { tipo: 'serie', 'sem-tipo': 'anime', genero: 'Drama' },
    options,
    { highlight: 'lancamentos', kinds: true },
  )
  assert.deepEqual(
    chrome.kinds.map((c) => [c.key, c.state, c.next]),
    [
      [
        'filme',
        'none',
        {
          destaque: 'lancamentos',
          tipo: 'filme,serie',
          'sem-tipo': 'anime',
        },
      ],
      [
        'serie',
        'include',
        { destaque: 'lancamentos', 'sem-tipo': 'serie,anime' },
      ],
      ['anime', 'exclude', { destaque: 'lancamentos', tipo: 'serie' }],
    ],
  )
})

void test('with Lançamentos on, the row has the kinds, the Destaques and nothing of the Galeria (#2716)', () => {
  const chrome = exploreChrome({ tipo: 'filme', genero: 'Drama' }, options, {
    highlight: 'lancamentos',
  })
  assert.deepEqual(chipRow(chrome), [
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
  assert.deepEqual(chrome.kinds[0]?.next, { tipo: 'filme' })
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

void test('a menu nobody opens works out none of its addresses (#4913)', () => {
  let reads = 0
  const search = new Proxy<GallerySearch>(
    { genero: 'Drama' },
    {
      get: (query, key) => {
        reads++
        return Reflect.get(query, key) as unknown
      },
    },
  )
  /** How much of the query the menus of `count` genres and services read. */
  const readsWith = (count: number) => {
    reads = 0
    const many = Array.from({ length: count }, (_, i) => i + 1)
    const services = many.map((id) => ({ id, name: `Serviço ${id}` }))
    const wide: ExploreOptions = {
      ...options,
      // A genre's value has no digits.
      genres: many.map((n) => ({ id: 'G' + 'a'.repeat(n), label: 'Gênero' })),
      services,
      serviceRow: services.map((one) => ({ ...one, logo: null })),
    }
    const genres = listChoices(wide, search, 'genres')
    const row = serviceChoices(wide, search)
    return { reads, genres, row }
  }
  const { reads: few } = readsWith(1)
  const { reads: many, genres, row } = readsWith(40)
  assert.equal(many, few)
  // Asked for, each is right.
  assert.deepEqual(genres.find(({ key }) => key === 'Gaa')?.next, {
    genero: 'Drama,Gaa',
  })
  assert.deepEqual(row[0]?.next, { genero: 'Drama', servico: '1' })
})
