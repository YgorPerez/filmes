// The English and romaji names of a title, and the two a profile picks
// (#4187), on the IMDb's documented shape: the primaryTitle, the originalTitle
// (which is romaji for a Japanese title) and rows of title.akas.

import { DatabaseSync } from 'node:sqlite'
import { expect, onTestFinished, test } from 'vite-plus/test'
import {
  billboardModel,
  copyAndMigrateDatabase,
  browseCatalog,
  history,
  makeEngine,
  type EngineServices,
  EXPORT_FORMATS,
  exportRatings,
  filmPage,
  filmTileMeta,
  readSessionSummary,
  recommend,
  recommendSession,
  type Run,
  type RunOptions,
  searchCatalog,
  searchTitles,
  shelves,
  confirmTonight,
  titleNames,
  titleNamesSet,
  titleSuggestions,
  type TitleNames,
} from '../src/index.ts'
import { Effect, Logger } from 'effect'
import { type Fixture, useFixture } from './fixture.ts'
import { addReleases, ORIGINAL, RELEASE } from './releases.ts'
import { titledCatalog } from './titled-catalog.ts'

// Pequenos Espíritos, an anime of the fixture, and O Farol de Areia, a
// Brazilian film.
const ANIME = 'tt9271302'
const FILM = 'tt9000101'

type Names = Partial<Record<'br' | 'en' | 'original' | 'romaji', string | null>>

/** Gives a title these names, as a rebuild would leave them. */
const rename = (
  { database }: { readonly database: string },
  id: string,
  { br = null, en = null, original = 'Original', romaji = null }: Names,
) => {
  using db = new DatabaseSync(database)
  db.prepare(
    'UPDATE filmes SET titulo = ?, titulo_br = ?, titulo_en = ?, titulo_original = ?, titulo_romaji = ? WHERE id = ?',
  ).run(en ?? original, br, en, original, romaji, id)
}

const TITAN = {
  br: 'Ataque dos Titãs',
  en: 'Attack on Titan',
  original: 'Shingeki no Kyojin',
  romaji: 'Shingeki no Kyojin',
}
const LIGHTHOUSE = {
  br: 'O Farol de Areia',
  en: 'The Sand Lighthouse',
  original: 'Il faro di sabbia',
}

/** One engine over the fixture, with its caches, as the app has. */
const oneEngine = (fixture: Fixture) => {
  const engine = makeEngine(fixture.vars)
  onTestFinished(() => engine.dispose())
  return async <A, E>(
    effect: Effect.Effect<A, E, EngineServices | Run>,
    options?: RunOptions,
  ): Promise<A> => {
    const outcome = await engine.run(effect, options)
    if (outcome.exitCode !== 0) throw new Error(outcome.output.error.message)
    return outcome.output
  }
}

type Ask = ReturnType<typeof oneEngine>

const choose = (ask: Ask, person: string, chosen: TitleNames) =>
  ask(titleNamesSet({ person, titleNames: chosen }), { owner: person })

const namesOf = async (ask: Ask, id: string, options?: RunOptions) => {
  const [tile] = await ask(filmTileMeta([id]), options)
  return [tile!.title, tile!.secondTitle]
}

test('without a choice an anime reads Brazilian then romaji, and any other title Brazilian then original', async () => {
  const fixture = useFixture()
  rename(fixture, ANIME, { ...TITAN, original: '進撃の巨人' })
  rename(fixture, FILM, LIGHTHOUSE)
  const ask = oneEngine(fixture)
  for (const options of [{ owner: 'bruno' }, {}]) {
    expect(await namesOf(ask, ANIME, options)).toEqual([
      'Ataque dos Titãs',
      'Shingeki no Kyojin',
    ])
    expect(await namesOf(ask, FILM, options)).toEqual([
      'O Farol de Areia',
      'Il faro di sabbia',
    ])
  }
  expect(await ask(titleNames({ person: 'bruno' }))).toEqual({
    person: 'bruno',
    titleNames: { main: 'brazilian', second: 'automatic' },
  })
})

test('a film from Japan that is no anime keeps its original as the second name', async () => {
  const fixture = useFixture()
  rename(fixture, 'tt9115502', { ...TITAN, original: '京都の雨' })
  expect(await namesOf(oneEngine(fixture), 'tt9115502')).toEqual([
    'Ataque dos Titãs',
    '京都の雨',
  ])
})

const FALLBACKS: ReadonlyArray<
  readonly [string, Names, TitleNames, readonly (string | undefined)[]]
> = [
  [
    'each name asked is the one said',
    { ...TITAN, original: '進撃の巨人' },
    { main: 'english', second: 'original' },
    ['Attack on Titan', '進撃の巨人'],
  ],
  [
    'no English name: the original',
    { ...TITAN, en: null },
    { main: 'english', second: 'brazilian' },
    ['Shingeki no Kyojin', 'Ataque dos Titãs'],
  ],
  [
    'no romaji: the original',
    LIGHTHOUSE,
    { main: 'romaji', second: 'english' },
    ['Il faro di sabbia', 'The Sand Lighthouse'],
  ],
  [
    'no Brazilian title: the original, and nothing twice',
    { original: 'Shingeki no Kyojin', romaji: 'Shingeki no Kyojin' },
    { main: 'brazilian', second: 'automatic' },
    ['Shingeki no Kyojin', undefined],
  ],
  [
    'the same name but for case and accents is not said twice',
    { br: 'Sao Paulo', original: 'SÃO PAULO' },
    { main: 'brazilian', second: 'original' },
    ['Sao Paulo', undefined],
  ],
  [
    'no second name asked',
    TITAN,
    { main: 'romaji', second: 'none' },
    ['Shingeki no Kyojin', undefined],
  ],
  [
    'automatic under romaji is the Brazilian title',
    TITAN,
    { main: 'romaji', second: 'automatic' },
    ['Shingeki no Kyojin', 'Ataque dos Titãs'],
  ],
]

for (const [name, names, chosen, expected] of FALLBACKS)
  test(`what a title is called: ${name}`, async () => {
    const fixture = useFixture()
    rename(fixture, ANIME, names)
    const ask = oneEngine(fixture)
    await choose(ask, 'bruno', chosen)
    expect(await namesOf(ask, ANIME, { owner: 'bruno' })).toEqual(expected)
    // SQL says the same pair.
    const page = await ask(browseCatalog({ kind: 'anime' }), {
      owner: 'bruno',
    })
    const film = page.films.find(({ id }) => id === ANIME)!
    expect([film.title, film.secondTitle]).toEqual(expected)
  })

test('two readers of one engine never share the names, and a new choice is read at once', async () => {
  const fixture = useFixture()
  rename(fixture, ANIME, TITAN)
  rename(fixture, FILM, LIGHTHOUSE)
  const ask = oneEngine(fixture)
  const read = async (owner?: string) => {
    const options = owner === undefined ? {} : { owner }
    const page = await ask(browseCatalog({ kind: 'anime', limit: 1 }), options)
    const title = await ask(filmPage({ id: ANIME }), options)
    return [page.films[0]!.title, title.title, title.secondTitle]
  }
  const brazilian = [
    'Ataque dos Titãs',
    'Ataque dos Titãs',
    'Shingeki no Kyojin',
  ]
  expect(await read('bruno')).toEqual(brazilian)
  await choose(ask, 'iara', { main: 'english', second: 'romaji' })
  const english = ['Attack on Titan', 'Attack on Titan', 'Shingeki no Kyojin']
  for (let round = 0; round < 2; round++) {
    expect(await read('iara')).toEqual(english)
    expect(await read('bruno')).toEqual(brazilian)
    expect(await read()).toEqual(brazilian)
  }
  await choose(ask, 'iara', { main: 'brazilian', second: 'automatic' })
  expect(await read('iara')).toEqual(brazilian)
})

test("the home's shelves are said by who sees them", async () => {
  const fixture = useFixture()
  const before = (await fixture.ok(shelves({ person: 'bruno' }))).shelves[0]!
    .films[0]!
  rename(fixture, before.id, LIGHTHOUSE)
  const ask = oneEngine(fixture)
  const first = async (options: RunOptions) =>
    (await ask(shelves({ person: 'bruno' }), options)).shelves[0]!.films[0]!
  expect((await first({ owner: 'bruno' })).title).toBe('O Farol de Areia')
  await choose(ask, 'iara', { main: 'english', second: 'none' })
  expect(await first({ owner: 'iara' })).toMatchObject({
    id: before.id,
    title: 'The Sand Lighthouse',
  })
  // A device of the Casa asks with no login, for the profile it has open.
  expect((await first({ reader: 'iara' })).title).toBe('The Sand Lighthouse')
  await choose(ask, 'bruno', { main: 'original', second: 'automatic' })
  expect(await first({ owner: 'bruno' })).toMatchObject({
    title: 'Il faro di sabbia',
    secondTitle: 'O Farol de Areia',
  })
})

test('the choice is in her file, only when it is not the default, and a wrong one is refused', async () => {
  const fixture = useFixture()
  const ask = oneEngine(fixture)
  const file = () => fixture.docs.read('people/bruno.md')
  const before = file()
  const chosen = { main: 'english', second: 'romaji' } as const
  expect(await choose(ask, 'bruno', chosen)).toMatchObject({ new: true })
  expect(file()).toMatch(/title_names: \{main: english, second: romaji\}/)
  expect(await choose(ask, 'bruno', chosen)).toMatchObject({ new: false })
  expect(await ask(titleNames({ person: 'bruno' }))).toMatchObject({
    titleNames: chosen,
  })
  await choose(ask, 'bruno', { main: 'brazilian', second: 'automatic' })
  expect(file()).toBe(before)
  for (const wrong of [
    { main: 'klingon', second: 'none' },
    { main: 'english' },
    'english',
  ])
    expect(
      (
        await fixture.run(
          titleNamesSet({ person: 'bruno', titleNames: wrong }),
          {},
          { owner: 'bruno' },
        )
      ).output,
    ).toMatchObject({ error: { code: 'invalid_usage' } })
})

test('a Sessão keeps the default names, and says them as each one reads', async () => {
  const fixture = useFixture()
  const ask = oneEngine(fixture)
  await choose(ask, 'bruno', { main: 'english', second: 'original' })
  const { films } = await fixture.ok(
    recommend({ attendees: ['bruno', 'iara'] }),
  )
  const { id } = films[0]!
  rename(fixture, id, LIGHTHOUSE)
  const opened = await ask(recommendSession({ attendees: ['bruno', 'iara'] }), {
    owner: 'bruno',
  })
  const session = opened.session.id
  expect(opened.films.find((film) => film.id === id)).toMatchObject({
    title: 'The Sand Lighthouse',
    secondTitle: 'Il faro di sabbia',
  })
  const file = fixture.docs.read(`sessions/${session}.md`)
  expect(file).toContain('O Farol de Areia')
  expect(file).not.toContain('The Sand Lighthouse')

  const confirmed = await ask(confirmTonight({ session, film: id }), {
    owner: 'bruno',
  })
  expect(confirmed.title).toBe('The Sand Lighthouse')
  const read = async (owner: string) => {
    const board = await ask(billboardModel({ session }), { owner })
    const summary = await ask(readSessionSummary(session), { owner })
    const card = board.films.find((film) => film.id === id)!
    return [
      [card.title, card.secondTitle],
      [board.tonight!.title, board.tonight!.secondTitle],
      [summary!.tonightTitle, summary!.tonightSecondTitle],
    ]
  }
  const english = ['The Sand Lighthouse', 'Il faro di sabbia']
  const brazilian = ['O Farol de Areia', 'Il faro di sabbia']
  expect(await read('bruno')).toEqual([english, english, english])
  expect(await read('iara')).toEqual([brazilian, brazilian, brazilian])

  const warnings: unknown[] = []
  const logger = Logger.make(({ logLevel, message }) => {
    if (logLevel === 'Warn') warnings.push(message)
  })
  const stored = await fixture.ok(
    readSessionSummary(session).pipe(Effect.provide(Logger.layer([logger]))),
    { FILMES_BANCO: `${fixture.database}.missing` },
    { owner: 'bruno' },
  )
  expect(stored?.tonightTitle).toBe('O Farol de Areia')
  expect(warnings).toEqual([['Reader names', 'missing_database']])
})

test('what goes to another service does not follow the choice', async () => {
  const fixture = useFixture()
  const ask = oneEngine(fixture)
  const files = async () => {
    const out = []
    for (const format of EXPORT_FORMATS)
      out.push(await ask(exportRatings('bruno', format), { owner: 'bruno' }))
    return out
  }
  const owner = { owner: 'bruno' }
  const { items } = await ask(
    history({ person: 'bruno', viewer: 'bruno' }),
    owner,
  )
  for (const { film } of items) rename(fixture, film, LIGHTHOUSE)
  const before = await files()
  await choose(ask, 'bruno', { main: 'romaji', second: 'brazilian' })
  expect(await files()).toEqual(before)
  expect(JSON.stringify(before)).toContain('The Sand Lighthouse')
})

/** The Catálogo with Attack on Titan in the place of the fixture's anime,
 * from rows of the shape IMDb and Wikidata document. */
const titanCatalog = (fixture: Fixture, films: string[] = []) =>
  titledCatalog(fixture, {
    originals: {
      [ANIME]: 'Shingeki no Kyojin',
      [FILM]: 'O Farol de Areia',
    },
    titles: [[ANIME, 'Ataque dos Titãs', 'IMDb BR']],
    rows: {
      'filmes.csv': films,
      'metadados_wikidata.csv': [`Q93500001,P345,${FILM},Wikidata,2026-11-20`],
      'rotulos_wikidata.csv': ['Q93500001,,The Sand Lighthouse,,'],
    },
    renamed: { [ANIME]: 'Attack on Titan' },
  })

test('a rebuild takes the English and the romaji names from what the Catálogo has', async () => {
  const fixture = useFixture()
  await titanCatalog(fixture)
  const ask = oneEngine(fixture)
  await choose(ask, 'bruno', { main: 'english', second: 'romaji' })
  const owner = { owner: 'bruno' }
  // IMDb's primaryTitle and its original, which is romaji.
  expect(await namesOf(ask, ANIME, owner)).toEqual([
    'Attack on Titan',
    'Shingeki no Kyojin',
  ])
  // Wikidata's label; no romaji, so the original.
  expect(await namesOf(ask, FILM, owner)).toEqual([
    'The Sand Lighthouse',
    'O Farol de Areia',
  ])
})

test('the search finds the romaji name and the short name of an anime', async () => {
  const fixture = useFixture()
  await titanCatalog(fixture)
  const ask = oneEngine(fixture)
  const found = async (query: string) => [
    (await ask(searchTitles({ query }))).titles[0]?.id,
    (await ask(searchCatalog({ query }))).shows[0]?.id,
    (await ask(browseCatalog({ q: query, kind: 'all' }))).films[0]?.id,
  ]
  for (const query of ['Shingeki no Kyojin', 'SNK', 'snk', 'AoT'])
    expect(await found(query)).toEqual([ANIME, ANIME, ANIME])
  const [show] = (await ask(searchCatalog({ query: 'snk' }))).shows
  expect(show).toMatchObject({
    title: 'Attack on Titan',
    mainTitle: 'Ataque dos Titãs',
    secondTitle: 'Shingeki no Kyojin',
  })
  // Never in part.
  expect((await ask(searchTitles({ query: 'sn' }))).titles).toEqual([])
})

test('a short name comes after the titles that say the word, and before the ones that only have its letters', async () => {
  const fixture = useFixture()
  const film = (n: number, title: string) =>
    `tt941870${n},${title},2010,90,900000,,film,`
  await titanCatalog(fixture, [
    film(1, 'Snk'),
    film(2, 'A Snk Tale'),
    film(3, 'Wasnkar'),
  ])
  const { titles } = await oneEngine(fixture)(searchTitles({ query: 'snk' }))
  expect(titles.map(({ id }) => id)).toEqual([
    'tt9418701',
    'tt9418702',
    ANIME,
    'tt9418703',
  ])
})

test.each(['rebuild', 'migration'])(
  '%s indexes an English name supplied only by Wikidata',
  async (source) => {
    const fixture = useFixture()
    await titanCatalog(fixture)
    let database = fixture.database
    if (source === 'migration') {
      // Restore the schema and the search keys from before #4187.
      {
        using db = new DatabaseSync(database)
        db.exec(`
        DROP INDEX adultos_por_filme;
        DROP TABLE siglas_de_titulos;
        ALTER TABLE pessoas DROP COLUMN nomes;
        ALTER TABLE filmes DROP COLUMN titulo_en;
        ALTER TABLE filmes DROP COLUMN titulo_romaji;
        DELETE FROM titulos_busca WHERE chave = 'the sand lighthouse';
        INSERT INTO titulos_busca_fts (titulos_busca_fts) VALUES ('rebuild');
        PRAGMA user_version = 153115146;
      `)
      }
      const destination = database + '.migrated'
      await copyAndMigrateDatabase({ source: database, destination })
      database = destination
    }
    const vars = { FILMES_BANCO: database }
    const query = 'The Sand Lighthouse'
    expect([
      (await fixture.ok(titleSuggestions([], query), vars))[0]?.id,
      (await fixture.ok(searchTitles({ query }), vars)).titles[0]?.id,
      (await fixture.ok(searchCatalog({ query }), vars)).films[0]?.id,
      (await fixture.ok(browseCatalog({ q: query, kind: 'all' }), vars))
        .films[0]?.id,
    ]).toEqual([FILM, FILM, FILM, FILM])
  },
)

test('English initials find Chinese and Korean anime', async () => {
  const fixture = useFixture()
  await titledCatalog(fixture, {
    originals: { tt9418711: 'Long Wang', tt9418712: 'Yong Wang' },
    rows: {
      'filmes.csv': [
        'tt9418711,Dragon King Returns,2010,90,9000,,show,',
        'tt9418712,King of Fire,2010,90,9000,,show,',
      ],
      'generos_imdb.csv': ['tt9418711,1,Animation', 'tt9418712,1,Animation'],
      'idiomas_originais.csv': [
        'tt9418711,Q9192,zh,Mandarin,Wikidata,2026-11-20',
        'tt9418712,Q9176,ko,Korean,Wikidata,2026-11-20',
      ],
    },
  })
  const ask = oneEngine(fixture)
  for (const [query, id] of [
    ['DKR', 'tt9418711'],
    ['KOF', 'tt9418712'],
  ] as const) {
    expect((await ask(titleSuggestions([], query)))[0]?.id).toBe(id)
    expect((await ask(searchTitles({ query }))).titles[0]?.id).toBe(id)
    expect((await ask(searchCatalog({ query }))).shows[0]?.id).toBe(id)
    expect(
      (await ask(browseCatalog({ q: query, kind: 'anime' }))).films[0]?.id,
    ).toBe(id)
  }
})

test('initials exclusive to a hidden release find the shown entry once', async () => {
  const fixture = addReleases(useFixture())
  const query = 'VSR'
  {
    using db = new DatabaseSync(fixture.database)
    db.prepare(
      'INSERT INTO siglas_de_titulos (sigla, filme_id) VALUES (?, ?)',
    ).run('vsr', RELEASE)
  }
  const ask = oneEngine(fixture)
  for (const results of [
    (await ask(searchTitles({ query }))).titles,
    (await ask(searchCatalog({ query }))).shows,
    await ask(titleSuggestions([], query)),
    (await ask(browseCatalog({ q: query, kind: 'all' }))).films,
  ])
    expect(results.map(({ id }) => id)).toEqual([ORIGINAL])
})
