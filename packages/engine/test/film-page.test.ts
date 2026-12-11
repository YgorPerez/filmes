// The film page (#472): everything the Catálogo knows of one film, and,
// for whoever looks, her own Fatos on it and why she would like it.
import {
  appendFileSync,
  cpSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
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
} from '../src/index.ts'
import { ROOT, useFixture, type Fixture } from './fixture.ts'
import { RECORDED } from './sources/support.ts'
import { titledCatalog } from './titled-catalog.ts'
import { zipOf } from './imports/zip.ts'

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
        { id: 'tt9016504', title: 'Cais: Origens', year: 2016, current: false },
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

  expect(page.viewer?.rating).toMatchObject({ id: seen.seen.factId, value: 6 })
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
