import { appendFileSync, cpSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import {
  importTrakt,
  personCreate,
  personSeen,
  personStats,
  rebuild,
  type Vars,
  browseCatalog,
  browseCount,
  claimByLink,
  createClaimLink,
  follow,
  listCreate,
  signIn,
  type RunOptions,
  importLetterboxd,
  recommendSession,
  recordFeedback,
  yearInReview,
  yearsInReview,
  createHousehold,
  groupYearInReview,
  groupYearsInReview,
  householdHistory,
  type FeedbackRequest,
  type RecommendSessionRequest,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'
import { weightsWith } from '../recommendation/support.ts'
import { RECORDINGS } from '../sources/support.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

const DECEMBER: Vars = { FILMES_HOJE: '2026-12-02' }

// Progress

// The progress section of the Estatísticas (#617, map #586): her films
// against the curated lists, the top awards, the 250 highest IMDb ratings
// of the Catalog, the Séries de filmes she started and her watchlist. The
// counts are in tests/fixture/LEIAME.md ("Estatísticas").

/** A private Catalog with the awards, the curated lists and the
 * high-vote films of `tests/fixture/stats_progress`, rebuilt. */
const withProgressCatalog = async (fixture: Fixture): Promise<Vars> => {
  const catalog = join(fixture.root, 'catalog')
  cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
  for (const folder of ['awards', 'curated_lists', 'stats_progress'])
    for (const file of ['filmes.csv', 'entidades.csv', 'arestas.csv']) {
      const from = join(ROOT, 'tests/fixture', folder, file)
      if (!existsSync(from)) continue
      const to = join(catalog, file)
      // Both folders have the Palme d'Or: each row once.
      const there = new Set(readFileSync(to, 'utf8').split('\n'))
      const rows = readFileSync(from, 'utf8').split('\n').slice(1)
      for (const row of rows)
        if (row !== '' && !there.has(row)) appendFileSync(to, `${row}\n`)
    }
  const vars = { FILMES_CATALOGO: catalog }
  await fixture.ok(rebuild, vars)
  return vars
}

const olgaSaw = async (
  fixture: Fixture,
  films: ReadonlyArray<string>,
  vars: Vars,
) => {
  await fixture.ok(personCreate({ name: 'Olga' }), vars)
  for (const film of films)
    await fixture.ok(personSeen({ person: 'olga', film, author: AUTHOR }), vars)
}

// personStats progress:
test('a curated list and an award: how many of their films she saw', async () => {
  const fixture = useFixture()
  const vars = await withProgressCatalog(fixture)
  await olgaSaw(
    fixture,
    ['tt9041101', 'tt9041102', 'tt9028101', 'tt9028103'],
    vars,
  )

  const { progress } = await fixture.ok(
    personStats({ person: 'olga', period: 'all' }),
    vars,
  )

  // Berlin has no film in the Catalog. Cannes: A Coleção and A Palma
  // competed, O Pátio and A Travessia were nominated to the Palme d'Or.
  expect(progress.lists).toMatchObject([
    { key: 'Q1204187', label: 'na Criterion Collection', seen: 1, total: 1 },
    { key: 'Q42369', label: 'na competição de Cannes', seen: 2, total: 4 },
    { key: 'Q49024', label: 'na competição de Veneza', seen: 1, total: 1 },
  ])
  expect(progress.lists[1]?.titles).toEqual([
    { filmId: 'tt9028102', title: 'A Travessia', year: 2025, seen: false },
    { filmId: 'tt9041103', title: 'A Palma', year: 2025, seen: false },
    { filmId: 'tt9028101', title: 'O Pátio', year: 2025, seen: true },
    { filmId: 'tt9041101', title: 'A Coleção', year: 2025, seen: true },
  ])
  // Only O Pátio won one of the awards of the config; a nomination is
  // not a win.
  expect(progress.awards).toMatchObject([
    {
      key: 'Q102427',
      label: 'Oscar de melhor filme',
      seen: 1,
      total: 1,
      titles: [{ filmId: 'tt9028101', seen: true }],
    },
  ])
})

test('the highest IMDb ratings of the Catalog, with the minimum votes', async () => {
  const fixture = useFixture()
  const vars = await withProgressCatalog(fixture)
  // Topo Dois, Topo Três, Quase no Topo (24.999 votes, out) and As
  // Horas Lentas.
  await olgaSaw(
    fixture,
    ['tt9061702', 'tt9061703', 'tt9061704', 'tt9000104'],
    vars,
  )

  const all = await fixture.ok(
    personStats({ person: 'olga', period: 'all' }),
    vars,
  )
  // Five films have 25.000 votes or more and an IMDb rating.
  expect(all.progress.topRated).toMatchObject({ seen: 3, total: 5 })

  // The 3 highest: Topo Um and Topo Dois (9, the one with more votes
  // first) and Topo Três (8); As Horas Lentas (7,4) is out.
  const top3 = await fixture.ok(
    personStats({ person: 'olga', period: 'all' }),
    {
      ...vars,
      ...weightsWith(fixture, 'top_rated_size = 250', 'top_rated_size = 3'),
    },
  )
  expect(top3.progress.topRated).toMatchObject({
    seen: 2,
    total: 3,
    titles: [
      { title: 'Topo Um', seen: false },
      { title: 'Topo Dois', seen: true },
      { title: 'Topo Três', seen: true },
    ],
  })
})

test('Séries de filmes: complete, and almost complete with one missing', async () => {
  const fixture = useFixture()
  // Cais, Cais 2 and Cais 3 of the four of the Trilogia do Cais; both
  // films of the Díptico dos Lados; Estelar of a franchise, which is no
  // Série de filmes.
  await olgaSaw(
    fixture,
    ['tt9016501', 'tt9016502', 'tt9016503', 'tt9016521', 'tt9016522'],
    {},
  )
  await fixture.ok(
    personSeen({ person: 'olga', film: 'tt9016511', author: AUTHOR }),
  )

  const { progress } = await fixture.ok(
    personStats({ person: 'olga', period: 'all' }),
  )

  expect(progress.series.complete).toMatchObject([
    {
      key: 'Q9016503',
      label: 'Díptico dos Lados',
      seen: 2,
      total: 2,
      titles: [
        { title: 'Lado A', seen: true },
        { title: 'Lado B', seen: true },
      ],
    },
  ])
  expect(progress.series.almostComplete).toMatchObject([
    {
      key: 'Q9016501',
      label: 'Trilogia do Cais',
      seen: 3,
      total: 4,
      titles: [
        { filmId: 'tt9016504', seen: false },
        { title: 'Cais', seen: true },
        { title: 'Cais 2', seen: true },
        { title: 'Cais 3', seen: true },
      ],
      missing: { filmId: 'tt9016504', title: 'Cais: Origens', year: 2016 },
    },
  ])
})

test('the watchlist: films on it now, and how many of the listed she saw', async () => {
  const fixture = useFixture()
  const item = (imdb: string, title: string, year: number) => ({
    listed_at: '2025-03-10T21:00:00.000Z',
    type: 'movie',
    movie: { title, year, ids: { imdb } },
  })
  await fixture.ok(
    importTrakt({
      person: 'teo',
      original: 'trakt-teo.zip',
      content: zipOf([
        [
          'trakt-export/watchlist.json',
          JSON.stringify([
            item('tt9000301', 'Jardim Suspenso', 2017),
            item('tt9016501', 'Cais', 2010),
          ]),
        ],
      ]),
      author: AUTHOR,
    }),
  )
  await fixture.ok(
    personSeen({ person: 'teo', film: 'tt9016501', author: AUTHOR }),
  )

  const { progress } = await fixture.ok(
    personStats({ person: 'teo', period: 'all' }),
  )

  expect(progress.watchlist).toMatchObject({
    current: 1,
    listed: 2,
    seen: 1,
    titles: [
      { title: 'Jardim Suspenso', seen: false },
      { title: 'Cais', seen: true },
    ],
  })
})

// List progress

// Progress on her own Listas (#631, map #586): seen / total for each Lista
// she made and each one of whom she follows, and `personStats` narrowed to
// a Lista, whose set is its films she saw. A Lista counts only when she and
// whoever asks may both see it. Maré Baixa (102) is Drama and Romance, O
// Farol de Areia (101) and Cidade de Vidro (103) Drama (tests/fixture/
// LEIAME.md, "Estatísticas").

/** A new Conta and her own Pessoa. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = {
    account: result.account,
    owner: result.login.person,
  }
  return { person: result.login.person, as }
}

const saw = async (
  fixture: Fixture,
  person: string,
  films: ReadonlyArray<string>,
) => {
  for (const film of films)
    await fixture.ok(personSeen({ person, film, author: AUTHOR }))
}

const items = (films: ReadonlyArray<string>) => films.map((film) => ({ film }))

// personStats progress on Listas:
test('a Lista of 4 films with 2 seen, and the genres of the Lista', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await saw(fixture, ana.person, ['tt9000101', 'tt9000102', 'tt9000201'])
  const list = await fixture.ok(
    listCreate({
      title: 'Brasileiros',
      items: items(['tt9000101', 'tt9000102', 'tt9000103', 'tt9000402']),
    }),
    {},
    ana.as,
  )

  const all = await fixture.ok(
    personStats({ person: ana.person, period: 'all' }),
    {},
    ana.as,
  )
  expect(all.list).toBeNull()
  expect(all.progress.filmLists).toMatchObject([
    {
      id: list.id,
      title: 'Brasileiros',
      owner: 'ana',
      ownerName: 'Ana',
      seen: 2,
      total: 4,
      titles: [
        { filmId: 'tt9000103', seen: false },
        { filmId: 'tt9000402', seen: false },
        { filmId: 'tt9000101', seen: true },
        { filmId: 'tt9000102', seen: true },
      ],
    },
  ])

  const onList = await fixture.ok(
    personStats({ person: ana.person, period: 'all', list: list.id }),
    {},
    ana.as,
  )
  // Only O Farol de Areia and Maré Baixa: Ponte Aérea (201) is not on it.
  expect(onList.list).toEqual({
    id: list.id,
    title: 'Brasileiros',
    owner: 'ana',
  })
  expect(onList.totals.films).toBe(2)
  expect(onList.genres.mostWatched.map((g) => [g.label, g.films])).toEqual([
    ['Drama', 2],
    ['Romance', 1],
  ])
})

test('the Listas of whom she follows count while public; an empty one is out', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const caio = await signUp(fixture, 'caio', 'Caio')
  await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
  await saw(fixture, ana.person, ['tt9000101'])
  const create = (
    as: RunOptions,
    title: string,
    films: ReadonlyArray<string>,
    visibility: 'public' | 'private' = 'public',
  ) =>
    fixture.ok(listCreate({ title, items: items(films), visibility }), {}, as)
  const mine = await create(ana.as, 'Zebra', ['tt9000101'], 'private')
  await create(ana.as, 'Vazia', [])
  const his = await create(beto.as, 'Do Beto', ['tt9000101', 'tt9000102'])
  await create(beto.as, 'Só dele', ['tt9000101'], 'private')
  await create(caio.as, 'Do Caio', ['tt9000101'])

  const { progress } = await fixture.ok(
    personStats({ person: ana.person, period: 'all' }),
    {},
    ana.as,
  )

  // Hers first, even after his by title.
  expect(progress.filmLists).toMatchObject([
    {
      id: mine.id,
      title: 'Zebra',
      owner: 'ana',
      ownerName: 'Ana',
      seen: 1,
      total: 1,
    },
    {
      id: his.id,
      title: 'Do Beto',
      owner: 'beto',
      ownerName: 'Beto',
      seen: 1,
      total: 2,
    },
  ])
})

test('a keeper never sees her private Lista in her stats', async () => {
  const fixture = useFixture()
  const vera = await fixture.ok(
    signIn({ sub: 'g-vera', email: 'vera@example.org', name: null }),
  )
  if (vera.kind !== 'account') throw new Error('no account')
  const asVera: RunOptions = { account: vera.account, owner: 'vera' }
  const { token } = await fixture.ok(
    createClaimLink({ person: 'teo' }),
    {},
    asVera,
  )
  const teo = await fixture.ok(
    claimByLink({
      token,
      identity: { sub: 'g-teo', email: 'teo@example.org', name: null },
    }),
  )
  if (teo.kind !== 'account') throw new Error('no account')
  const asTeo: RunOptions = { account: teo.account, owner: 'teo' }
  const secret = await fixture.ok(
    listCreate({
      title: 'Segredo',
      items: items(['tt9000101']),
      visibility: 'private',
    }),
    {},
    asTeo,
  )

  const his = await fixture.ok(
    personStats({ person: 'teo', period: 'all' }),
    {},
    asTeo,
  )
  expect(his.progress.filmLists.map((l) => l.title)).toEqual(['Segredo'])

  const kept = await fixture.ok(
    personStats({ person: 'teo', period: 'all' }),
    {},
    asVera,
  )
  expect(kept.progress.filmLists).toEqual([])
  const narrowed = await fixture.run(
    personStats({ person: 'teo', period: 'all', list: secret.id }),
    {},
    asVera,
  )
  expect(narrowed.output).toMatchObject({ error: { code: 'not_found' } })
})

test('Galeria shows the missing films of a Lista only to someone who can see it', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  await saw(fixture, ana.person, ['tt9000101'])
  const list = await fixture.ok(
    listCreate({
      title: 'Minha lista',
      visibility: 'private',
      items: items(['tt9000101', 'tt9000102']),
    }),
    {},
    ana.as,
  )
  const request = { filmList: list.id, seen: 'unseen' } as const
  const page = await fixture.ok(browseCatalog(request), {}, ana.as)
  expect(page.films.map((f) => f.id)).toEqual(['tt9000102'])
  expect(await fixture.ok(browseCount(request), {}, ana.as)).toEqual({
    total: 1,
  })
  const denied = await fixture.run(
    browseCatalog({ filmList: list.id }),
    {},
    beto.as,
  )
  expect(denied.output).toMatchObject({ error: { code: 'not_found' } })
})

test('ten missing titles leave room for seen films and keep the full Lista count', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await saw(fixture, ana.person, ['tt9000101'])
  await fixture.ok(
    listCreate({
      title: 'Doze filmes',
      items: items([
        'tt9000101',
        'tt9000102',
        'tt9000103',
        'tt9000104',
        'tt9000105',
        'tt9000106',
        'tt9000201',
        'tt9000202',
        'tt9000203',
        'tt9000301',
        'tt9000302',
        'tt9000303',
      ]),
    }),
    {},
    ana.as,
  )
  const { progress } = await fixture.ok(
    personStats({ person: 'ana', period: 'all' }),
    {},
    ana.as,
  )
  const list = progress.filmLists[0]!
  expect(list).toMatchObject({ seen: 1, total: 12 })
  expect(list.titles).toHaveLength(11)
  expect(list.titles.filter((film) => !film.seen)).toHaveLength(10)
  expect(list.titles.at(-1)).toMatchObject({
    filmId: 'tt9000101',
    seen: true,
  })
})

// Year in review

// The Retrospectiva [year in review] of a Pessoa (#624, map #586): her year
// told as a story, from her Assistidas of the year and the Sessions she was
// among the Presentes of. Offered for a past year always, and for the
// current one from December 1st.

const TMDB_ON: Vars = {
  FILMES_TMDB_CHAVE: 'chave-de-teste',
  FILMES_GRAVACOES: RECORDINGS,
}

/** The six films her diary resolves, with her rating (0,5 to 5) on the
 * first entry of each. */
const FILMS = [
  ['Linha Cruzada', 2024, '5'],
  ['O Farol de Areia', 2012, '4.5'],
  ['Maré Baixa', 2015, '2'],
  ['Cidade de Vidro', 2018, '4'],
  ["Noite d'Estreia", 2022, '3.5'],
  ['Jardim Suspenso', 2017, '3'],
] as const

const day = (offset: number) =>
  new Date(Date.UTC(2025, 0, 1 + offset)).toISOString().slice(0, 10)

/** 101 days in a row from 2025-01-01, one film a day, the six in turn,
 * one film in 2024 and one in 2026. */
const olgaYear = () => {
  const rows = Array.from({ length: 101 }, (_, i) => {
    const [name, year, rating] = FILMS[i % FILMS.length]!
    return `${day(i)},${name},${year},https://boxd.it/r${i},${i < 6 ? rating : ''},,,${day(i)}`
  })
  rows.push(
    '2024-06-01,O Farol de Areia,2012,https://boxd.it/old,,,,2024-06-01',
    '2026-03-01,Cidade de Vidro,2018,https://boxd.it/new,,,,2026-03-01',
  )
  return zipOf([
    [
      'diary.csv',
      'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n' +
        rows.join('\n') +
        '\n',
    ],
  ])
}

const withOlgaYear = async (fixture: Fixture) => {
  await fixture.ok(personCreate({ name: 'Olga' }))
  await fixture.ok(
    importLetterboxd({
      person: 'olga',
      original: 'letterboxd-olga.zip',
      content: olgaYear(),
      author: AUTHOR,
    }),
    TMDB_ON,
  )
  return fixture
}

// yearInReview:
test('her first and last Assistida, and every 50th of the year', async () => {
  const fixture = await withOlgaYear(useFixture())

  const review = await fixture.ok(yearInReview({ person: 'olga', year: 2025 }))

  expect(review.person).toBe('olga')
  expect(review.year).toBe(2025)
  const brief = (v: { count: number; filmId: string; date: string } | null) =>
    v && [v.count, v.filmId, v.date]
  expect(brief(review.first)).toEqual([1, 'tt9000802', '2025-01-01'])
  expect(brief(review.last)).toEqual([101, 'tt9000203', '2025-04-11'])
  expect(review.milestones.map(brief)).toEqual([
    [50, 'tt9000101', '2025-02-19'],
    [100, 'tt9000103', '2025-04-10'],
  ])
  expect(review.first?.title).toBe('Linha Cruzada')
})

test('her top 5 of the year by Nota, on 1 to 10', async () => {
  const fixture = await withOlgaYear(useFixture())

  const { top } = await fixture.ok(yearInReview({ person: 'olga', year: 2025 }))

  // Maré Baixa, her 4 of 10, is the sixth.
  expect(top.map((f) => [f.title, f.rating])).toEqual([
    ['Linha Cruzada', 10],
    ['O Farol de Areia', 9],
    ['Cidade de Vidro', 8],
    ['Noite de Estreia', 7],
    ['Jardim Suspenso', 6],
  ])
})

test('the year in numbers: films, viewings, Reprises, release year and the streak', async () => {
  const fixture = await withOlgaYear(useFixture())

  const review = await fixture.ok(yearInReview({ person: 'olga', year: 2025 }))

  expect(review.totals).toMatchObject({ films: 6, viewings: 101 })
  // Three of her six films are Helena Prado's.
  expect(review.director).toMatchObject({ label: 'Helena Prado', films: 3 })
  // The 2025 O Farol de Areia came after the one of 2024, so every film
  // but five is a Reprise.
  expect(review.repeats).toEqual({ first: 5, repeats: 96 })
  expect(review.released).toEqual({ inYear: 0, earlier: 6 })
  // 2025-01-01 is a Wednesday; 2025-04-11 a Friday of the 15th week.
  expect(review.streak).toEqual({
    weeks: 15,
    start: '2025-01-01',
    end: '2025-04-11',
  })
})

test('nobody seen twice: no director nor actor, not the first of a tie at 1 (#1106)', async () => {
  const fixture = await withOlgaYear(useFixture())

  // 2024 has one film of hers, O Farol de Areia: everyone in it is at 1.
  const review = await fixture.ok(yearInReview({ person: 'olga', year: 2024 }))

  expect(review.totals.films).toBe(1)
  expect(review.director).toBeNull()
  expect(review.actor).toBeNull()
})

test('a year without Assistidas is empty, not an error', async () => {
  const fixture = await withOlgaYear(useFixture())

  const review = await fixture.ok(yearInReview({ person: 'olga', year: 2023 }))

  expect(review).toMatchObject({
    totals: { films: 0, viewings: 0, minutes: 0 },
    first: null,
    last: null,
    milestones: [],
    top: [],
    director: null,
    actor: null,
    streak: null,
    sessions: 0,
    favouriteChoice: null,
  })
})

test('the Sessions she was in and the Filme escolhido she liked most', async () => {
  const fixture = useFixture()
  const tell = async (rating: string) => {
    const { session, films } = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'iara'] }),
      DECEMBER,
      { owner: 'bruno' },
    )
    await fixture.ok(
      recordFeedback({
        session: session.id,
        film: films[0]!.id,
        ratings: [`bruno=${rating}`, 'iara=3'],
      }),
      DECEMBER,
      { owner: 'bruno' },
    )
    return { session: session.id, film: films[0]!.id }
  }
  const loved = await tell('4.5')
  await tell('3.5')

  const review = await fixture.ok(
    yearInReview({ person: 'bruno', year: 2026 }),
    DECEMBER,
    { owner: 'bruno' },
  )

  expect(review.sessions).toBe(2)
  expect(review.favouriteChoice).toMatchObject({
    session: loved.session,
    film: loved.film,
    rating: 9,
  })
})

test('the current year opens on December 1st', async () => {
  const fixture = await withOlgaYear(useFixture())

  const november = await fixture.run(
    yearInReview({ person: 'olga', year: 2026 }),
  )
  const later = await fixture.run(
    yearInReview({ person: 'olga', year: 2027 }),
    DECEMBER,
  )

  expect(november.output).toMatchObject({
    error: { code: 'invalid_usage' },
  })
  expect(later.output).toMatchObject({ error: { code: 'invalid_usage' } })
  expect(
    await fixture.ok(yearInReview({ person: 'olga', year: 2026 }), DECEMBER),
  ).toMatchObject({ year: 2026, totals: { films: 1 } })
})

test('a name of no one is unknown_person', async () => {
  const fixture = useFixture()

  const outcome = await fixture.run(
    yearInReview({ person: 'ninguem', year: 2025 }),
  )

  expect(outcome.output).toMatchObject({ error: { code: 'unknown_person' } })
})

// yearsInReview:
test('her years with an Assistida, the current one only from December 1st', async () => {
  const fixture = await withOlgaYear(useFixture())

  expect(await fixture.ok(yearsInReview({ person: 'olga' }))).toEqual([
    2025, 2024,
  ])
  expect(await fixture.ok(yearsInReview({ person: 'olga' }), DECEMBER)).toEqual(
    [2026, 2025, 2024],
  )
})

// Year in review group

// The Retrospectiva of a Casa or a group (#625, map #586): their year
// together, over a Casa's own Sessions (`household:`) or the Sessions
// every Pessoa asked was in. Bruno and Quim have the Casa do Vôlei, where
// Bruno hated the first night and both liked the second, the Casa da
// Praia, and one night without a Casa.

const AS_BRUNO = { owner: 'bruno' }

const told = async (
  fixture: Fixture,
  request: RecommendSessionRequest,
  reaction: Omit<FeedbackRequest, 'session' | 'film'>,
) => {
  const { session } = await fixture.ok(
    recommendSession({ count: 5, ...request }),
    undefined,
    AS_BRUNO,
  )
  await fixture.ok(
    recordFeedback({
      session: session.id,
      film: 'Pequenos Milagres',
      ...reaction,
    }),
    undefined,
    AS_BRUNO,
  )
  return session.id
}

const casa = async (fixture: Fixture, name: string) =>
  (
    await fixture.ok(
      createHousehold({ name, members: ['quim'] }),
      undefined,
      AS_BRUNO,
    )
  ).household

const year = async (fixture: Fixture) => {
  const volei = await casa(fixture, 'Casa do Vôlei')
  const praia = await casa(fixture, 'Casa da Praia')
  const divided = await told(
    fixture,
    { attendees: [], household: volei },
    { ratings: ['bruno=1', 'quim=5'] },
  )
  await told(
    fixture,
    { attendees: [], household: praia },
    { ratings: ['bruno=5', 'quim=5'] },
  )
  const liked = await told(
    fixture,
    { attendees: [], household: volei },
    { ratings: ['bruno=4', 'quim=4'] },
  )
  const alone = await told(
    fixture,
    { attendees: ['bruno', 'quim'] },
    { ratings: ['bruno=3', 'quim=3'] },
  )
  return { volei, divided, liked, alone }
}

const review = (
  fixture: Fixture,
  request: Parameters<typeof groupYearInReview>[0],
) => fixture.ok(groupYearInReview(request), DECEMBER, AS_BRUNO)

test('a Casa’s year: its own Sessions, the most liked and the most divided film', async () => {
  const fixture = useFixture()
  const { volei, divided, liked } = await year(fixture)

  const story = await review(fixture, { household: volei, year: 2026 })

  expect(story).toMatchObject({
    household: { slug: volei, name: 'Casa do Vôlei' },
    people: ['bruno', 'quim'],
    year: 2026,
    sessions: 2,
    withFeedback: 2,
  })
  expect(story.chosen.map((c) => c.session)).toEqual([liked, divided])
  // 8 and 8 of 10; 2 and 10 of 10.
  expect(story.mostLiked).toMatchObject({
    session: liked,
    liking: 0.8,
    spread: 0,
  })
  expect(story.mostDivided).toMatchObject({
    session: divided,
    liking: 0.6,
    spread: 0.8,
  })
  expect(story.bets.map((b) => b.person)).toEqual(['bruno', 'quim'])
})

test('a Casa’s Satisfação at the end of the year reads the Casa’s window', async () => {
  const fixture = useFixture()
  const { volei, liked } = await year(fixture)

  const story = await review(fixture, { household: volei, year: 2026 })
  const history = await fixture.ok(
    householdHistory({ household: volei }),
    undefined,
    AS_BRUNO,
  )

  expect(story.satisfaction?.session).toBe(liked)
  expect(story.satisfaction?.people).toEqual(
    history.satisfaction.map(({ person, satisfaction }) => ({
      person,
      satisfaction,
    })),
  )
})

test('a group’s year: every Session they were all in, Casa or not', async () => {
  const fixture = useFixture()
  const { alone } = await year(fixture)

  const story = await review(fixture, {
    people: ['quim', 'bruno'],
    year: 2026,
  })

  expect(story.household).toBeNull()
  expect(story.people).toEqual(['quim', 'bruno'])
  expect(story.sessions).toBe(4)
  expect(story.satisfaction?.session).toBe(alone)
  // The Praia night: 10 and 10 of 10, the latest of a tie.
  expect(story.mostLiked).toMatchObject({ liking: 1 })
})

test('only who is in it: a group without the Dono, a Casa she is not in', async () => {
  const fixture = useFixture()
  await year(fixture)
  const vera = { owner: 'vera' }

  const group = await fixture.run(
    groupYearInReview({ people: ['quim', 'iara'], year: 2026 }),
    DECEMBER,
    AS_BRUNO,
  )
  const house = await fixture.run(
    groupYearInReview({ household: 'casa-do-volei', year: 2026 }),
    DECEMBER,
    vera,
  )
  const both = await fixture.run(
    groupYearInReview({
      household: 'casa-do-volei',
      people: ['bruno'],
      year: 2026,
    }),
    DECEMBER,
    AS_BRUNO,
  )

  expect(group.output).toMatchObject({ error: { code: 'invalid_usage' } })
  expect(house.output).toMatchObject({
    error: { code: 'unknown_household' },
  })
  expect(both.output).toMatchObject({ error: { code: 'invalid_usage' } })
})

test('the years on offer: with a Session, the current one from December 1st', async () => {
  const fixture = useFixture()
  const { volei } = await year(fixture)
  const years = (vars?: Vars) =>
    fixture.ok(groupYearsInReview({ household: volei }), vars, AS_BRUNO)

  const november = await fixture.run(
    groupYearInReview({ household: volei, year: 2026 }),
    undefined,
    AS_BRUNO,
  )

  const history = (vars?: Vars) =>
    fixture.ok(householdHistory({ household: volei }), vars, AS_BRUNO)

  expect(await years()).toEqual([])
  expect(await years(DECEMBER)).toEqual([2026])
  // The Casa's page links them.
  expect((await history()).reviewYears).toEqual([])
  expect((await history(DECEMBER)).reviewYears).toEqual([2026])
  expect(november.output).toMatchObject({ error: { code: 'invalid_usage' } })
  expect(
    await fixture.ok(
      groupYearsInReview({ people: ['bruno', 'iara'] }),
      DECEMBER,
      AS_BRUNO,
    ),
  ).toEqual([])
})
