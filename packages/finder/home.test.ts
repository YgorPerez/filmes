import { withStop } from './newer-shelves.ts'
import { homePlace, type HomeCard } from './home-place.ts'
import { youtubeId } from './youtube.ts'
import { catalogPage, highlightVisit } from './catalog-memory.ts'
import { estimateProgress } from './page-shape.ts'
import type { Filters } from './discovery.ts'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  tvTitleSearch,
  searchRequest,
  suggestedSearches,
} from './tv-title-search.ts'
import {
  canExpand,
  catalogSearch,
  switchKind,
  chipVisit,
  galleryVisit,
  type Search,
  titleFilters,
  galleryText,
  localGalleryEdit,
  searchEntry,
  TitleSearch,
  keyboardField,
  pressSearchKey,
} from './title-search.ts'
import {
  heroAction,
  imdbText,
  resumeFacts,
  runtimeText,
  titleFacts,
} from './title-facts.ts'
import { seenStamp } from './title-card.ts'
import {
  cardActions,
  cardInfo,
  cardLabel,
  gridProgress,
  homeHero,
  homeFeature,
  heroRow,
  restoreCard,
  openingTitle,
  cardMoved,
  shownCard,
  groupShelf,
  returnToShelf,
  listOf,
  SEE_ALL,
  homeRows,
  homeLanding,
  shelfRows,
  trailerStart,
  withoutContinue,
  withShowState,
} from './home.ts'
import type { ShelfData } from './client.ts'
import { phoneAction } from './client.ts'

void test('Explorar opens on its cards on the phone, and Buscar on the keyboard', () => {
  assert.equal(searchEntry({ filters: {}, query: '' }, false), 'field')
  assert.equal(
    searchEntry({ filters: {}, query: '', focusSearch: true }, false),
    'focus',
  )
})

void test('returning to an empty Explorar keeps the field without reopening the keyboard', () => {
  assert.equal(
    searchEntry({ filters: {}, query: '', films: [] }, false),
    'field',
  )
})

void test('applying filters does not pull focus back to the title field', () => {
  assert.equal(
    searchEntry(
      { filters: { tipo: 'serie' }, query: '', status: 'pending' },
      false,
    ),
    'field',
  )
})

void test('a title query changes only the text and restarts pagination', () => {
  const filters = { tipo: 'serie', genero: 'Drama', ordem: 'nota' }
  const narrowed = titleFilters({ ...filters, cursor: 'abc' }, ' Vila ')
  assert.deepEqual(narrowed, { ...filters, q: 'Vila' })
  assert.deepEqual(titleFilters(narrowed, '  '), filters)
  assert.deepEqual(catalogSearch({ ...narrowed, grupo: 'iara' }), {
    tipo: 'serie',
    grupo: 'iara',
    q: 'Vila',
  })
})

void test('catalog search is offered only for an exhausted filtered query', () => {
  const empty = { films: [], groups: [], next: null, total: 0 }
  const filters = { q: 'Vila', tipo: 'serie', genero: 'Drama', grupo: 'iara' }
  assert.equal(canExpand(filters, empty), true)
  assert.equal(canExpand(filters, { ...empty, next: 'page2' }), false)
  assert.equal(canExpand(catalogSearch(filters), empty), false)
  assert.equal(canExpand(titleFilters(filters, ''), empty), false)
})

void test('TV keeps Buscar as a shortcut to the current selection', () => {
  assert.equal(
    searchEntry(
      { filters: { tipo: 'serie' }, query: '', focusSearch: true },
      true,
    ),
    'focus',
  )
  assert.equal(
    searchEntry({ filters: { q: 'Vila' }, query: 'Vila' }, true),
    'field',
  )
  assert.equal(searchEntry({ filters: {}, query: '' }, true), 'shortcut')
  assert.equal(searchEntry({ query: '' }, true), 'focus')
  assert.equal(searchEntry({ query: 'Vila' }, true), 'field')
})

void test('Home from a search result keeps the group and chooser but leaves both screens', () => {
  const session = {
    kind: 'shelf' as const,
    viewers: ['a', 'b'],
    chooser: 'b',
    shelf: ['x'],
  }
  const detail = { ...session, film: 'y', search: { query: 'yy' } }
  const home = returnToShelf(detail)
  assert.deepEqual(home, { ...session, film: undefined, search: undefined })
  assert.deepEqual(
    returnToShelf({
      ...detail,
      fromSession: { id: 'old' },
      from: { kind: 'you' },
    }),
    home,
  )
  assert.deepEqual(returnToShelf(home), home)
  assert.equal(detail.film, 'y')
})

const film = (id: string) => ({
  id,
  title: id,
  ...(id === 'z' && { position: 10, lengthMs: 100 }),
})

void test('Explorar reads progress only when the grid needs a card', () => {
  let reads = 0
  const grid = gridProgress([
    {
      get id() {
        reads++
        return 'a'
      },
      title: 'A',
      position: 10,
    },
  ])
  assert.equal(reads, 0)
  assert.equal(grid(film('a')).position, 10)
  const indexed = reads
  grid(film('b'))
  assert.equal(reads, indexed)
})

void test('Explorar reuses a card until its film or progress changes', () => {
  const item = film('a')
  const other = film('b')
  const point = { ...item, position: 10, lengthMs: 100 }
  const grid = gridProgress([point, { ...point, position: 20 }])
  const card = grid(item)
  assert.equal(card.position, 10)
  assert.equal(grid(item), card)
  assert.equal(grid(other), other)
  const edited = grid({ ...item, title: 'New title' })
  assert.equal(edited.title, 'New title')
  assert.equal(edited.position, 10)
  assert.equal(gridProgress([{ ...point, position: 30 }])(item).position, 30)
  assert.equal(gridProgress([])(item), item)
})

const shelves = [
  { slug: 'para-voce', title: 'Para você', films: [film('a'), film('b')] },
  { slug: 'leve', title: 'Leve', films: [film('c')] },
  { slug: 'series', title: 'Séries para você', films: [film('s')] },
  { slug: 'aposta', title: 'Aposta', films: [film('d')] },
  { slug: 'lancamentos', title: 'Lançamentos', films: [film('e')] },
  { slug: 'da-sua-lista', title: 'Da sua lista', films: [film('f')] },
  { slug: 'estreias', title: 'Estreias de séries', films: [film('n')] },
  { slug: 'tenso', title: 'Tenso', films: [film('g')] },
  { slug: 'pra-pensar', title: 'Pra pensar', films: [] },
]

void test('the first visit keeps the catalog label on both the shelf and the hero', () => {
  const rows = homeRows({
    shelves: [
      { slug: 'para-voce', title: 'Filmes do catálogo', films: [film('a')] },
    ],
  })
  assert.equal(rows[0]?.title, 'Filmes do catálogo')
  assert.equal(heroRow(rows)?.title, 'Filmes do catálogo')
  assert.equal(homeHero(rows)?.id, 'a')
})

void test('the home follows the map: continue, Para você, moods, lists, releases, the shows that open, Aposta', () => {
  const rows = homeRows({ shelves, unfinished: [film('z')] })
  assert.deepEqual(
    rows.map((row) => row.key),
    [
      'continuar',
      'para-voce',
      'leve',
      'tenso',
      'da-sua-lista',
      'lancamentos',
      'estreias',
      'aposta',
      'series',
    ],
  )
  assert.equal(rows[0]!.films[0]?.id, 'z')
  assert.equal(homeHero(rows)?.id, 'a')
})

void test('in a group, the group leads and personal rows name the chooser', () => {
  const rows = homeRows({
    shelves,
    chooser: 'Iara',
    group: [film('g1'), film('g2')],
  })
  assert.deepEqual(rows.slice(0, 2), [
    { key: 'grupo', title: 'Para vocês', films: [film('g1'), film('g2')] },
    { key: 'leve', title: 'Leve · Iara', films: [film('c')] },
  ])
  assert.ok(!rows.some((row) => row.key === 'para-voce'))
  assert.equal(homeHero(rows)?.id, 'g1')
})

void test('a session without artwork leads with the attendees and an immediate action', () => {
  const rows = homeRows({ shelves, unfinished: [film('z')] })
  assert.deepEqual(homeFeature(rows, ['Iara', 'Teo']), {
    kind: 'session',
    title: 'Sessão de hoje',
    attendees: 'Iara e Teo',
    action: 'Voltar para a Sessão',
  })
  assert.equal(homeFeature(rows)?.kind, 'recommendation')
  assert.equal(homeFeature([]), undefined)
})

void test('an empty home has no hero, and one with only progress leads with it', () => {
  assert.equal(homeHero(homeRows({ shelves: [] })), undefined)
  const rows = homeRows({ shelves: [], unfinished: [film('z')] })
  assert.equal(homeHero(rows)?.id, 'z')
})

void test('the trailer starts by itself only where it exists and the device can afford it', () => {
  const trailer = 'https://www.youtube.com/watch?v=hOrAsPtBr01'
  assert.equal(trailerStart(trailer, {}), 'itself')
  assert.equal(trailerStart(trailer, { memory: 8 }), 'itself')
  assert.equal(trailerStart(trailer, { memory: 2 }), 'asked')
  assert.equal(trailerStart(trailer, { lowMemory: true }), 'asked')
  assert.equal(trailerStart(trailer, { saveData: true }), 'asked')
  assert.equal(trailerStart(trailer, { reducedMotion: true }), 'asked')
  assert.equal(trailerStart(null, {}), 'never')
  assert.equal(trailerStart('https://evil.example/watch?v=x', {}), 'never')
  assert.equal(youtubeId('https://youtu.be/abcDEF123'), 'abcDEF123')
  assert.equal(youtubeId('https://www.youtube.com/watch?v=a&b=c'), null)
})

void test('film thresholds, dismissal and episode progress apply across poster rows', () => {
  const points = [2, 3, 95, 96].map((position) => ({
    id: String(position),
    position,
    lengthMs: 100,
  }))
  const episode = { id: 'show', episode: { code: 'T2E5' }, position: 0 }
  const hidden = { id: 'hidden', position: 50, lengthMs: 100, dismissed: true }
  const unfinished = [...points, episode, hidden]
  const rows = homeRows<{ id: string } & Parameters<typeof cardInfo>[0]>({
    unfinished,
    shelves: [{ title: 'Lista', films: unfinished.map(({ id }) => ({ id })) }],
  })
  assert.deepEqual(
    rows[0]?.films.map((f) => f.id),
    ['3', '95', 'show'],
  )
  assert.deepEqual(
    rows[1]?.films.map((f) => cardInfo(f).percent),
    [2, 3, 95, 96, 0, 50],
  )
})

void test('a title she removed leaves Continuar assistindo and keeps its position', () => {
  const card = { title: 'Cais', position: 50, lengthMs: 100 }
  const shelf = {
    unfinished: [
      { ...card, id: 'a' },
      { ...card, id: 'b' },
    ],
  }
  const { unfinished } = withoutContinue(shelf, 'a')
  const [row] = homeRows({ unfinished, shelves: [] })
  assert.deepEqual(
    row?.films.map(({ id }) => id),
    ['b'],
  )
  assert.equal(phoneAction(undefined, 'ana', 'a', unfinished).stopped, true)
})

void test('a future episode on Continuar assistindo says when to return, including a different year', () => {
  const episode = { code: 'T2E1', airDate: '2027-01-02', today: '2026-12-30' }
  const film = { title: 'Vila', episode, position: 0 }
  assert.equal(cardLabel(film), 'Vila, Em dia · Próximo em 2 jan 2027')
  assert.equal(cardLabel({ ...film, position: 30000 }), 'Vila, T2E1')
  assert.equal(
    cardLabel({ ...film, episode: { ...episode, today: '2027-01-02' } }),
    'Vila, T2E1',
  )
})

void test('a title card says the Nota prevista and her Nota in stars, and the IMDb out of 10', () => {
  const film = {
    title: 'A longa viagem de volta para casa',
    year: 2010,
    runtimeMinutes: 112,
    predicted: { value: 8.2, confidence: 0.5 },
    imdbRating: 7.4,
    seen: 9,
    progress: 0.4,
  }
  const { prediction, imdb } = cardInfo(film)
  assert.deepEqual({ prediction, imdb }, { prediction: 8.2, imdb: 'IMDb 7,4' })
  assert.equal(cardInfo({ year: 2010 }).prediction, undefined)
  assert.equal(cardInfo({ seasonCount: 3 }).length, '3 temporadas')
  assert.equal(
    cardLabel(film),
    'A longa viagem de volta para casa (2010), 1h52, Nota prevista para você: 4 de 5 estrelas, com 50% de confiança, IMDb 7,4, Já vi · 4,5 de 5 estrelas, visto 40%',
  )
  // Explorar's cards carry how much she played as a fraction.
  assert.equal(cardInfo({ progress: 0.4 }).percent, 40)
  assert.equal(cardInfo({ progress: 0.4, runtimeMinutes: 90 }).percent, 40)
  assert.equal(seenStamp('seen'), 'Já vi')
  assert.equal(seenStamp(7), 'Já vi · 3,5 de 5 estrelas')
  assert.equal(
    cardLabel({ title: 'Maré Baixa', year: 2010, seen: 8 }),
    'Maré Baixa (2010), Já vi · 4 de 5 estrelas',
  )
})

void test('a card she resumes says her Episódio and the time left (#3962)', () => {
  const minutes = (n: number) => n * 60_000
  const film = { year: 2019, runtimeMinutes: 96 }
  const episode = { code: 'T2E4', title: 'O forno a lenha' }
  const at = (position: number, lengthMs?: number) => ({
    position: minutes(position),
    lengthMs: lengthMs && minutes(lengthMs),
  })
  assert.equal(
    resumeFacts({ kind: 'show', year: 2021, ...at(12, 31), episode }),
    'T2E4 O forno a lenha · faltam 19min',
  )
  assert.equal(
    resumeFacts({ ...film, ...at(40, 104) }),
    'faltam 1h04 · 2019 · 1h36',
  )
  // Not one minute less than there is, and one alone is singular.
  assert.equal(resumeFacts({ ...at(94.2, 96) }), 'faltam 2min')
  assert.equal(resumeFacts({ ...at(95.5, 96) }), 'falta 1min')
  // The next Episódio, not started: only its code, when it has no name.
  assert.equal(
    resumeFacts({ ...at(0, 31), episode: { code: 'T2E5', title: '' } }),
    'T2E5',
  )
  // Without a length nobody knows how much is left.
  assert.equal(resumeFacts({ ...film, ...at(40) }), '2019 · 1h36')
})

void test('one pt-BR formatting for the IMDb, the runtime and the facts line', () => {
  assert.equal(imdbText(7.4), 'IMDb 7,4')
  assert.equal(imdbText(8), 'IMDb 8,0')
  assert.equal(runtimeText(104), '1h44')
  assert.equal(runtimeText(120), '2h')
  assert.equal(runtimeText(45), '45min')
  assert.equal(
    titleFacts({ year: 2019, runtimeMinutes: 104, imdbRating: 7.4 }),
    '2019 · 1h44 · IMDb 7,4',
  )
  assert.equal(
    titleFacts({ kind: 'show', year: 2020, seasons: 2, imdbRating: 8.1 }),
    'Série · 2020 · 2 temporadas · IMDb 8,1',
  )
})

void test('an anime is called Anime, a film or a series, with its seasons (#3188)', () => {
  assert.equal(
    titleFacts({ kind: 'film', anime: true, year: 2018, runtimeMinutes: 95 }),
    'Anime · 2018 · 1h35',
  )
  assert.equal(
    titleFacts({ kind: 'show', anime: true, year: 2020, seasons: 2 }),
    'Anime · 2020 · 2 temporadas',
  )
  assert.equal(
    cardLabel({
      title: 'Pequenos Espíritos',
      year: 2020,
      anime: true,
      seasonCount: 1,
    }),
    'Pequenos Espíritos (2020), Anime, 1 temporada',
  )
})

void test('the hero goes on from where she stopped, as the Continuar card does', () => {
  const play = { resume: false, playsAtOnce: true }
  assert.deepEqual(heroAction({}), { label: 'Assistir', ...play })
  assert.deepEqual(heroAction({ position: 1000, lengthMs: 100000 * 60 }), {
    label: 'Assistir',
    ...play,
  })
  assert.deepEqual(heroAction({ position: 754000, lengthMs: 6000000 }), {
    label: 'Continuar de 12:34',
    resume: true,
    playsAtOnce: true,
  })
  assert.deepEqual(heroAction({ position: 65000, episode: { code: 'T2E5' } }), {
    label: 'Continuar · T2E5 · 1:05',
    resume: true,
    playsAtOnce: true,
  })
  assert.deepEqual(
    heroAction({ position: 754000, lengthMs: 6000000, dismissed: true }),
    { label: 'Assistir', ...play },
  )
})

void test('Assistir plays a film at once; a series not started opens its page', () => {
  assert.equal(heroAction({ kind: 'film' }).playsAtOnce, true)
  assert.equal(heroAction({ kind: 'show' }).playsAtOnce, false)
  assert.equal(
    heroAction({ kind: 'show', position: 65000, episode: { code: 'T2E5' } })
      .playsAtOnce,
    true,
  )
})

void test('Back restores the same card, or the one in its place', () => {
  const current = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  assert.equal(restoreCard(current, 'removed', 1), current[1])
  assert.equal(restoreCard(current, 'removed', 4), current[2])
  assert.equal(restoreCard(current, 'c', 0), current[2])
})

void test('estimates keep time for later steps and never report completion during a delay', () => {
  const times = [1000, 2000, 3000]
  assert.equal(
    estimateProgress(1, times, 1000),
    'Etapa 2 de 3 · ≈33% · faltam\u00a0≈4\u00a0s',
  )
  assert.equal(
    estimateProgress(2, times, 20000),
    'Etapa 3 de 3 · ≈97% · faltam\u00a0≈1\u00a0s',
  )
})

void test('a late read never says more is left than it said before (#2885)', () => {
  let left = Infinity
  for (let elapsed = 0; elapsed <= 60000; elapsed += 500) {
    const said = estimateProgress(0, [3000, 2000], elapsed)
    const now = Number(/≈(\d+)\u00a0s$/.exec(said)?.[1])
    assert.ok(now <= left, `${said} after ≈${left} s`)
    left = now
  }
})

void test('Explore reopens by Casa and chooser with independent filters for every kind and for series', async () => {
  const storage = new Map<string, string>()
  async function call(
    _action: string,
    { key, memory }: Record<string, unknown>,
  ) {
    if (memory) storage.set(String(key), JSON.stringify(memory))
    return JSON.parse(storage.get(String(key)) ?? '{}')
  }
  const reopen = (person = 'ana', household = 'home') =>
    catalogPage(call, household, person, undefined, {}, false)
  const first = await reopen()
  const films = await catalogPage(
    call,
    'home',
    'ana',
    { ...first, query: '' },
    { genero: 'Drama', ordem: 'nota', q: 'Vila' },
    true,
  )
  const series = switchKind(
    films.filters,
    { tipo: 'serie' },
    { memory: films.memory },
  )
  assert.deepEqual(series, { tipo: 'serie', q: 'Vila' })
  await catalogPage(
    call,
    'home',
    'ana',
    { ...films, query: 'Vila' },
    { ...series, visto: 'nao', cursor: 'abc' },
    true,
  )
  const restarted = await reopen()
  assert.deepEqual(restarted.filters, { tipo: 'serie', visto: 'nao' })
  assert.deepEqual(switchKind(restarted.filters, {}, restarted), {
    genero: 'Drama',
    ordem: 'nota',
  })
  assert.deepEqual((await reopen('bruno')).filters, {})
  assert.deepEqual((await reopen('ana', 'other')).filters, {})
  const link = { filters: { genero: 'Comedy' }, query: '' }
  const applied = await catalogPage(
    call,
    'home',
    'ana',
    link,
    { ...link.filters, q: 'Casa' },
    true,
  )
  assert.deepEqual(applied.filters, { genero: 'Comedy', q: 'Casa' })
  assert.deepEqual(await reopen(), restarted)
  assert.deepEqual(
    (
      await catalogPage(
        call,
        'home',
        'ana',
        undefined,
        { grupo: 'bruno' },
        false,
      )
    ).filters,
    { grupo: 'bruno', tipo: 'serie' },
  )
  await catalogPage(
    call,
    'home',
    'ana',
    { ...restarted, query: '' },
    { grupo: 'bruno', genero: 'Drama' },
    true,
  )
  assert.deepEqual(await reopen(), restarted)
})

void test('a device without working storage can still filter and search', async () => {
  const unavailable = () => Promise.reject(new Error('storage unavailable'))
  const page = await catalogPage(
    unavailable,
    'home',
    'ana',
    undefined,
    {},
    false,
  )
  assert.deepEqual(page.filters, {})
  const filters = { genero: 'Drama', q: 'Vila' }
  const result = await catalogPage(
    unavailable,
    'home',
    'ana',
    { ...page, query: '' },
    filters,
    true,
  )
  assert.deepEqual(result.filters, filters)
  assert.deepEqual(result.memory.todos, { genero: 'Drama' })
})

void test('the first letter keeps the open gallery until the catalog query changes', () => {
  const films = [{ id: 'p', title: 'Água' }]
  const results = { films, groups: [], total: 1, next: null }
  const page = { query: '', filters: { genero: 'Drama' }, films, results }
  const edit = localGalleryEdit(page, 'á')
  assert.equal(edit?.query, 'á')
  assert.equal(edit?.results, results)
  assert.equal(edit?.films, films)
  assert.equal(localGalleryEdit(page, 'ág'), undefined)
  const changed: Filters[] = [
    { q: 'ág' },
    { destaque: 'lancamentos' },
    { cursor: '2' },
  ]
  for (const filters of changed)
    assert.equal(localGalleryEdit({ ...page, filters }, 'á'), undefined)
})

void test('TV narrows popular titles and releases locally, then searches and restores on deletion', async () => {
  const popular = { id: 'p', title: 'Água' }
  const recent = {
    id: 'r',
    title: 'O Corpo',
    originalTitle: 'The Body',
    secondTitle: 'Niku',
    kind: 'show' as const,
  }
  const reads: string[] = []
  const live = tvTitleSearch('teo', {
    async explore(person, filters) {
      reads.push(person)
      return {
        films: filters.ordem === 'votos' ? [popular] : [recent, popular],
      }
    },
    async search(person, query) {
      reads.push(person + ' ' + query)
      return []
    },
  })
  assert.deepEqual(await live(''), [popular, recent])
  const initialReads = reads.length
  assert.deepEqual(await live(' b!'), [recent])
  assert.deepEqual(await live('k'), [recent])
  assert.deepEqual(await live('𐐀!'), [])
  assert.equal(galleryText({}, '𐐀!').q, undefined)
  assert.equal(galleryText({}, 'áB').q, 'áB')
  assert.deepEqual(await live('bo'), [])
  assert.deepEqual(await live('a'), [popular])
  assert.deepEqual(await live('z'), [])
  assert.deepEqual(await live(''), [popular, recent])
  assert.deepEqual(reads.slice(initialReads), ['teo bo'])
})

void test('TV suggests themes before typing, then a title and a matching name', () => {
  const films = [
    { id: '1', title: 'Lua' },
    { id: '2', title: 'Luar' },
  ]
  const theme = { label: 'escritores', filters: { tag: 'writers' } }
  const name = { label: 'Luana', filters: { com: 'Q1' } }
  assert.deepEqual(suggestedSearches('', films, [theme]), [theme])
  assert.deepEqual(suggestedSearches('L', films, []), [
    { label: 'Lua' },
    { label: 'Luar' },
  ])
  assert.deepEqual(suggestedSearches('Lu', films, [name]), [
    { label: 'Lua' },
    name,
  ])
  assert.deepEqual(suggestedSearches('Luan', [], [name]), [name])
})

for (const outcome of ['success', 'failure']) {
  void test(`TV keeps the local selection after clearing a late search (${outcome})`, async () => {
    const first = { id: '1', title: 'Body' }
    const second = { id: '2', title: 'Lua' }
    const person = 'teo'
    let deliver!: () => void
    const live = tvTitleSearch(person, {
      async explore() {
        return { films: [first, second] }
      },
      search(viewer, query) {
        assert.equal(viewer, person)
        assert.equal(query, 'bo')
        return new Promise((resolve, reject) => {
          deliver = () =>
            outcome === 'success'
              ? resolve([{ id: '3', title: 'Bola' }])
              : reject(new Error('offline'))
        })
      },
    })
    const selection = await live('')
    const request = searchRequest({ person }, { query: 'bo', live })
    const answer = live('bo').then<Search, Search>(
      (films) => ({ query: 'bo', films }),
      () => ({ query: 'bo', status: 'failed' }),
    )
    const deletion = searchRequest(request.pending, { query: 'b', live })
    const deleted = deletion.finish(deletion.pending, {
      query: 'b',
      live,
      films: await live('b'),
    })
    assert.deepEqual(deleted.search.films, [first])
    const clear = searchRequest(deleted, { query: '', live })
    const cleared = clear.finish(clear.pending, {
      query: '',
      live,
      films: await live(''),
    })
    deliver()
    const result = await answer
    assert.equal(result.status === 'failed', outcome === 'failure')
    const current = request.finish(cleared, result)
    assert.equal(current, cleared)
    assert.equal(current.person, person)
    assert.equal(current.search.films, selection)
  })
}

void test('TV ignores late results after edits, deletion and switching profiles', () => {
  const old = searchRequest({ person: 'bruno' }, { query: 'bo' })
  const edit = searchRequest({ person: 'bruno' }, { query: 'bod' })
  const deletion = searchRequest({ person: 'bruno' }, { query: 'b' })
  const child = searchRequest({ person: 'teo' }, { query: 'bo' })
  const result = { query: 'bo', films: [{ id: 'adult', title: 'Body' }] }
  assert.deepEqual(old.finish(old.pending, result).search, result)
  for (const current of [edit.pending, deletion.pending, child.pending]) {
    assert.equal(old.finish(current, result), current)
    assert.equal(
      old.finish(current, { query: 'bo', status: 'failed' }),
      current,
    )
  }
})

void test('an Explorar answer lands after the screen around it changed, and so does its failure (#2711)', () => {
  const request = searchRequest(
    { kind: 'shelf', shelf: 'old' },
    { query: '', filters: {} },
  )
  // Back from the background: the shelf came newer, in a new screen object.
  const refreshed = { ...request.pending, shelf: 'new' }
  const results = { query: '', filters: {}, films: [] }
  assert.deepEqual(request.finish(refreshed, results), {
    kind: 'shelf',
    shelf: 'new',
    search: results,
  })
  const failed = { query: '', filters: {}, status: 'failed' as const }
  assert.deepEqual(request.finish(refreshed, failed).search, failed)
})

void test('an Explorar answer that already landed is not applied twice', () => {
  const request = searchRequest({ kind: 'shelf' }, { query: 'bo' })
  const done = request.finish(request.pending, { query: 'bo', films: [] })
  assert.equal(request.finish(done, { query: 'bo', status: 'failed' }), done)
})

void test('repeated Buscar retries a failed TV suggestion once per commit', async () => {
  const reads: string[] = []
  const live = tvTitleSearch('viewer', {
    explore: async (_, filters) => {
      reads.push(filters.com ?? '')
      if (reads.length === 2) throw new Error('Second read failed')
      return { films: [{ id: 'result', title: 'Result' }] }
    },
    search: async () => [],
  })
  let latest: ReturnType<typeof live> = Promise.resolve([])
  const retry = () => {
    const draft = keyboardField({
      live: true,
      label: '',
      placeholder: '',
      value: 'Fa',
      change: () => assert.fail('Retry must keep the suggestion'),
      search: (text) => {
        // Only the absence of a result matters for the simulated failure.
        latest = live(text?.trim() ?? '', { com: 'Q1' }).catch(() => [])
      },
    })
    pressSearchKey(draft, 'submit')
    draft.search('  Fa  ')
    return latest
  }
  assert.equal((await retry())[0]?.id, 'result')
  assert.deepEqual(reads, ['Q1'])
  assert.deepEqual(await retry(), [])
  assert.equal((await retry())[0]?.id, 'result')
  assert.deepEqual(reads, ['Q1', 'Q1', 'Q1'])
})

void test('IME submit can restore the committed TV query before an edit lands', () => {
  for (const newestFirst of [false, true]) {
    const reads: string[] = []
    const answers: (() => void)[] = []
    const value = 'Fa'
    let screen: { search: Search } = { search: { query: value } }
    const change = (query: string) => {
      reads.push(query)
      const request = searchRequest(screen, { query })
      screen = request.pending
      answers.push(() => {
        screen = request.finish(screen, {
          query,
          films: [{ id: query, title: query }],
        })
      })
    }
    const draft = keyboardField({
      live: true,
      label: '',
      placeholder: '',
      value,
      change,
      search: (text = value) => {
        // ExplorePage sees the committed query until the next render.
        if (text.trim() !== value) change(text.trim())
      },
    })
    draft.change('FaA')
    draft.search('  Fa  ')
    draft.search('Fa')
    for (const answer of newestFirst ? answers.reverse() : answers) answer()
    assert.deepEqual(reads, ['FaA', 'Fa'])
    assert.equal(screen.search.query, 'Fa')
    assert.equal(screen.search.films?.[0]?.id, 'Fa')
  }
})

void test('a live TV edit and immediate submit share one read until commit', async () => {
  const reads: string[] = []
  const live = tvTitleSearch('viewer', {
    explore: async () => ({ films: [] }),
    search: async (_, text) => {
      reads.push(text)
      if (reads.length === 2) throw new Error('Second read failed')
      return [{ id: text, title: text }]
    },
  })
  let latest: ReturnType<typeof live> = Promise.resolve([])
  const read = (text: string) => {
    // Model the failed screen replacing the previous read.
    latest = live(text).catch(() => [])
  }
  const field = {
    live: true,
    label: '',
    placeholder: '',
    value: 'Fa',
    change: read,
    search: (text = '') => read(text.trim()),
  }
  const draft = keyboardField(field)
  pressSearchKey(draft, 'A')
  pressSearchKey(draft, 'submit')
  assert.equal((await latest)[0]?.id, 'FaA')
  assert.deepEqual(reads, ['FaA'])
  draft.change('  Edit  ')
  draft.search('Edit')
  assert.deepEqual(await latest, [])
  assert.deepEqual(reads, ['FaA', 'Edit'])
  const retry = keyboardField({ ...field, value: '  Edit  ' })
  retry.search()
  assert.equal((await latest)[0]?.id, 'Edit')
  retry.change('Next')
  retry.search('Final')
  const filtered = keyboardField(field, 'Name')
  filtered.search()
  filtered.change('New')
  filtered.search()
  const manual = keyboardField({ ...field, live: false, change: () => {} })
  manual.change('Manual')
  manual.search()
  assert.deepEqual(reads.slice(2), ['Edit', 'Next', 'Final', 'New', 'Manual'])
})

void test('Finder keys edit the same query as the device keyboard and submit it', () => {
  let query = 'Maré'
  let submitted = ''
  for (const key of ['space', 'B', '9', 'delete', 'A', 'submit', 'clear']) {
    void TitleSearch({
      value: query,
      change: (value) => {
        query = value
      },
      submit: (value) => {
        submitted = value
      },
      children: (field) => {
        pressSearchKey(field, key)
        return null
      },
    })
  }
  assert.equal(submitted, 'Maré BA')
  assert.equal(query, '')
})

void test('TV keyboard in Explore uses its authorized leader and keeps the gallery on Back', async () => {
  const { keyboardGallery } = await import('./title-search.ts')
  const back = {
    query: '',
    filters: { tipo: 'filme', decada: '1990' },
    otherFilters: { tipo: 'serie', ordem: 'ano' },
  }
  const search = {
    back,
    query: 'estação',
    films: [{ id: 'show', kind: 'show' as const, title: 'Estação Norte' }],
  }
  const action = keyboardGallery(search)
  assert.equal(action?.label, 'Ver em Séries')
  assert.deepEqual(action?.filters, {
    tipo: 'serie',
    ordem: 'ano',
    q: 'estação',
  })
  const destination = galleryVisit(search, action!.filters)
  assert.equal(destination.back?.query, 'estação')
  assert.deepEqual(destination.back?.back, back)
  // With no kind on, the series are there already (#2714).
  assert.deepEqual(
    keyboardGallery({ ...search, back: { ...back, filters: {} } }),
    { label: 'Ver na galeria', filters: { q: 'estação' } },
  )
  assert.equal(keyboardGallery({ ...search, query: 'e' }), undefined)
  assert.equal(keyboardGallery({ ...search, films: [] }), undefined)
})

void test('only the Continue row resumes on activation, with details always available', () => {
  const partial = { position: 240000, runtimeMinutes: 10 }
  assert.equal(cardActions(partial, 'continuar').primary, 'play')
  const offline = { ...partial, unavailable: true, episode: { code: 'T2E1' } }
  assert.equal(cardActions(offline, 'continuar').primary, 'details')
  assert.equal(cardActions(offline, 'continuar').play, null)
  assert.equal(cardActions(partial, 'para-voce').primary, 'details')
  assert.equal(cardActions({}, 'grupo').primary, 'details')
  assert.equal(cardActions({}, 'grupo').play, 'Assistir')
  assert.equal(cardActions({ kind: 'show' }, 'grupo').play, null)
  assert.equal(cardActions(partial, 'continuar').details, 'Ver detalhes')
})

await test('adding a child clears adult rows immediately and only opens the latest group read', async () => {
  const screen = {
    kind: 'shelf' as const,
    film: 'detail',
    search: { films: ['adult'] },
    shelf: { films: ['adult'] },
  }
  let done!: (title: string) => void
  const old = {
    ...screen,
    ...groupShelf(
      ['adult', 'guest'],
      () =>
        new Promise<string>((resolve) => {
          done = resolve
        }),
    ),
  }
  const updated = {
    ...old,
    ...groupShelf(['guest', 'adult', 'child'], async (viewers, chooser) => ({
      viewers,
      chooser,
      films: ['safe'],
    })),
  }
  done('late')
  const { film, ...home } = updated
  assert.equal(film, 'detail')
  assert.equal(home.search, undefined)
  assert.deepEqual(home.shelf.films, [])
  assert.deepEqual(await home.pending(), {
    viewers: ['guest', 'adult', 'child'],
    chooser: 'guest',
    films: ['safe'],
  })
})

await test('a refused group prefetch only retries when explicitly opened again', async () => {
  let calls = 0
  const { pending } = groupShelf(['ana'], async () => {
    if (++calls === 1) throw new Error('pair')
    return 'fresh'
  })
  await assert.rejects(pending(), /pair/)
  assert.equal(calls, 1)
  assert.equal(await pending(), 'fresh')
})

void test('Explorar keeps a slot per kind and opens on every kind when none was used (#2714)', async () => {
  const storage = new Map<string, string>()
  async function call(
    _action: string,
    { key, memory }: Record<string, unknown>,
  ) {
    if (memory) storage.set(String(key), JSON.stringify(memory))
    return JSON.parse(storage.get(String(key)) ?? '{}')
  }
  const reopen = () => catalogPage(call, 'home', 'ana', undefined, {}, false)
  const first = await reopen()
  assert.deepEqual(first.filters, {})
  const anime = await catalogPage(
    call,
    'home',
    'ana',
    { ...first, query: '' },
    { tipo: 'anime', decada: '1990' },
    true,
  )
  const films = switchKind(
    { ...anime.filters, q: 'Vale' },
    { tipo: 'filme' },
    anime,
  )
  assert.deepEqual(films, { tipo: 'filme', q: 'Vale' })
  await catalogPage(
    call,
    'home',
    'ana',
    { ...anime, query: '' },
    { tipo: 'filme', ordem: 'nota' },
    true,
  )
  const restarted = await reopen()
  assert.deepEqual(restarted.filters, { tipo: 'filme', ordem: 'nota' })
  assert.deepEqual(
    switchKind(restarted.filters, { tipo: 'anime' }, restarted),
    {
      tipo: 'anime',
      decada: '1990',
    },
  )
  assert.deepEqual(switchKind(restarted.filters, {}, restarted), {})
})

void test('each combination of kinds is remembered with its filters (#3172)', async () => {
  let stored: unknown = {}
  const call = async (_action: string, { memory }: Record<string, unknown>) => {
    if (memory) stored = JSON.parse(JSON.stringify(memory))
    return stored
  }
  const open = () => catalogPage(call, 'home', 'ana', undefined, {}, false)
  const first = await open()
  const mixed = { tipo: 'serie', 'sem-tipo': 'anime', nota: '7' }
  const page = await catalogPage(
    call,
    'home',
    'ana',
    { ...first, query: '' },
    mixed,
    true,
  )
  assert.deepEqual((await open()).filters, mixed)
  const shows = switchKind(page.filters, { tipo: 'serie' }, page)
  assert.deepEqual(shows, { tipo: 'serie' })
  assert.deepEqual(
    switchKind(shows, { 'sem-tipo': 'anime', tipo: 'serie' }, page),
    mixed,
  )
})

void test('an app that kept films as the default opens on Todos (#2714)', async () => {
  const memory = { last: 'filme', filme: { ordem: 'nota' } }
  const call = async () => memory
  const page = await catalogPage(call, 'home', 'ana', undefined, {}, false)
  assert.deepEqual(page.filters, {})
  assert.deepEqual(switchKind(page.filters, { tipo: 'filme' }, page), {
    tipo: 'filme',
    ordem: 'nota',
  })
})

void test('a kind chip opens that kind with its own filters, the group and the title (#2714)', async () => {
  const memory = {
    anime: { tipo: 'anime', decada: '1990' },
    filme: { tipo: 'filme', ordem: 'nota' },
  }
  const todos = { q: 'vale', grupo: 'iara', genero: 'Drama' }
  assert.deepEqual(switchKind(todos, { tipo: 'anime' }, { memory }), {
    tipo: 'anime',
    grupo: 'iara',
    q: 'vale',
  })
  const alone = { q: 'vale', genero: 'Drama' }
  assert.deepEqual(switchKind(alone, { tipo: 'anime' }, { memory }), {
    tipo: 'anime',
    decada: '1990',
    q: 'vale',
  })
  assert.deepEqual(
    switchKind(
      alone,
      { tipo: 'filme' },
      {
        memory,
        left: { tipo: 'filme', decada: '2010', grupo: 'vera' },
      },
    ),
    { tipo: 'filme', decada: '2010', q: 'vale' },
  )
  assert.deepEqual(
    switchKind(alone, { tipo: 'serie' }, { memory, left: { tipo: 'filme' } }),
    { tipo: 'serie', q: 'vale' },
  )
  assert.deepEqual(switchKind({ tipo: 'serie', q: 'vale' }, {}, {}), {
    q: 'vale',
  })
})

void test('Lançamentos keeps the saved filters of each kind, and tapped off restores the kind she was on (#2868)', async () => {
  const slots = {
    todos: { genero: 'Comedy', ordem: 'nota' },
    serie: { tipo: 'serie', decada: '1990' },
    anime: { tipo: 'anime', visto: 'nao' },
  }
  for (const kind of ['todos', 'serie', 'anime'] as const) {
    let stored: unknown = { ...slots, kind }
    const call = async (
      _action: string,
      { memory }: Record<string, unknown>,
    ) => {
      if (memory) stored = memory
      return stored
    }
    const visit = async (search: Search | undefined, filters: Filters) => {
      const page = await catalogPage(
        call,
        'home',
        'ana',
        search,
        filters,
        search !== undefined,
      )
      return { ...galleryVisit(search, page.filters), memory: page.memory }
    }
    const open = await visit(undefined, {})
    assert.deepEqual(open.filters, slots[kind])
    const on = await visit(
      open,
      highlightVisit(open.memory, { destaque: 'lancamentos' }),
    )
    assert.deepEqual(on.filters, { destaque: 'lancamentos' })
    assert.deepEqual(stored, { ...slots, kind })
    const off = await visit(on, highlightVisit(on.memory, {}))
    assert.deepEqual(off.filters, slots[kind])
    assert.deepEqual(stored, { ...slots, kind })
    // A kind of the row under it comes with its own filters, as with none on.
    const direct = await visit(
      on,
      chipVisit(on.filters, { tipo: 'serie' }, on, 'serie'),
    )
    assert.deepEqual(direct.filters, slots.serie)
    assert.deepEqual(stored, { ...slots, kind: 'serie' })
    const kept = { memory: on.memory, left: on.otherFilters }
    const todos = await visit(on, chipVisit(on.filters, {}, kept))
    assert.deepEqual(todos.filters, slots.todos)
    assert.deepEqual(stored, { ...slots, kind: 'todos' })
    const series = await visit(
      todos,
      chipVisit(
        todos.filters,
        { tipo: 'serie' },
        { memory: todos.memory, left: todos.otherFilters },
        'serie',
      ),
    )
    assert.deepEqual(series.filters, slots.serie)
    // A shelf under it opens alone and writes over no kept filter.
    const shelf = await visit(
      on,
      chipVisit(on.filters, { premio: 'Q179808' }, kept, 'Q179808'),
    )
    assert.deepEqual(shelf.filters, { premio: 'Q179808' })
    assert.deepEqual(stored, { ...slots, kind: 'todos' })
  }
})

await test('the card she is on follows its refreshed shelf (#2884)', () => {
  const row = (position: number, ids: string[]) => ({
    key: 'continuar',
    title: 'Continuar assistindo',
    films: ids.map((id) => ({ id, title: id, position })),
  })
  const shown = { id: 'tt1', row: 'continuar' }
  assert.equal(shownCard([row(100, ['tt1'])], shown)?.film.position, 100)
  assert.equal(shownCard([row(900, ['tt2', 'tt1'])], shown)?.film.position, 900)
  assert.equal(shownCard([row(900, ['tt2'])], shown), undefined)
  assert.equal(shownCard([row(900, ['tt1'])]), undefined)
})

await test('Início opens on the title she left, in its shelf (#3327)', () => {
  const row = (key: string, ids: string[]) => ({
    key,
    title: key,
    films: ids.map((id) => ({ id, title: id })),
  })
  const rows = [
    row('continuar', ['a']),
    row('para-voce', ['b', 'a', 'c']),
    row('leve', ['a', 'd']),
  ]
  const on = (at?: HomeCard) => {
    const opens = openingTitle(rows, at)
    return opens && opens.row + '/' + opens.film.id
  }
  // The first time, the first card of the page: Continuar assistindo, or Para
  // você with nothing to continue (#3421).
  assert.equal(on(), 'continuar/a')
  assert.equal(openingTitle(rows.slice(1))?.film.id, 'b')
  assert.equal(on({ id: 'a', row: 'leve', number: 2, index: 0 }), 'leve/a')
  // The title left its shelf: the one that took its place there.
  assert.equal(
    on({ id: 'x', row: 'para-voce', number: 1, index: 1 }),
    'para-voce/a',
  )
  // The shelf is gone: the one that took its place, and the last card it has
  // near the column she was in; never the title in a shelf far from there
  // (#3422).
  assert.equal(on({ id: 'd', row: 'gone', number: 1, index: 1 }), 'para-voce/a')
  assert.equal(on({ id: 'd', row: 'gone', number: 0, index: 7 }), 'continuar/a')
  assert.equal(on({ id: 'x', row: 'gone', number: 9, index: 7 }), 'leve/d')
  assert.equal(openingTitle([]), undefined)
})

await test('finishing Continue keeps the replacement in sight until the remote lands (#5022)', () => {
  for (const session of [false, true]) {
    const place = homePlace()
    const shelf = {
      title: 'Para você',
      films: [{ id: 'b', title: 'B' }],
      unfinished: [{ id: 'a', title: 'A', position: 900, lengthMs: 9000 }],
      rows: [{ slug: 'leve', title: 'Leve', films: [{ id: 'c', title: 'C' }] }],
    }
    const before = shelfRows(shelf, 'Ana')
    const at = { id: 'a', row: 'continuar', number: 0, index: 0 }
    const entry = homeLanding(before, place, undefined, true, session)
    assert.equal(entry.focusOn?.film.id, session ? undefined : 'a')
    place.onCard(at)
    const top = session ? 160 : 0
    place.scrolledDown(top)
    const after = shelfRows(
      withStop(shelf, {
        person: 'ana',
        film: 'a',
        completed: true,
        position: 0,
      }),
      'Ana',
    )
    const landing = homeLanding(
      after,
      place,
      at,
      cardMoved(before, after, at),
      session,
    )
    assert.ok(landing.focusOn)
    assert.equal(landing.focusOn.film.id, 'b')
    // Android can still see Para você one shelf below its new place.
    assert.equal(landing.scrollsChildToFocus(), false)
    place.onCard({ ...at, row: 'para-voce', id: 'b' })
    assert.equal(place.down(), top)
    assert.equal(landing.scrollsChildToFocus(), true)
    assert.equal(
      cardActions(landing.focusOn.film, landing.focusOn.row).primary,
      'details',
    )
  }
})

await test('Continue keeps its column and leaves an open menu alone (#5022)', () => {
  const place = homePlace()
  const at = { row: 'continuar', id: 'b', number: 0, index: 1 }
  place.onCard(at)
  const rows = [
    { key: 'continuar', title: '', films: [{ id: 'a' }, { id: 'c' }] },
  ]
  const landing = homeLanding(rows, place, at, true, true)
  assert.equal(landing.focusOn?.film.id, 'c')
  assert.equal(landing.scrollsChildToFocus(), false)
  place.onCard({ ...at, id: 'c' })
  assert.equal(landing.scrollsChildToFocus(), true)
  place.toMenu(true)
  const menu = homeLanding(rows, place, at, !place.inMenu(), true)
  assert.equal(menu.focusOn, undefined)
  assert.equal(menu.scrollsChildToFocus(), true)
})

await test('the focus follows its card only when the new rows moved it (#3422)', () => {
  const row = (key: string, ...ids: string[]) => ({
    key,
    title: key,
    films: ids.map((id) => ({ id })),
  })
  const before = [row('continuar', 'a', 'b'), row('leve', 'b', 'c')]
  const b = { id: 'b', row: 'leve', number: 1, index: 0 }
  const moved = (...after: typeof before) => cardMoved(before, after, b)
  assert.equal(moved(row('continuar', 'b'), row('leve', 'b', 'd')), false)
  assert.equal(moved(row('leve', 'b', 'c')), true)
  assert.equal(moved(row('continuar', 'a'), row('leve', 'c', 'b')), true)
  assert.equal(moved(row('continuar', 'b'), row('leve', 'c')), true)
})

void test('a série put aside leaves Continuar assistindo, and comes back where it was (#4230)', () => {
  const shelf = {
    title: '',
    films: [],
    unfinished: [
      { id: 'a', title: 'A', position: 60_000, lengthMs: 90_000 },
      { id: 'b', title: 'B', position: 60_000, lengthMs: 90_000 },
      { id: 'c', title: 'C', position: 60_000, lengthMs: 90_000 },
    ],
  }
  const going = (now: ShelfData) =>
    shelfRows(now, 'Ana')
      .find(({ key }) => key === 'continuar')
      ?.films.map(({ id }) => id)
      .join('')
  const paused = withShowState(shelf, 'b', 'paused')
  assert.equal(going(paused), 'ac')
  // Where she stopped is kept, for the page of the série.
  assert.equal(paused.unfinished[1]?.position, 60_000)
  assert.equal(going(withShowState(paused, 'b', null)), 'abc')
  assert.equal(withShowState(shelf, 'x', 'left'), shelf)
})

void test('a série she went back to shows, whatever an older row says of it (#4230)', () => {
  const [row] = shelfRows(
    {
      title: '',
      films: [{ id: 'a', title: 'A', state: 'paused' }],
      unfinished: [{ id: 'a', title: 'A', position: 60_000, lengthMs: 90_000 }],
    },
    'Ana',
  )
  assert.equal(row?.key, 'continuar')
})

void test('a title that comes twice keeps its first point', () => {
  const rows = shelfRows(
    {
      title: '',
      films: [
        { id: 'a', title: 'First' },
        { id: 'a', title: 'Second' },
      ],
      unfinished: [
        { id: 'a', title: 'First', position: 60_000, lengthMs: 90_000 },
        { id: 'a', title: 'First', position: 10, lengthMs: 20 },
      ],
    },
    'Ana',
  )
  const [going, mine] = rows
  assert.deepEqual(
    going?.films.map(({ title, position }) => [title, position]),
    [['First', 60_000]],
  )
  assert.deepEqual(
    mine?.films.map(({ title, position }) => [title, position]),
    [
      ['First', 60_000],
      ['Second', 60_000],
    ],
  )
})

void test('the rows look at each title a few times, however many she started (#4874)', () => {
  let looked = 0
  const film = (id: string) => ({
    get id() {
      looked++
      return id
    },
    title: id,
    position: 60_000,
    lengthMs: 90_000,
  })
  const ids = (from: string) =>
    Array.from({ length: 200 }, (_, at) => from + at)
  shelfRows(
    {
      title: '',
      films: ids('a').map(film),
      unfinished: ids('b').map(film),
    },
    'Ana',
  )
  assert.ok(looked < 400 * 10, `${looked} looks at 400 titles`)
})

await test('the remote on Ver todos keeps its place, with the last card behind it (#4086)', () => {
  const row = (key: string, ...ids: string[]) => ({
    key,
    title: key,
    films: ids.map((id) => ({ id })),
  })
  const rows = [row('leve', 'a'), row('estreias', 'b', 'c')]
  const at = { id: SEE_ALL.id, row: 'estreias', number: 1, index: 2 }
  assert.equal(openingTitle(rows, at)?.film.id, 'c')
  assert.equal(shownCard(rows, at)?.film.id, 'c')
  assert.equal(cardMoved(rows, [row('leve', 'z'), rows[1]!], at), false)
  assert.equal(cardMoved(rows, [rows[0]!, row('estreias', 'b')], at), true)
  assert.equal(cardMoved(rows, [rows[0]!], at), true)
  assert.deepEqual(listOf('estreias'), {
    destaque: 'lancamentos',
    tipo: 'serie',
  })
  assert.equal(listOf('leve'), undefined)
})

await test('a Lançamento’s card says its opening after the title (#4086)', () => {
  const release = { date: '25 dez', place: 'Temporada 2' }
  const card = { title: 'Vila', kind: 'show', newSeason: 2, release }
  assert.equal(cardLabel(card), 'Vila, 25 dez, Temporada 2')
  const listed = { ...card, release: { ...release, originalTitle: 'Village' } }
  assert.equal(cardLabel(listed), 'Vila, 25 dez, Temporada 2')
  assert.equal(
    cardLabel({ ...listed, secondTitle: 'Mura' }),
    'Vila, Mura, 25 dez, Temporada 2',
  )
})

void test('upcoming shows yield only to a playable episode in Continue', () => {
  const airing = { date: '2026-11-22', season: null, number: 7, airsAt: null }
  const upcoming = {
    slug: 'proximos-episodios',
    title: 'Próximos episódios',
    films: ['a', 'b'].map((id) => ({ ...film(id), airing })),
  }
  const episode = {
    code: 'T1:E1',
    season: 1,
    number: 1,
    title: 'Começo',
    episode: 'tt1',
  }
  const rows = (dismissed: boolean) =>
    shelfRows(
      {
        ...upcoming,
        home: { shelves: [upcoming] },
        unfinished: [
          { ...film('a'), episode, position: 0 },
          { ...film('b'), episode, position: 0, dismissed },
        ],
      },
      'Ana',
    )
  assert.deepEqual(
    rows(false).map((row) => row.key),
    ['continuar'],
  )
  const next = rows(true)[1]!.films
  assert.deepEqual(
    next.map(({ id }) => id),
    ['b'],
  )
  assert.equal(cardLabel(next[0]!), 'b, Episódio 7, 22 nov')
})

void test('a broadcast has a local time and no playback of an earlier episode', () => {
  const show = {
    id: 'tt1',
    title: 'Norte',
    kind: 'show',
    progress: 0.4,
    airing: {
      date: '2026-11-21',
      season: 1,
      number: 2,
      airsAt: '2026-11-21T01:30:00Z',
    },
  }
  assert.equal(cardInfo(show).percent, 0)
  assert.equal(cardActions(show, 'proximos-episodios').play, null)
  assert.match(cardLabel(show), /T1:E2, \d+ nov · \d\d:\d\d, Exibição no Japão/)
})

void test('pausing or leaving a show hides its broadcast until undo', () => {
  const show = film('a')
  const episode = {
    code: 'T1:E1',
    season: 1,
    number: 1,
    title: 'Começo',
    episode: 'tt1',
  }
  const shelf = {
    title: '',
    films: [],
    home: {
      shelves: [
        {
          slug: 'proximos-episodios',
          title: 'Próximos episódios',
          films: [show],
        },
      ],
    },
    unfinished: [{ ...show, episode, position: 0 }],
  }
  const keys = (data: ShelfData) => shelfRows(data, 'Ana').map((row) => row.key)
  for (const state of ['paused', 'left'] as const) {
    for (const dismissed of [false, true]) {
      const before = {
        ...shelf,
        unfinished: shelf.unfinished.map((point) => ({ ...point, dismissed })),
      }
      const expected = [dismissed ? 'proximos-episodios' : 'continuar']
      assert.deepEqual(keys(before), expected)
      const changed = withShowState(before, show.id, state)
      assert.deepEqual(keys(changed), [])
      assert.deepEqual(keys(withShowState(changed, show.id, null)), expected)
    }
  }
})

void test('a listed show needs no progress to leave Upcoming and return on undo or rollback', () => {
  const shelf: ShelfData = {
    title: '',
    films: [],
    unfinished: [],
    home: {
      shelves: [
        {
          slug: 'proximos-episodios',
          title: 'Próximos episódios',
          films: [film('a'), film('b')],
        },
      ],
    },
  }
  const ids = (data: ShelfData) =>
    shelfRows(data, 'Ana').flatMap((row) => row.films.map((item) => item.id))
  for (const state of ['paused', 'left'] as const) {
    const changed = withShowState(shelf, 'a', state)
    assert.deepEqual(ids(changed), ['b'])
    assert.deepEqual(changed.unfinished, [])
    assert.deepEqual(ids(withShowState(changed, 'a', null)), ['a', 'b'])
    assert.deepEqual(ids(shelf), ['a', 'b'])
  }
})

void test('a late Lista settles behind Semana or Temporada without moving the selected broadcast', () => {
  const input = { query: '', filters: { destaque: 'lancamentos' } }
  const list = { ...input, films: [{ id: 'tt1', title: 'Mar' }] }
  for (const vista of ['semana', 'temporada'] as const) {
    const read = searchRequest({ person: 'bruno' }, input)
    const calendar = { vista, data: '2026-11-16' }
    const broadcast = 'simkl:931899:2'
    const opened = {
      ...read.pending,
      search: { ...read.pending.search, calendar, broadcast },
    }
    assert.deepEqual(read.finish(opened, list).search, {
      ...list,
      calendar,
      broadcast,
    })
    const failed = { ...input, status: 'failed' as const }
    assert.deepEqual(read.finish(opened, failed).search, {
      ...failed,
      calendar,
      broadcast,
    })
    // Returning to Lista before the answer must not reopen the calendar.
    const returned = {
      ...opened,
      search: { ...opened.search, calendar: undefined, broadcast: undefined },
    }
    assert.deepEqual(read.finish(returned, list).search, list)
    const child = searchRequest({ person: 'teo' }, input).pending
    const switched = { ...child, search: { ...child.search, calendar } }
    assert.equal(read.finish(switched, list), switched)
  }
})

void test('Home keeps ten distinct visible titles and fills a hidden slot from the next card', () => {
  const titles = Array.from({ length: 11 }, (_, i) => ({
    id: String(i),
    position: 50,
    lengthMs: 100,
  }))
  const row = (unfinished: typeof titles) =>
    homeRows({ shelves: [], unfinished })[0]?.films.map((f) => f.id)
  assert.equal(row([]), undefined)
  assert.deepEqual(row(titles.slice(0, 1)), ['0'])
  assert.deepEqual(row(titles), [
    '0',
    '1',
    '2',
    '3',
    '4',
    '5',
    '6',
    '7',
    '8',
    '9',
  ])
  const hidden = { ...titles[0]!, dismissed: true }
  assert.deepEqual(row([hidden, titles[1]!, ...titles.slice(1)]), [
    '1',
    '2',
    '3',
    '4',
    '5',
    '6',
    '7',
    '8',
    '9',
    '10',
  ])
})
