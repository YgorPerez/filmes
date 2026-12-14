import {
  appendFileSync,
  cpSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
} from 'node:fs'
import { join } from 'node:path'
import { expect, test, describe } from 'vite-plus/test'
import {
  filmPage,
  importLetterboxd,
  personCreate,
  personSeen,
  personState,
  personVeto,
  rebuild,
  TMDB_ATTRIBUTION,
  type Vars,
  filmDetails,
  Run,
  filmCards,
  markEpisodes,
  choiceSettingsSet,
  namePage,
  contentNotes,
  recommend,
  recordSeenBatch,
  releases,
  watchlistAdd,
  consult,
  importSimkl,
  importTrakt,
  importTvTime,
  recommendSession,
  recordFeedback,
} from '../src/index.ts'
import { ROOT, useFixture, type Fixture } from './fixture.ts'
import { RECORDED, RECORDINGS, OFFLINE } from './sources/support.ts'
import { titledCatalog } from './titled-catalog.ts'
import { zipOf } from './imports/zip.ts'
import { Effect } from 'effect'
import { tasteWeights } from './recommendation/support.ts'

// Film page

// The film page (#472): everything the Catálogo knows of one film, and,
// for whoever looks, her own Fatos on it and why she would like it.

const folderZip = (folder: string) =>
  zipOf(
    readdirSync(folder)
      .sort()
      .map((name) => [name, readFileSync(join(folder, name))] as const),
  )

/** O Farol de Areia with an original title and an IMDb BR title. */
const FAROL = {
  originals: { tt9000101: 'The Sand Lighthouse' },
  titles: [['tt9000101', 'O Farol', 'IMDb BR']] as const,
}

/** Taste neighbours the small fixture can give: 3 of them, 5 films in
 * common, as in the bet's tests. */
const fewNeighbours = (fixture: Fixture): Vars => {
  const weights = readFileSync(join(ROOT, 'config/weights.toml'), 'utf8')
  const from = 'k = 50\nmin_shared = 10'
  if (!weights.includes(from)) throw new Error(`weights.toml has no ${from}`)
  const file = join(fixture.root, 'weights-test.toml')
  writeFileSync(file, weights.replace(from, 'k = 3\nmin_shared = 5'))
  return { FILMES_PESOS: file }
}

test('the film’s Catálogo data: titles, credits, genres and IMDb', async () => {
  const fixture = useFixture()

  const page = await fixture.ok(filmPage({ id: 'tt9000101' }))

  expect(page).toMatchObject({
    id: 'tt9000101',
    title: 'O Farol de Areia',
    originalTitle: null,
    year: 2012,
    runtime: 112,
    duration: '1h52',
    votes: 45000,
    imdbUrl: 'https://www.imdb.com/title/tt9000101/',
    directors: [{ id: 'Q9000001', name: 'Helena Prado' }],
    writers: [{ id: 'Q9001901', name: 'Ana Ruiz' }],
    cast: [],
    series: [],
    viewer: null,
  })
})

test('an id out of the Catálogo is unknown_target', async () => {
  const fixture = useFixture()

  const outcome = await fixture.run(filmPage({ id: 'tt0000000' }))

  expect(outcome).toEqual({
    exitCode: 1,
    output: {
      error: {
        code: 'unknown_target',
        message: 'tt0000000 não está no Catálogo',
      },
    },
  })
})

test('the viewer’s Nota, Já visto and Evidence on a film she rated', async () => {
  const fixture = useFixture()

  const page = await fixture.ok(filmPage({ id: 'tt9000101', viewer: 'bruno' }))

  expect(page.viewer).toMatchObject({
    person: 'bruno',
    rating: {
      value: 10,
      text: '10',
      date: '2025-06-01',
      source: 'Letterboxd do Bruno',
    },
    seen: { date: '2025-06-01', source: 'Letterboxd do Bruno' },
    watchlist: null,
    vetoes: [],
    statements: [],
  })
  // #930: her Já visto is in `seen`, not the first of the lines. Her
  // lines through Helena Prado's direction are one (#1535): the metadado
  // agregado's words, the strongest Força, and each line, with its Fonte,
  // in `details`.
  expect(page.viewer?.lines[0]).toEqual({
    strength: 'strong',
    text: 'dirigido por Helena Prado, como 2 filmes a que deu nota alta: Maré Baixa (2015) e Cidade de Vidro (2018)',
    source: null,
    against: false,
    details: [
      {
        text: 'deu 9 de 10 a Maré Baixa (2015), também de Helena Prado',
        source: 'Letterboxd do Bruno',
        strength: 'strong',
      },
      {
        text: 'dirigido por Helena Prado, como 2 filmes a que deu nota alta: Maré Baixa (2015) e Cidade de Vidro (2018)',
        source: 'Wikidata',
        strength: 'moderate',
      },
      {
        text: 'deu 8 de 10 a Cidade de Vidro (2018), também de Helena Prado',
        source: 'Letterboxd do Bruno',
        strength: 'moderate',
      },
    ],
  })
  expect(
    page.viewer?.lines.filter((line) => line.text.includes('Helena Prado')),
  ).toHaveLength(1)
  expect(page.viewer?.lines.map((line) => line.text)).not.toContain('já viu')
})

// #930: the tags and the review her Letterboxd brought are hers, but not
// sentences she said: each comes with what it is, the tag without "tag: ".
test('the tags and the review of her Letterboxd, apart from what she said', async () => {
  const fixture = useFixture()
  await fixture.ok(personCreate({ name: 'Olga' }))
  await fixture.ok(
    importLetterboxd({
      person: 'olga',
      original: 'letterboxd-olga.zip',
      content: folderZip(join(ROOT, 'tests/fixture/letterboxd/olga')),
      author: { name: 'Dono', email: 'dono@example.org' },
    }),
    RECORDED,
  )

  const page = await fixture.ok(filmPage({ id: 'tt9000101', viewer: 'olga' }))

  expect(
    page.viewer?.statements.map(({ kind, text }) => ({ kind, text })),
  ).toEqual(
    expect.arrayContaining([
      {
        kind: 'review',
        text: 'Lindo, triste e lento. Vi duas vezes, "de novo".',
      },
      { kind: 'tag', text: 'cinema' },
      { kind: 'tag', text: 'chuva' },
    ]),
  )
})

test('a film the viewer never rated: no Nota, and her Nota prevista', async () => {
  const fixture = useFixture()

  const page = await fixture.ok(
    filmPage({ id: 'tt9000601', viewer: 'bruno' }),
    fewNeighbours(fixture),
  )

  expect(page.title).toBe('Pequenos Milagres')
  expect(page.viewer).toMatchObject({ rating: null, seen: null })
  expect(page.viewer?.predicted).toMatchObject({ text: '8,8' })
  expect(page.viewer?.predicted?.value).toBeCloseTo(8.84, 2)
  expect(page.viewer?.lines.length).toBeGreaterThan(0)
})

test('the top-billed cast and the series in release order', async () => {
  const fixture = useFixture()

  const flight = await fixture.ok(filmPage({ id: 'tt9001902' }))
  const pier = await fixture.ok(filmPage({ id: 'tt9016502' }))

  expect(flight.cast).toEqual([{ id: 'Q9001902', name: 'Rita Lobo' }])
  expect(pier.series).toEqual([
    {
      id: 'Q9016501',
      name: 'Trilogia do Cais',
      films: [
        { id: 'tt9016501', title: 'Cais', year: 2010, current: false },
        { id: 'tt9016502', title: 'Cais 2', year: 2012, current: true },
        { id: 'tt9016503', title: 'Cais 3', year: 2014, current: false },
        {
          id: 'tt9016504',
          title: 'Cais: Origens',
          year: 2016,
          current: false,
        },
      ],
    },
  ])
})

test('the viewer’s Veto on one of the film’s entities and her Declarado on it', async () => {
  const fixture = useFixture()
  await fixture.ok(
    personVeto({
      person: 'bruno',
      text: 'nunca vê terror',
      target: 'Q9001801',
    }),
  )
  await fixture.ok(
    personState({
      person: 'bruno',
      text: 'odiei o final',
      target: 'tt9001801',
      reaction: 'dislike',
      source: 'conversa',
      date: '2026-11-02',
    }),
  )

  const page = await fixture.ok(filmPage({ id: 'tt9001801', viewer: 'bruno' }))

  expect(page.viewer?.vetoes).toEqual([
    {
      id: expect.any(String),
      text: 'nunca vê terror',
      target: 'Terror',
      onFilm: false,
    },
  ])
  expect(page.viewer?.statements).toEqual([
    {
      id: expect.any(String),
      text: 'odiei o final',
      date: '2026-11-02',
      source: 'conversa',
      kind: 'said',
      reaction: 'dislike',
    },
  ])
})

// #1542: the misto of "Quer dizer por quê?" is a Declarado with no
// reaction: the page shows it as hers, beside the one for the film, and
// says which way each counts.
test('a Declarado with no reaction is hers on the page, with no side', async () => {
  const fixture = useFixture()
  const state = (text: string, reaction?: 'like') =>
    fixture.ok(
      personState({
        person: 'bruno',
        text,
        target: 'tt9001801',
        ...(reaction ? { reaction } : {}),
        source: 'página do filme',
        date: '2026-11-02',
      }),
    )
  await state('bonito, mas longo demais')
  await state('a trilha é ótima', 'like')

  const page = await fixture.ok(filmPage({ id: 'tt9001801', viewer: 'bruno' }))

  expect(
    page.viewer?.statements.map(({ text, reaction }) => ({ text, reaction })),
  ).toEqual(
    expect.arrayContaining([
      { text: 'bonito, mas longo demais', reaction: null },
      { text: 'a trilha é ótima', reaction: 'like' },
    ]),
  )
})

// #473: the page takes a Veto on the film out by its fato_id, and says
// which Vetos are on the film itself.
test('a Veto on the film itself, with the fato_id that removes it', async () => {
  const fixture = useFixture()
  const veto = await fixture.ok(
    personVeto({ person: 'bruno', text: 'nunca mais', target: 'tt9001801' }),
  )

  const page = await fixture.ok(filmPage({ id: 'tt9001801', viewer: 'bruno' }))

  expect(page.viewer?.vetoes).toEqual([
    {
      id: veto.veto.factId,
      text: 'nunca mais',
      target: 'Porão Escuro',
      onFilm: true,
    },
  ])
})

// #473: a Nota from her file carries the fato_id that edits it in place.
test('a Nota written on the site, with the fato_id that edits it', async () => {
  const fixture = useFixture()
  const seen = await fixture.ok(
    personSeen({ person: 'bruno', film: 'tt9001801', rating: '6/10' }),
  )

  const page = await fixture.ok(filmPage({ id: 'tt9001801', viewer: 'bruno' }))

  expect(page.viewer?.rating).toMatchObject({
    id: seen.seen.factId,
    value: 6,
  })
})

test('the Brazilian title first, the original below it', async () => {
  const fixture = useFixture()
  const vars = await titledCatalog(fixture, FAROL)

  const titled = await fixture.ok(filmPage({ id: 'tt9000101' }), vars)
  const plain = await fixture.ok(filmPage({ id: 'tt9000102' }), vars)

  expect(titled).toMatchObject({
    title: 'O Farol',
    originalTitle: 'The Sand Lighthouse',
  })
  expect(plain).toMatchObject({ title: 'Maré Baixa', originalTitle: null })
})

test('the Ficha técnica and the backdrop, from the recordings (#570)', async () => {
  const fixture = useFixture()

  const page = await fixture.ok(filmPage({ id: 'tt9055801' }), RECORDED)

  expect(page.details).toMatchObject({
    id: 'tt9055801',
    ageRating: '14',
    backdrop: 'https://image.tmdb.org/t/p/w1280/fIcHaB.jpg',
  })
  expect(page.details.cast).toHaveLength(10)
  expect(page.attributions).toEqual([TMDB_ATTRIBUTION])
})

test("the critics' score, asked of OMDb for the page's one film (#570)", async () => {
  const fixture = useFixture()
  const catalog = join(fixture.root, 'catalogo')
  cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
  const csv = readFileSync(
    join(ROOT, 'tests/fixture/critics/filmes.csv'),
    'utf8',
  )
  appendFileSync(join(catalog, 'filmes.csv'), csv.slice(csv.indexOf('\n') + 1))
  const vars = { ...RECORDED, FILMES_CATALOGO: catalog }
  await fixture.ok(rebuild, vars)

  const scored = await fixture.ok(filmPage({ id: 'tt9028201' }), vars)
  const unscored = await fixture.ok(filmPage({ id: 'tt9028202' }), vars)
  const noKey = await fixture.ok(filmPage({ id: 'tt9028201' }), {
    FILMES_CATALOGO: catalog,
  })

  expect(scored.critics).toEqual([
    '93% no Rotten Tomatoes',
    'nota 81 no Metacritic',
  ])
  expect(unscored.critics).toEqual([])
  expect(noKey.critics).toEqual([])
})

/** The catalog with Poeira's genre as `label`, English only on Wikidata
 * when `english`, and `more` rows appended to `arestas.csv` and
 * `entidades.csv`. */
const genreCatalog = (
  fixture: Fixture,
  label: string,
  more: {
    readonly english?: boolean
    readonly edges?: string
    readonly entities?: string
  } = {},
) => {
  const read = (name: string) =>
    readFileSync(join(ROOT, 'tests/fixture/catalogo', name), 'utf8')
  return titledCatalog(fixture, {
    files: {
      'entidades.csv':
        read('entidades.csv').replace(
          'Q9001904,faroeste',
          `Q9001904,${label}`,
        ) + (more.entities ?? ''),
      'arestas.csv': read('arestas.csv') + (more.edges ?? ''),
      'rotulos_wikidata.csv':
        read('rotulos_wikidata.csv') +
        (more.english ? `Q9001904,,${label},,\n` : ''),
    },
  })
}

test('a genre with no Portuguese words has no line on the page, never its English label (#1086)', async () => {
  const fixture = useFixture()
  const vars = await genreCatalog(fixture, 'science fiction action film', {
    english: true,
  })

  const page = await fixture.ok(
    filmPage({ id: 'tt9001904', viewer: 'bruno' }),
    vars,
  )

  expect(page.viewer?.lines.map((line) => line.text).join('\n')).not.toMatch(
    /science fiction|film\b/u,
  )
})

test('the genre lines are one line, where the strongest stood (#1086)', async () => {
  const fixture = useFixture()
  const films = [
    'tt9000101',
    'tt9000102',
    'tt9000103',
    'tt9000301',
    'tt9001904',
  ]
  const vars = await genreCatalog(fixture, 'faroeste', {
    entities: 'Q9001999,drama\n',
    edges: films
      .map((film) => `${film},genero,Q9001999,Wikidata,2026-11-20\n`)
      .join(''),
  })

  const page = await fixture.ok(
    filmPage({ id: 'tt9001904', viewer: 'bruno' }),
    vars,
  )
  const lines = page.viewer?.lines.map((line) => line.text) ?? []

  expect(lines.filter((line) => line.startsWith('do gênero'))).toEqual([])
  expect(lines).toContainEqual(
    expect.stringMatching(
      /^dos gêneros (?:faroeste e drama|drama e faroeste), como filmes a que deu nota alta: O Farol de Areia \(2012\), Maré Baixa \(2015\) e Cidade de Vidro \(2018\)$/u,
    ),
  )
})

// Film details

// The Ficha técnica (#558): what the Catálogo knows of a film beyond its
// card, read from the rebuilt SQLite only.

test('a film with crew, country, language and a ClassInd row comes out with each', async () => {
  const fixture = useFixture()

  const [details] = await fixture.ok(filmDetails({ films: ['tt9055801'] }))

  expect(details).toEqual({
    id: 'tt9055801',
    runtime: '1h44',
    countries: [{ id: 'Q9055806', name: 'Terra Firme' }],
    originalLanguages: [
      { id: 'Q1860', name: 'inglês' },
      { id: 'Q5146', name: 'português' },
    ],
    studios: [{ id: 'Q9055807', name: 'Estúdio Aurora' }],
    distributors: [{ id: 'Q9055808', name: 'Distribuidora Farol' }],
    crew: {
      director: [{ id: 'Q9055801', name: 'Irene Faria' }],
      writer: [{ id: 'Q9055802', name: 'Paulo Sena' }],
      // The Portuguese label wins over the entity's.
      cinematography: [{ id: 'Q9055803', name: 'Lúcia Mendes' }],
      // No Portuguese label: the English one.
      producer: [{ id: 'Q9055804', name: 'Mark Ellis' }],
      music: [{ id: 'Q9055805', name: 'Joana Brito' }],
    },
    // The IMDb's top 3 in billing order (the second has no Wikidata item),
    // then the other cast edges by name.
    cast: [
      { id: 'Q9055811', name: 'Zeca Prates', photo: null, character: null },
      { id: 'Q9055809', name: 'Bruna Leal', photo: null, character: null },
      { id: 'Q9055810', name: 'Ana Torres', photo: null, character: null },
      { id: 'Q9055812', name: 'Carlos Dias', photo: null, character: null },
    ],
    // ClassInd only, never the MPA's R.
    ageRating: '14',
    ageRatingSource: 'Wikidata',
    tags: [],
    backdrop: null,
    attributions: [],
  })
})

test('a film with nothing comes out with empty lists and nulls, in the order asked', async () => {
  const fixture = useFixture()

  const details = await fixture.ok(
    filmDetails({ films: ['tt9055802', 'tt9055801'] }),
  )

  expect(details.map((d) => d.id)).toEqual(['tt9055802', 'tt9055801'])
  expect(details[0]).toEqual({
    id: 'tt9055802',
    runtime: null,
    countries: [],
    originalLanguages: [],
    studios: [],
    distributors: [],
    crew: {
      director: [],
      writer: [],
      cinematography: [],
      producer: [],
      music: [],
    },
    cast: [],
    ageRating: null,
    ageRatingSource: null,
    tags: [],
    backdrop: null,
    attributions: [],
  })
})

test('an id out of the Catálogo fails unknown_target', async () => {
  const fixture = useFixture()

  const outcome = await fixture.run(
    filmDetails({ films: ['tt9055801', 'tt0000000'] }),
  )

  expect(outcome.exitCode).toBe(1)
  expect(outcome.output).toEqual({
    error: {
      code: 'unknown_target',
      message: 'tt0000000 não está no Catálogo',
    },
  })
})

test('with TMDB, the cast comes with photos and characters, matched to the Catálogo by name', async () => {
  const fixture = useFixture()

  const [details] = await fixture.ok(
    filmDetails({ films: ['tt9055801'] }),
    RECORDED,
  )

  // TMDB's billing order, up to 10.
  expect(details?.cast).toHaveLength(10)
  expect(details?.cast.slice(0, 4)).toEqual([
    {
      id: 'Q9055811',
      name: 'Zeca Prates',
      photo: 'https://image.tmdb.org/t/p/w185/zEcAPrAtEs.jpg',
      character: 'Tomé',
    },
    // No one of that name in the film's cast: no link.
    { id: null, name: 'Rita Novaes', photo: null, character: 'Dora' },
    // "Ana Tôrres" folds to the Catálogo's "Ana Torres", whose name it takes.
    {
      id: 'Q9055810',
      name: 'Ana Torres',
      photo: 'https://image.tmdb.org/t/p/w185/aNaToRrEs.jpg',
      character: 'Lia',
    },
    { id: null, name: 'Figurante 1', photo: null, character: 'Passageiro 1' },
  ])
  // Wikidata's ClassInd 14 wins over TMDB's 16.
  expect(details).toMatchObject({
    ageRating: '14',
    ageRatingSource: 'Wikidata',
    backdrop: 'https://image.tmdb.org/t/p/w1280/fIcHaB.jpg',
    attributions: [TMDB_ATTRIBUTION],
  })
})

test("with no ClassInd in Wikidata, the age rating is TMDB's BR certification", async () => {
  const fixture = useFixture()

  const [details] = await fixture.ok(
    filmDetails({ films: ['tt9055802'] }),
    RECORDED,
  )

  expect(details).toMatchObject({
    cast: [],
    ageRating: '10',
    ageRatingSource: 'TMDB',
    backdrop: 'https://image.tmdb.org/t/p/w1280/vAzIaPt.jpg',
    attributions: [TMDB_ATTRIBUTION],
  })
})

test("an empty TMDB answer leaves the Catálogo's Ficha", async () => {
  const fixture = useFixture()

  const [withTmdb] = await fixture.ok(
    filmDetails({ films: ['tt9000105'] }),
    RECORDED,
  )
  const [catalogOnly] = await fixture.ok(filmDetails({ films: ['tt9000105'] }))

  expect(withTmdb).toEqual(catalogOnly)
  expect(withTmdb?.attributions).toEqual([])
})

test("without the TMDB key, the Catálogo's Ficha and the card's warning once", async () => {
  const fixture = useFixture()

  const { details, warnings } = await fixture.ok(
    Effect.gen(function* () {
      const details = yield* filmDetails({
        films: ['tt9055801', 'tt9055802'],
      })
      return { details, warnings: yield* (yield* Run).warnings }
    }),
    { FILMES_TMDB_CHAVE: undefined },
  )

  expect(details[0]?.cast[0]).toEqual({
    id: 'Q9055811',
    name: 'Zeca Prates',
    photo: null,
    character: null,
  })
  expect(details.map((d) => d.backdrop)).toEqual([null, null])
  expect(details[1]?.ageRating).toBeNull()
  expect(warnings).toEqual([
    'TMDB sem chave de API (defina FILMES_TMDB_CHAVE); os filmes saem sem capa, sem título em português e sem sinopse',
  ])
})

/** Rebuilds the fixture over a catalog copy with the films of
 * `tests/fixture/film_tags` (genome and MovieLens tags) and of
 * `tests/fixture/model_tags` (Tags do modelo only). */
const addTaggedFilms = async (fixture: Fixture): Promise<void> => {
  const catalog = join(fixture.root, 'catalog')
  cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
  const extra = [
    ['film_tags', 'filmes.csv'],
    ['film_tags', 'genoma.csv'],
    ['film_tags', 'tags_movielens.csv'],
    ['model_tags', 'filmes.csv'],
    ['model_tags', 'tags_do_modelo.csv'],
  ] as const
  for (const [folder, file] of extra) {
    const csv = readFileSync(join(ROOT, 'tests/fixture', folder, file), 'utf8')
    const target = join(catalog, file)
    appendFileSync(
      target,
      existsSync(target) ? csv.slice(csv.indexOf('\n') + 1) : csv,
    )
  }
  await fixture.ok(rebuild, { FILMES_CATALOGO: catalog })
}

test('the own tags with a label come out in order, up to 5, genome first, never a Tag do modelo', async () => {
  const fixture = useFixture()
  await addTaggedFilms(fixture)

  const details = await fixture.ok(
    filmDetails({
      films: ['tt9056501', 'tt9056503', 'tt9056502', 'tt9043101'],
    }),
  )

  expect(details.map((d) => d.tags)).toEqual([
    // "great" is hidden and "made up tag" has no label; "melancholic" is
    // the sixth; the MovieLens "twist ending" loses to the genome.
    [
      { tag: 'dark', label: 'sombrio' },
      { tag: 'atmospheric', label: 'atmosférico' },
      { tag: 'surreal', label: 'surreal' },
      { tag: 'funny', label: 'engraçado' },
      { tag: 'stylized', label: 'estilizado' },
    ],
    // "twist ending" is below the genome's 0.6.
    [{ tag: 'melancholic', label: 'melancólico' }],
    // No genome: the MovieLens tags from 3 users ("dark" has 2); "007
    // (series)" has the label of "007", which is shown once.
    [
      { tag: 'atmospheric', label: 'atmosférico' },
      { tag: '007', label: '007' },
      { tag: 'funny', label: 'engraçado' },
    ],
    // Riso Solto has only Tags do modelo.
    [],
  ])
})

test('a film with only another country’s rating shows it converted, with the country (#1222)', async () => {
  const fixture = useFixture()

  // tt9000102 has the Kijkwijzer's AL and no ClassInd; tt9055801 has one.
  const [converted, classInd] = await fixture.ok(
    filmDetails({ films: ['tt9000102', 'tt9055801'] }),
  )

  expect(converted?.ageRating).toBeNull()
  expect(converted?.convertedRating).toEqual({
    rating: 'L',
    from: 'convertida do Kijkwijzer AL (Países Baixos)',
  })
  expect(classInd?.ageRating).toBe('14')
  expect(classInd).not.toHaveProperty('convertedRating')
})

// Film cards

// The public card of a film (#275): what the Link da Sessão shows the
// Presentes, with no Evidence or Nota prevista. Since #573 it carries the
// Ficha técnica, catalog facts only.

test('each film’s card, in the order asked; an id out of the Catálogo is left out', async () => {
  const fixture = useFixture()

  const cards = await fixture.ok(
    filmCards(['tt9001901', 'tt0000000', 'tt9000102']),
  )

  expect(cards.map((c) => c.id)).toEqual(['tt9001901', 'tt9000102'])
  expect(cards[1]).toMatchObject({
    id: 'tt9000102',
    title: 'Maré Baixa',
    year: 2015,
  })
  // The IMDb chip says the votes too, as the Cartaz's (#1288).
  expect(cards[1]?.votesText).toMatch(/^\d/u)
  for (const card of cards)
    expect(Object.keys(card).sort()).toEqual([
      'ageRating',
      'details',
      'duration',
      'endYear',
      'genres',
      'id',
      'imdbRating',
      'kind',
      'originalTitle',
      'poster',
      'seasons',
      'synopsis',
      'title',
      'votesText',
      'year',
    ])
})

test('the card carries the Ficha técnica and its age rating, from the recordings', async () => {
  const fixture = useFixture()

  const [withWikidata, withTmdb] = await fixture.ok(
    filmCards(['tt9055801', 'tt9055802']),
    RECORDED,
  )

  // Wikidata's ClassInd 14; TMDB's cast and backdrop.
  expect(withWikidata?.ageRating).toBe('14')
  expect(withWikidata?.details).toMatchObject({
    id: 'tt9055801',
    ageRating: '14',
    backdrop: 'https://image.tmdb.org/t/p/w1280/fIcHaB.jpg',
  })
  expect(withWikidata?.details.cast[0]).toMatchObject({
    name: 'Zeca Prates',
    character: 'Tomé',
  })
  // No ClassInd in Wikidata: TMDB's BR certification.
  expect(withTmdb?.ageRating).toBe('10')
  expect(withTmdb?.details.ageRatingSource).toBe('TMDB')
})

// Show page

// The title page of a Série de TV (#529): the film page (#472) with the
// show's seasons and episodes, and the viewer's place in it.

const VILA = 'tt9050701'
const ESTACAO = 'tt9050703'

test('a show’s page has its year range and its seasons, specials left out', async () => {
  const fixture = useFixture()

  const page = await fixture.ok(filmPage({ id: VILA }))

  expect(page).toMatchObject({
    id: VILA,
    kind: 'show',
    title: 'Vila Serena',
    year: 2019,
    endYear: 2022,
  })
  expect(page.seasons.map((s) => s.number)).toEqual([1, 2, 3])
  expect(page.seasons[0]).toEqual({
    number: 1,
    episodes: [
      {
        episode: 'tt9050711',
        season: 1,
        number: 1,
        code: 'T1E1',
        title: 'Chegada',
        year: 2019,
        runtime: 44,
      },
      {
        episode: 'tt9050712',
        season: 1,
        number: 2,
        code: 'T1E2',
        title: 'A Maré Volta',
        year: 2019,
        runtime: 46,
      },
    ],
  })
})

test('a show with no IMDb runtime says its episodes’ median', async () => {
  const fixture = useFixture()

  const page = await fixture.ok(filmPage({ id: ESTACAO }))

  expect(page).toMatchObject({
    runtime: 30,
    duration: '30min',
    endYear: null,
  })
})

test('a film’s page is a film, with no seasons', async () => {
  const fixture = useFixture()

  const page = await fixture.ok(filmPage({ id: 'tt9000101' }))

  expect(page).toMatchObject({ kind: 'film', endYear: null, seasons: [] })
})

test('the viewer’s progress: what she watched and the next episode', async () => {
  const fixture = useFixture()

  const page = await fixture.ok(filmPage({ id: ESTACAO, viewer: 'vera' }))

  expect(page.viewer?.progress).toEqual({
    watched: ['tt9050731', 'tt9050732'],
    last: 'T1E2',
    next: {
      episode: 'tt9050733',
      season: 2,
      number: 1,
      code: 'T2E1',
      title: 'Linha Nova',
    },
  })
})

test('a show she has not started begins at T1E1; a finished one has no next', async () => {
  const fixture = useFixture()

  const fresh = await fixture.ok(filmPage({ id: VILA, viewer: 'vera' }))
  expect(fresh.viewer?.progress).toMatchObject({
    watched: [],
    last: null,
    next: { code: 'T1E1' },
  })

  await fixture.ok(
    markEpisodes({ person: 'vera', show: ESTACAO, upTo: 'tt9050733' }),
  )
  const done = await fixture.ok(filmPage({ id: ESTACAO, viewer: 'vera' }))
  expect(done.viewer?.progress).toMatchObject({ last: 'T2E1', next: null })
})

test('a film’s viewer has no progress', async () => {
  const fixture = useFixture()

  const page = await fixture.ok(filmPage({ id: 'tt9000101', viewer: 'vera' }))

  expect(page.viewer?.progress).toBeNull()
})

// Name page

// The name page (#474): a director's, actor's or writer's films by role,
// newest first, with the viewer's own mark on each and what she said of
// the name.

test('a director’s films, newest first, with the Catálogo’s data', async () => {
  const fixture = useFixture()

  const page = await fixture.ok(namePage({ id: 'Q9000001' }))

  expect(page).toMatchObject({ id: 'Q9000001', name: 'Helena Prado' })
  expect(page.viewer).toBeNull()
  expect(page.roles.map((r) => r.role)).toEqual(['director'])
  expect(page.roles[0]!.films.map((f) => [f.id, f.year])).toEqual([
    ['tt9000105', 2023],
    ['tt9000104', 2021],
    ['tt9003401', 2019],
    ['tt9053502', 2019],
    ['tt9000103', 2018],
    ['tt9053501', 2018],
    ['tt9000102', 2015],
    ['tt9000101', 2012],
    ['tt9000106', 2010],
  ])
  expect(page.roles[0]!.films[1]).toEqual({
    id: 'tt9000104',
    title: 'As Horas Lentas',
    originalTitle: null,
    year: 2021,
    imdbRating: 7.4,
    imdbRatingText: '7,4',
    votes: 28000,
    votesText: '28 mil',
    billing: null,
    viewer: null,
  })
})

test('an actor’s place in the top-billed credits of each film', async () => {
  const fixture = useFixture()

  const page = await fixture.ok(namePage({ id: 'Q9001902' }))

  expect(page.name).toBe('Rita Lobo')
  expect(page.roles.map((r) => r.role)).toEqual(['cast'])
  expect(page.roles[0]!.films.map((f) => [f.title, f.year, f.billing])).toEqual(
    [
      // A Série de TV she is in (#509's cast edge) is one of her titles.
      ['O Vale Calado', 2023, null],
      ['Voo Noturno', 2021, 2],
      ['Escala em Lisboa', 2020, null],
      ['Ponte Aérea', 2016, null],
    ],
  )
})

test('the viewer’s Nota and Já visto on each film', async () => {
  const fixture = useFixture()

  const page = await fixture.ok(namePage({ id: 'Q9000001', viewer: 'bruno' }))

  const marks = new Map(
    page.roles[0]!.films.map((f) => [f.id, f.viewer] as const),
  )
  expect(marks.get('tt9000101')).toEqual({ rating: 10, seen: true })
  expect(marks.get('tt9000102')).toEqual({ rating: 9, seen: true })
  expect(marks.get('tt9000105')).toEqual({ rating: null, seen: false })
  expect(page.viewer).toEqual({
    person: 'bruno',
    links: [],
    statements: [],
  })
})

test('the viewer’s elo weight on the name’s roles and her Declarado on it', async () => {
  const fixture = useFixture()
  // Helena Prado directs; the cast weight is not one of her roles here.
  await fixture.ok(
    choiceSettingsSet({
      person: 'bruno',
      settings: { links: { director: 1.5, cast: 0 } },
    }),
  )
  await fixture.ok(
    personState({
      person: 'bruno',
      text: 'adoro os filmes dela',
      target: 'Q9000001',
      reaction: 'love',
      source: 'conversa',
      date: '2026-11-02',
    }),
  )

  const page = await fixture.ok(namePage({ id: 'Q9000001', viewer: 'bruno' }))

  expect(page.viewer).toEqual({
    person: 'bruno',
    links: [{ role: 'director', factor: 1.5 }],
    statements: [
      {
        text: 'adoro os filmes dela',
        date: '2026-11-02',
        source: 'conversa',
      },
    ],
  })
})

test.each([
  ['an id out of the Catálogo', 'Q0000000'],
  ['a genre, which has no filmography', 'Q9001801'],
])('%s is unknown_target', async (_, id) => {
  const fixture = useFixture()

  const outcome = await fixture.run(namePage({ id }))

  expect(outcome).toEqual({
    exitCode: 1,
    output: {
      error: {
        code: 'unknown_target',
        message: `${id} não está no Catálogo`,
      },
    },
  })
})

// #1536: the person's photo and short summary from TMDB.
const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }

test('the photo, the birth and the pt-BR biography, found by the Wikidata id', async () => {
  const page = await useFixture().ok(namePage({ id: 'Q9000001' }), TMDB)

  expect(page.person).toEqual({
    photo: null,
    birthday: '1971-11-03',
    placeOfBirth: 'Ouro Preto, Minas Gerais, Brasil',
    biography: {
      text: 'Helena Prado é uma diretora e roteirista brasileira, conhecida pelos dramas de família filmados no interior.',
      language: 'pt',
    },
  })
  expect(page.attributions.map((a) => a.source)).toEqual(['TMDB'])
})

test('an actor by her IMDb id, with the English biography when TMDB has no pt-BR one', async () => {
  const page = await useFixture().ok(namePage({ id: 'Q9001902' }), TMDB)

  expect(page.person).toEqual({
    photo: 'https://image.tmdb.org/t/p/w185/rItAlObO77001.jpg',
    birthday: '1984-07-02',
    placeOfBirth: 'Recife, Pernambuco, Brasil',
    biography: {
      text: 'Rita Lobo is a Brazilian actress who began on the stage in Recife.',
      language: 'en',
    },
  })
})

test('no person when TMDB does not know the name, nor without its key', async () => {
  const fixture = useFixture()

  const unknown = await fixture.ok(namePage({ id: 'Q9005501' }), TMDB)
  const offline = await fixture.ok(namePage({ id: 'Q9000001' }))

  expect(unknown.person).toBeNull()
  expect(unknown.attributions).toEqual([])
  expect(offline.person).toBeNull()
})

// Content notes

// Notas de conteúdo (#638): what Does the Dog Die says of one film, theme by
// theme of `config/content_notes.toml`, by the Gatilho's vote rule. Display
// only: no Fato, no Evidence.

test('each theme comes out yes, no or unclear with its votes, in the file’s order', async () => {
  const fixture = useFixture()

  // As Horas Lentas: "a dog dies" 12 yes and 2 no, "there are jump scares"
  // 0 yes and 9 no; nothing else.
  const notes = await fixture.ok(contentNotes({ film: 'tt9000104' }), RECORDED)

  expect(notes.film).toBe('tt9000104')
  expect(notes.source).toEqual({
    name: 'Does the Dog Die',
    attribution: 'Powered by DoesTheDogDie.com',
    date: '2026-11-20',
  })
  expect(notes.line).toBeNull()
  expect(notes.warnings).toEqual([])
  expect(notes.notes[0]).toEqual({
    topic: 'a dog dies',
    label: 'um cachorro morre',
    state: 'yes',
    yes: 12,
    no: 2,
  })
  const jumpScares = notes.notes.find((n) => n.label === 'sustos')
  expect(jumpScares).toEqual({
    topic: 'there are jump scares',
    label: 'sustos',
    state: 'no',
    yes: 0,
    no: 9,
  })
  const rest = notes.notes.filter(
    (n) => n !== notes.notes[0] && n !== jumpScares,
  )
  expect(rest.length).toBeGreaterThanOrEqual(8)
  for (const note of rest)
    expect(note).toMatchObject({ state: 'unclear', yes: 0, no: 0 })
})

test('too few votes or a tie is unclear, with the votes', async () => {
  const fixture = useFixture()

  // Cidade de Vidro: 2 yes. Noite de Estreia: 3 yes and 3 no.
  const few = await fixture.ok(contentNotes({ film: 'tt9000103' }), RECORDED)
  const tie = await fixture.ok(contentNotes({ film: 'tt9000203' }), RECORDED)

  expect(few.notes[0]).toMatchObject({ state: 'unclear', yes: 2, no: 0 })
  expect(tie.notes[0]).toMatchObject({ state: 'unclear', yes: 3, no: 3 })
})

test('a film Does the Dog Die does not know is all unclear, with a line', async () => {
  const fixture = useFixture()

  const notes = await fixture.ok(contentNotes({ film: 'tt9000102' }), RECORDED)

  expect(notes.source).toBeNull()
  expect(notes.line).toBe('O Does the Dog Die não conhece este filme.')
  expect(notes.warnings).toEqual([])
  for (const note of notes.notes)
    expect(note).toMatchObject({ state: 'unclear', yes: 0, no: 0 })
})

test('without the key, no source and a warning', async () => {
  const fixture = useFixture()

  const notes = await fixture.ok(contentNotes({ film: 'tt9000104' }), OFFLINE)

  expect(notes.source).toBeNull()
  expect(notes.line).toBeNull()
  expect(notes.warnings).toEqual([
    'Does the Dog Die sem chave de API (defina FILMES_DDD_CHAVE); as notas de conteúdo ficam sem informação',
  ])
  for (const note of notes.notes) expect(note.state).toBe('unclear')
})

test('a film out of the Catálogo is unknown_target', async () => {
  const fixture = useFixture()

  const outcome = await fixture.run(
    contentNotes({ film: 'tt0000000' }),
    RECORDED,
  )

  expect(outcome).toMatchObject({
    exitCode: 1,
    output: { error: { code: 'unknown_target' } },
  })
})

// Releases

// The Lançamentos (#640): TMDB's now playing and upcoming in Brazil, from
// 30 days before `Today` (2026-11-20) to 90 days after it. The recordings
// `lancamentos-*-BR` list Pequenos Milagres (64001, tt9000601) and Deserto
// Branco (64004, tt9000701), in the Catálogo; Ventania (64002), in both
// lists and outside the Catálogo; Fora da Janela (64003), a day before the
// window; and Longe Demais (64005), after it.

describe('releases', () => {
  test('lists the window around Today by date, the Catálogo films with their tconst', async () => {
    const out = await useFixture().ok(releases({}), RECORDED)

    expect(out.warnings).toEqual([])
    expect(out.genres).toEqual([
      'Ação',
      'Drama',
      'Família',
      'Mistério',
      'Thriller',
    ])
    expect(out.outside).toBeUndefined()
    expect(out.items).toEqual([
      {
        tmdbId: 64001,
        filmId: 'tt9000601',
        title: 'Pequenos Milagres',
        date: '2026-11-12',
        kind: 'cinema',
        poster: 'https://image.tmdb.org/t/p/w185/pEqUeNoS64001.jpg',
        predicted: null,
        confidence: null,
        safe: null,
        genres: ['Drama', 'Família'],
      },
      {
        tmdbId: 64002,
        filmId: null,
        title: 'Ventania',
        date: '2026-11-19',
        kind: 'cinema',
        poster: null,
        predicted: null,
        confidence: null,
        safe: null,
        genres: ['Ação', 'Thriller'],
      },
      {
        tmdbId: 64004,
        filmId: 'tt9000701',
        title: 'Deserto Branco',
        date: '2026-12-10',
        kind: 'cinema',
        poster: 'https://image.tmdb.org/t/p/w185/dEsErTo64004.jpg',
        predicted: null,
        confidence: null,
        safe: null,
        genres: ['Drama', 'Mistério'],
      },
    ])
  })
})

describe('releases', () => {
  test('narrows the window with from and to, never past it', async () => {
    const out = await useFixture().ok(
      releases({ from: '2026-01-01', to: '2026-11-30' }),
      RECORDED,
    )

    expect(out.items.map((item) => item.tmdbId)).toEqual([64001, 64002])
  })
})

describe('releases by Nota prevista', () => {
  test("gives the viewer's Nota prevista, the Recomendação's, and sorts by it", async () => {
    const fixture = useFixture()
    const vars = { ...RECORDED, ...tasteWeights(fixture, 3, 5) }

    const out = await fixture.ok(
      releases({ viewer: 'bruno', sort: 'predicted' }),
      vars,
    )
    const recommendation = await fixture.ok(
      recommend({ attendees: ['bruno'], count: 50 }),
      vars,
    )

    const predicted = (id: string) =>
      recommendation.films.find((f) => f.id === id)?.predictedRating?.['bruno']
        ?.value
    // Pequenos Milagres is well above 5 for him, Deserto Branco below it;
    // Ventania, outside the Catálogo, has none and goes last.
    expect(out.items.map((item) => [item.tmdbId, item.predicted])).toEqual([
      [64001, predicted('tt9000601')],
      [64004, predicted('tt9000701')],
      [64002, null],
    ])
    expect(predicted('tt9000601')).toBeGreaterThan(8)
    // 3 neighbours, deviation 0,82: √((3 × 0,82² + 2²) / 4) / √3 = 0,708
    // of standard error (#1702), and his Calibração misses him by 1,47
    // (#1723): √(0,708² + 1,47²) = 1,632 of error, erf(1 / (1,632 × √2))
    // = 0,46 of confidence and 8,84 − 1,63 = 7,21 of safe score.
    expect(out.items[0]).toMatchObject({ confidence: 0.46, safe: 7.21 })
  })

  test('without the TMDB key, a warning and an empty list', async () => {
    const out = await useFixture().ok(releases({ viewer: 'bruno' }), {
      ...RECORDED,
      FILMES_TMDB_CHAVE: undefined,
    })

    expect(out.items).toEqual([])
    expect(out.warnings).toEqual([
      'TMDB sem chave de API (defina FILMES_TMDB_CHAVE); a lista de Lançamentos sai vazia',
    ])
  })

  test('an unknown viewer is the engine refusal', async () => {
    const outcome = await useFixture().run(
      releases({ viewer: 'ninguem' }),
      RECORDED,
    )

    expect(outcome.exitCode).toBe(1)
  })
})

// The filters of #1543. Today is 2026-11-20: Pequenos Milagres (Drama,
// Família) and Ventania (Ação, Thriller) are in cinemas, Deserto Branco
// (Drama, Mistério) is coming; Pequenos Milagres is on Netflix (8) by
// subscription, Deserto Branco only for rent on Apple TV (2).
describe('releases filters', () => {
  const ids = (out: { items: ReadonlyArray<{ tmdbId: number }> }) =>
    out.items.map((item) => item.tmdbId)

  test("Gênero keeps a release of any of TMDB's genres asked", async () => {
    const fixture = useFixture()

    expect(
      ids(
        await fixture.ok(releases({ genres: ['Mistério', 'Ação'] }), RECORDED),
      ),
    ).toEqual([64002, 64004])
  })

  test('Onde assistir: cinema is what is out by Today, a service is its subscription or free offer', async () => {
    const fixture = useFixture()
    const where = (w: ReadonlyArray<'cinema' | number>) =>
      fixture.ok(releases({ where: w }), RECORDED).then(ids)

    expect(await where(['cinema'])).toEqual([64001, 64002])
    expect(await where([8])).toEqual([64001])
    expect(await where([2])).toEqual([])
    expect(await where([2, 8])).toEqual([64001])
  })

  test('Já vi, Na minha lista and Nota prevista mínima drop the films outside the Catálogo and count them', async () => {
    const fixture = useFixture()
    const vars = { ...RECORDED, ...tasteWeights(fixture, 3, 5) }
    await fixture.ok(
      recordSeenBatch({ person: 'bruno', films: [{ film: 'tt9000701' }] }),
    )
    await fixture.ok(
      watchlistAdd({ person: 'bruno', film: 'tt9000601', addedBy: 'bruno' }),
    )
    const asked = (request: Parameters<typeof releases>[0]) =>
      fixture.ok(releases({ viewer: 'bruno', ...request }), vars)

    const seen = await asked({ seen: 'seen' })
    expect([ids(seen), seen.outside]).toEqual([[64004], 1])
    expect(ids(await asked({ seen: 'unseen' }))).toEqual([64001])
    expect(ids(await asked({ onWatchlist: true }))).toEqual([64001])
    const high = await asked({ minPredicted: 8 })
    expect([ids(high), high.outside]).toEqual([[64001], 1])
  })

  test('a genre, a place or a minimum outside the lists fails', async () => {
    const fixture = useFixture()

    for (const request of [
      { genres: ['Novela'] },
      { where: ['streaming' as 'cinema'] },
      { minPredicted: 9 as 8 },
    ])
      expect((await fixture.run(releases(request), RECORDED)).exitCode).toBe(2)
  })
})

// Viewings

// Assistidas and Reprises (ticket #609, map #586): the Já vistos with a
// real watch date, one per Pessoa, film and day, read through `consult`
// from the `assistidas` view.

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }
const TMDB_ON: Vars = {
  FILMES_TMDB_CHAVE: 'chave-de-teste',
  FILMES_GRAVACOES: RECORDINGS,
}

const viewings = async (fixture: Fixture, person: string) =>
  (
    await fixture.ok(
      consult(
        `SELECT coalesce(f.titulo, a.filme_id), a.data, a.reprise
         FROM assistidas a LEFT JOIN filmes f ON f.id = a.filme_id
         WHERE a.pessoa = '${person}' ORDER BY a.data, a.filme_id`,
      ),
    )
  ).rows

const DIARY_HEADER =
  'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n'

/** Olga's export: a diary with Watched Dates, a Rewatch=Yes line, the same
 * film twice on a day, and films only in watched.csv. */
const olgaExport = () =>
  zipOf([
    [
      'watched.csv',
      'Date,Name,Year,Letterboxd URI\n' +
        '2024-01-10,O Farol de Areia,2012,https://boxd.it/w1\n' +
        '2024-03-12,Cidade de Vidro,2019,https://boxd.it/w2\n',
    ],
    [
      'diary.csv',
      DIARY_HEADER +
        '2024-01-11,O Farol de Areia,2012,https://boxd.it/d1,4.5,,,2024-01-10\n' +
        '2024-03-06,O Farol de Areia,2012,https://boxd.it/d2,,,,2024-03-05\n' +
        '2024-02-12,Maré Baixa,2015,https://boxd.it/d3,2,Yes,,2024-02-11\n' +
        '2024-04-13,Rio Abaixo,2014,https://boxd.it/d4,,,,2024-04-13\n' +
        '2024-04-14,Rio Abaixo,2014,https://boxd.it/d5,4,,,2024-04-13\n',
    ],
  ])

describe('assistidas', () => {
  test('the Letterboxd diary gives one Assistida per film and day; watched.csv gives none', async () => {
    const fixture = useFixture()
    await fixture.ok(personCreate({ name: 'Olga' }))
    await fixture.ok(
      importLetterboxd({
        person: 'olga',
        original: 'letterboxd-olga.zip',
        content: olgaExport(),
        author: AUTHOR,
      }),
      TMDB_ON,
    )

    expect(await viewings(fixture, 'olga')).toEqual([
      ['O Farol de Areia', '2024-01-10', 0],
      // Rewatch=Yes, the first viewing she logged of it.
      ['Maré Baixa', '2024-02-11', 1],
      // An earlier Assistida of the same film.
      ['O Farol de Areia', '2024-03-05', 1],
      // Two diary lines on the same day.
      ['Rio Abaixo', '2024-04-13', 0],
    ])
  })

  test("a Session's Filme escolhido is an Assistida on the Session's date", async () => {
    const fixture = useFixture()
    const { session } = await fixture.ok(
      recommendSession({ attendees: ['dono', 'teo'] }),
      { FILMES_HOJE: '2026-11-20' },
    )
    await fixture.ok(
      recordFeedback({ session: session.id, film: 'tt9000302' }),
      { FILMES_HOJE: '2026-11-21' },
    )

    for (const person of ['bruno', 'teo'])
      expect(await viewings(fixture, person)).toContainEqual([
        'Vento Norte',
        '2026-11-20',
        0,
      ])
  })
  test('Trakt history is an Assistida on watched_at; a Trakt rating is not', async () => {
    const fixture = useFixture()
    const file = (name: string) =>
      readFileSync(join(ROOT, 'tests/fixture/trakt', name))
    await fixture.ok(
      importTrakt({
        person: 'teo',
        original: 'trakt.zip',
        content: zipOf([
          ['ratings-movies.json', file('ratings-movies.json')],
          ['watched-history-1.json', file('watched-history-1.json')],
        ]),
        author: AUTHOR,
      }),
    )

    const rows = await viewings(fixture, 'teo')
    expect(rows).toContainEqual(['O Farol de Areia', '2025-02-03', 0])
    expect(rows.filter(([, day]) => day === '2025-02-05')).toEqual([])
  })

  test('Simkl gives an Assistida only for a film with last_watched_at', async () => {
    const fixture = useFixture()
    const movies = [
      {
        status: 'completed',
        last_watched_at: '2025-03-08T20:00:00Z',
        movie: { title: 'Vento Norte', ids: { imdb: 'tt9000302' } },
      },
      {
        status: 'completed',
        user_rating: 8,
        last_watched_at: '2025-03-09T20:00:00Z',
        user_rated_at: '2025-03-10T20:00:00Z',
        movie: { title: 'O Farol de Areia', ids: { imdb: 'tt9000101' } },
      },
      {
        status: 'completed',
        user_rating: 6,
        user_rated_at: '2025-03-11T20:00:00Z',
        movie: { title: 'x', ids: { imdb: 'tt9000303' } },
      },
    ]
    await fixture.ok(
      importSimkl({
        person: 'vera',
        original: 'SimklBackup.json',
        content: new TextEncoder().encode(
          JSON.stringify({ movies, shows: [], anime: [] }),
        ),
        author: AUTHOR,
      }),
      { FILMES_TMDB_CHAVE: undefined },
    )

    expect(await viewings(fixture, 'vera')).toEqual([
      ['Vento Norte', '2025-03-08', 0],
      ['O Farol de Areia', '2025-03-09', 0],
    ])
  })
  test('TV Time gives an Assistida only for a watch with its watch date', async () => {
    const fixture = useFixture()
    const folder = join(ROOT, 'tests/fixture/tvtime/liberator')
    await fixture.ok(
      importTvTime({
        person: 'vera',
        original: 'tv-time-export.zip',
        content: zipOf(
          readdirSync(folder)
            .sort()
            .map((name) => [name, readFileSync(join(folder, name))] as const),
        ),
        author: AUTHOR,
      }),
      TMDB_ON,
    )

    // Pequenos Milagres is watched without watched_at: its day is created_at.
    expect(await viewings(fixture, 'vera')).toEqual([
      ['Rio Abaixo', '2023-06-19', 0],
      ['O Último Bonde', '2025-03-08', 0],
    ])
  })
})
