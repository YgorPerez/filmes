import { readFileSync, cpSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, describe } from 'vite-plus/test'
import {
  choiceSettingsSet,
  filmPage,
  filmReason,
  personSeen,
  recommend,
  TMDB_ATTRIBUTION,
  type Vars,
  consult,
  filmDetails,
  rebuild,
  update,
  tagLabels,
} from '../src/index.ts'
import { ROOT, useFixture, type Fixture } from './fixture.ts'
import { titledCatalog } from './titled-catalog.ts'
import { gunzipSync } from 'node:zlib'

const RECORDED = join(ROOT, 'tests/fixture/gravacoes')

// Tmdb collection

const FIRST = 'tt9055801'
const SECOND = 'tt9055802'
const NAME = 'Fichas - Coleção'
const COLLECTION =
  'filme_id,colecao_id,nome,fonte,data\n' +
  `${SECOND},9055700,${NAME},TMDB,2026-11-20\n` +
  `${FIRST},9055700,${NAME},TMDB,2026-11-20\n`
const CATALOG = join(ROOT, 'tests/fixture/catalogo')
const catalogFile = (file: string) => readFileSync(join(CATALOG, file), 'utf8')

test('the TMDB collection lists the other films in release order', async () => {
  const fixture = useFixture()
  const vars = await titledCatalog(fixture, {
    files: {
      'filmes.csv':
        catalogFile('filmes.csv') + 'tt9055803,Ficha Nova,2020,90,500,,film,\n',
      'estreias.csv':
        catalogFile('estreias.csv') +
        'tt9055801,2020-12-01\ntt9055803,2020-05-01\n',
      'colecoes_tmdb.csv':
        COLLECTION + 'tt9055803,9055700,Fichas - Coleção,TMDB,2026-11-20\n',
    },
  })

  const page = await fixture.ok(filmPage({ id: 'tt9055802' }), vars)

  expect(page).toMatchObject({
    series: [],
    tmdbCollection: {
      name: 'Fichas - Coleção',
      films: [
        { id: 'tt9055803', title: 'Ficha Nova', year: 2020 },
        { id: 'tt9055801', title: 'Ficha Completa', year: 2019 },
      ],
    },
    attributions: [TMDB_ATTRIBUTION],
  })
})

const recommendSecond = async (
  fixture: Fixture,
  vars: Vars,
  seriesOrder?: 'off',
) => {
  const out = await fixture.ok(
    recommend({ attendees: ['bruno'], since: 2020, count: 100, seriesOrder }),
    vars,
  )
  return out.films.find((film) => film.id === SECOND)
}

const setChoices = (fixture: Fixture, vars: Vars, series?: number) =>
  fixture.ok(
    choiceSettingsSet({
      person: 'bruno',
      settings: {
        film: { min_votes: 500 },
        ...(series === undefined ? {} : { links: { series } }),
      },
    }),
    vars,
  )

test('a Nota lends strong Evidence to another film of the TMDB collection', async () => {
  const fixture = useFixture()
  const vars = await titledCatalog(fixture, {
    files: { 'colecoes_tmdb.csv': COLLECTION },
  })
  await setChoices(fixture, vars)
  await fixture.ok(
    personSeen({ person: 'bruno', film: FIRST, rating: '9/10' }),
    vars,
  )

  const sequel = await recommendSecond(fixture, vars)

  expect(sequel?.evidence.bruno ?? []).toContainEqual(
    expect.objectContaining({
      text: `deu 9 de 10 a Ficha Completa (2019), da mesma coleção ${NAME}`,
      strength: 'strong',
      kind: 'rating',
    }),
  )
  expect(sequel?.evidence.bruno ?? []).toContainEqual(
    expect.objectContaining({
      text: `da coleção ${NAME}, como 1 filme a que deu nota alta: Ficha Completa (2019)`,
      source: 'TMDB',
      kind: 'metadata',
    }),
  )
  expect(filmReason(sequel?.evidence ?? {})).toEqual({
    kind: 'entity',
    name: NAME,
    people: ['bruno'],
  })

  await setChoices(fixture, vars, 0)
  const after = await recommendSecond(fixture, vars)
  expect(after).toMatchObject({ id: SECOND })
  expect(
    after?.evidence.bruno?.filter((line) => line.text.includes('coleção')) ??
      [],
  ).toEqual([])
})

test('a shared Wikidata series takes precedence over a TMDB collection', async () => {
  const fixture = useFixture()
  const vars = await titledCatalog(fixture, {
    files: {
      'colecoes_tmdb.csv': COLLECTION,
      'arestas.csv':
        catalogFile('arestas.csv') +
        `${FIRST},serie,Q9016501,Wikidata,2026-11-20\n` +
        `${SECOND},serie,Q9016501,Wikidata,2026-11-20\n`,
    },
  })
  await setChoices(fixture, vars)
  await fixture.ok(
    personSeen({ person: 'bruno', film: FIRST, rating: '9/10' }),
    vars,
  )

  const sequel = await recommendSecond(fixture, vars, 'off')

  expect(sequel?.evidence.bruno?.map((line) => line.text)).toEqual(
    expect.arrayContaining([
      'deu 9 de 10 a Ficha Completa (2019), também da série Trilogia do Cais',
    ]),
  )
  expect(
    sequel?.evidence.bruno?.filter((line) => line.source === 'TMDB'),
  ).toEqual([])
})

test('the default Série na ordem admits a collection film when the preceding one is unseen', async () => {
  const fixture = useFixture()
  const vars = await titledCatalog(fixture, {
    files: {
      'colecoes_tmdb.csv': COLLECTION,
      'estreias.csv':
        catalogFile('estreias.csv') +
        `${FIRST},2019-12-01\n${SECOND},2020-07-01\n`,
    },
  })
  await setChoices(fixture, vars)

  expect(await recommendSecond(fixture, vars)).toMatchObject({ id: SECOND })
})

// Tmdb extras

// The TMDB extras of the Candidatos (#568): `update` prefetches them from
// the `extras-<id>` lookup (the recordings here) into a pinned dump, and the
// rebuild puts the BR certification in the child Restrição's chain, the BR
// alternative titles in `titulos` and the cast and backdrop where the Ficha
// técnica reads them. The same call brings the similarity data of #1403:
// TMDB's keywords, its recommendations (as tconsts) and the collection,
// each in a table of its own. The recordings go in a copy, so the shared
// ones stay as they were.

const DUMP = 'tmdb-extras.jsonl.gz'
const SCHINDLER = 'tt0108052'
const MATRIX = 'tt0133093'
const MISS_JERRY = 'tt0000009'

/** What #1403 adds to an `extras-<id>` answer. */
interface Similarity {
  readonly keywords: ReadonlyArray<{ id: number; name: string }>
  /** TMDB ids. */
  readonly recommendations: ReadonlyArray<number>
  readonly collection: { id: number; name: string } | null
}

const NO_SIMILARITY: Similarity = {
  keywords: [],
  recommendations: [],
  collection: null,
}

/** Matrix's: the keywords, Schindler's List (424, which a Candidato's
 * /find names), a film with an IMDb id (64001), one without (64002), one
 * TMDB does not know (64999), and the trilogy's collection. */
const MATRIX_SIMILARITY: Similarity = {
  keywords: [
    { id: 4565, name: 'dystopia' },
    { id: 310, name: 'artificial intelligence' },
  ],
  recommendations: [424, 64001, 64002, 64999],
  collection: { id: 2344, name: 'Matrix - Coleção' },
}

/** An `extras-<id>` answer with one actor, the BR certification `rating`
 * (none when empty), one backdrop and one BR alternative title; with
 * `similarity` null, the shape cached before #1403 (no keywords nor
 * recommendations asked). */
const extras = (
  rating: string,
  title: string,
  similarity: Similarity | null = NO_SIMILARITY,
) =>
  JSON.stringify({
    ...(similarity === null
      ? {}
      : {
          belongs_to_collection: similarity.collection && {
            ...similarity.collection,
            poster_path: null,
            backdrop_path: null,
          },
          keywords: { keywords: similarity.keywords },
          recommendations: {
            page: 1,
            results: similarity.recommendations.map((id) => ({
              id,
              media_type: 'movie',
            })),
          },
        }),
    credits: {
      cast: [
        {
          id: 6384,
          name: 'Keanu Reeves',
          character: 'Neo',
          profile_path: '/keanu.jpg',
          order: 0,
        },
      ],
    },
    release_dates: {
      results: [
        {
          iso_3166_1: 'BR',
          release_dates: [{ type: 3, certification: rating }],
        },
      ],
    },
    images: {
      backdrops: [
        { iso_639_1: null, file_path: '/fundo.jpg', vote_average: 5 },
      ],
    },
    alternative_titles: {
      titles: [{ iso_3166_1: 'BR', title }],
    },
  })

/** The recordings copied, with Schindler's List's TMDB 18 and the Matrix
 * trilogy's collection (#1408); the folder of the TMDB answers. */
const writeRecordings = (root: string) => {
  const recordings = join(root, 'recordings')
  for (const folder of ['catalogo', 'tmdb'])
    cpSync(join(RECORDED, folder), join(recordings, folder), {
      recursive: true,
    })
  const tmdb = join(recordings, 'tmdb')
  writeFileSync(
    join(tmdb, `find-${SCHINDLER}-pt-BR.json`),
    JSON.stringify({
      movie_results: [
        { id: 424, title: 'A Lista', original_title: "Schindler's List" },
      ],
    }),
  )
  writeFileSync(join(tmdb, 'extras-424.json'), extras('18', 'Lista'))
  // The trilogy's films (#1408): Matrix, Miss Jerry (64003, in the Catálogo
  // but below the Candidato floor) and one TMDB has no IMDb id for (64002).
  writeFileSync(
    join(tmdb, 'colecao-2344.json'),
    JSON.stringify({
      id: 2344,
      name: 'Matrix - Coleção',
      parts: [{ id: 603 }, { id: 64003 }, { id: 64002 }],
    }),
  )
  writeFileSync(
    join(tmdb, 'externos-64003.json'),
    JSON.stringify({ id: 64003, imdb_id: MISS_JERRY }),
  )
  return tmdb
}

/** An empty catalog, the recordings copied, Matrix with the TMDB BR
 * certification `matrix` and Schindler's List (which has Wikidata's
 * ClassInd) with a TMDB 18. */
function useExtras(
  matrix: string,
  similarity: Similarity | null = MATRIX_SIMILARITY,
) {
  const fixture = useFixture()
  const tmdb = writeRecordings(fixture.root)
  const recordings = join(fixture.root, 'recordings')
  const writeMatrix = (with_: Similarity | null) =>
    writeFileSync(
      join(tmdb, 'extras-603.json'),
      extras(matrix, 'Matrix: o filme', with_),
    )
  writeMatrix(similarity)
  const catalog = join(fixture.root, 'dumps')
  const manifest = join(fixture.root, 'versions.json')
  const vars = {
    FILMES_CATALOGO: catalog,
    FILMES_VERSOES: manifest,
    FILMES_GRAVACOES: recordings,
    FILMES_TMDB_CHAVE: 'x',
  }
  const built = async () => {
    await fixture.ok(update(), vars)
    await fixture.ok(rebuild, vars)
  }
  const query = async (sql: string) =>
    (await fixture.ok(consult(sql), vars)).rows
  const pinned = async () => {
    const { dumps } = JSON.parse(readFileSync(manifest, 'utf8')) as {
      dumps: Record<string, { sha256: string; source: string }>
    }
    const dump = dumps[DUMP]!
    return {
      source: dump.source,
      lines: gunzipSync(readFileSync(join(catalog, dump.sha256, DUMP)))
        .toString('utf8')
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => JSON.parse(line) as Record<string, unknown>),
    }
  }
  return {
    fixture,
    catalog,
    manifest,
    vars,
    built,
    query,
    pinned,
    writeMatrix,
  }
}

test('update pins the TMDB extras of each Candidato TMDB knows', async () => {
  const run = useExtras('16')

  await run.fixture.ok(update(), run.vars)

  const { source, lines } = await run.pinned()
  expect(source).toBe('TMDB')
  expect(lines).toEqual([
    expect.objectContaining({ tconst: SCHINDLER, certification_br: '18' }),
    {
      tconst: MATRIX,
      certification_br: '16',
      cast: [
        {
          tmdb_id: 6384,
          name: 'Keanu Reeves',
          character: 'Neo',
          photo: 'https://image.tmdb.org/t/p/w185/keanu.jpg',
        },
      ],
      backdrop: 'https://image.tmdb.org/t/p/w1280/fundo.jpg',
      alternative_titles_br: ['Matrix: o filme'],
      keywords: [
        { id: 4565, name: 'dystopia' },
        { id: 310, name: 'artificial intelligence' },
      ],
      // In TMDB's order, by IMDb id; the film with none, and the one TMDB
      // does not know, are left out.
      recommendations: [SCHINDLER, 'tt9000601'],
      // The collection's films by IMDb id, asked once (#1408).
      collection: {
        id: 2344,
        name: 'Matrix - Coleção',
        films: [MATRIX, MISS_JERRY],
      },
      fetched_on: '2026-11-20',
    },
  ])
})

test('an extras entry cached before the keywords is asked again, and update says how many', async () => {
  const run = useExtras('16', null)
  const first = await run.fixture.ok(update(), run.vars)
  expect(first.tmdbExtrasRefreshed).toBe(0)
  run.writeMatrix(MATRIX_SIMILARITY)

  const second = await run.fixture.ok(update(), run.vars)

  expect(second.tmdbExtrasRefreshed).toBe(1)
  const matrix = (await run.pinned()).lines.find(
    (line) => line['tconst'] === MATRIX,
  )
  expect(matrix).toMatchObject({
    keywords: MATRIX_SIMILARITY.keywords,
    collection: MATRIX_SIMILARITY.collection,
  })
})

test("the TMDB certification enters the age ratings only where Wikidata's ClassInd is missing", async () => {
  const run = useExtras('16')

  await run.built()

  expect(
    await run.query(
      "SELECT filme_id, propriedade, rotulo, fonte FROM classificacoes WHERE propriedade IN ('P3216', 'TMDB-BR') ORDER BY filme_id",
    ),
  ).toEqual([
    [SCHINDLER, 'P3216', expect.any(String), 'Wikidata'],
    [MATRIX, 'TMDB-BR', '16', 'TMDB'],
  ])
})

test('a film rated 16 only by TMDB is out for a child of 10', async () => {
  const run = useExtras('16')
  await run.built()

  const output = await run.fixture.ok(
    recommend({ attendees: ['dono'], child: 10 }),
    run.vars,
  )

  expect(output.films.map((film) => film.id)).not.toContain(MATRIX)
})

test('a film rated 10 only by TMDB stays for a child of 10, citing TMDB', async () => {
  const run = useExtras('10')
  await run.built()

  const output = await run.fixture.ok(
    recommend({ attendees: ['dono'], child: 10 }),
    run.vars,
  )

  const matrix = output.films.find((film) => film.id === MATRIX)
  expect(JSON.stringify(matrix)).toContain('classificação 10 (ClassInd)')
  expect(JSON.stringify(matrix)).toContain('TMDB')
})

test('a TMDB "livre" alone does not let a film in', async () => {
  const run = useExtras('L')
  await run.built()

  expect(
    await run.query(
      `SELECT count(*) FROM faixas_etarias WHERE filme_id = '${MATRIX}'`,
    ),
  ).toEqual([[0]])
})

test('the BR alternative titles are searchable, last for the Brazilian title', async () => {
  const run = useExtras('16')
  await run.built()

  expect(
    await run.query(
      `SELECT titulo, fonte FROM titulos WHERE filme_id = '${MATRIX}' AND fonte = 'TMDB BR alternativo'`,
    ),
  ).toEqual([['Matrix: o filme', 'TMDB BR alternativo']])
  expect(
    await run.query(`SELECT titulo_br FROM filmes WHERE id = '${MATRIX}'`),
  ).toEqual([['Matrix']])
})

test('the Ficha técnica reads the prefetched extras without asking TMDB', async () => {
  const run = useExtras('16')
  await run.built()

  const [details] = await run.fixture.ok(filmDetails({ films: [MATRIX] }), {
    ...run.vars,
    FILMES_TMDB_CHAVE: undefined,
  })

  expect(details!.cast[0]).toMatchObject({
    name: 'Keanu Reeves',
    character: 'Neo',
    photo: 'https://image.tmdb.org/t/p/w185/keanu.jpg',
  })
  expect(details!.backdrop).toBe('https://image.tmdb.org/t/p/w1280/fundo.jpg')
  expect(details!.ageRating).toBe('16')
  expect(details!.ageRatingSource).toBe('TMDB')
})

test("the rebuild loads each film's TMDB keywords, recommendations and collection", async () => {
  const run = useExtras('16')
  await run.built()

  expect(
    await run.query(
      'SELECT filme_id, palavra_id, palavra, fonte, data FROM palavras_chave_tmdb ORDER BY filme_id, palavra_id',
    ),
  ).toEqual([
    [MATRIX, 310, 'artificial intelligence', 'TMDB', '2026-11-20'],
    [MATRIX, 4565, 'dystopia', 'TMDB', '2026-11-20'],
  ])
  // Only recommendations in the Catálogo, at their place in TMDB's list.
  expect(
    await run.query(
      'SELECT filme_id, recomendado_id, posicao, fonte FROM recomendacoes_tmdb',
    ),
  ).toEqual([[MATRIX, SCHINDLER, 1, 'TMDB']])
  expect(
    await run.query(
      `SELECT filme_id, colecao_id, nome, fonte FROM colecoes_tmdb WHERE filme_id = '${MATRIX}'`,
    ),
  ).toEqual([[MATRIX, 2344, 'Matrix - Coleção', 'TMDB']])
})

test("the collection holds every film of the Catálogo TMDB puts in it, a Candidato's or not (#1408)", async () => {
  const run = useExtras('16')
  await run.built()

  expect(
    await run.query(
      'SELECT filme_id, colecao_id, nome FROM colecoes_tmdb ORDER BY filme_id',
    ),
  ).toEqual([
    [MISS_JERRY, 2344, 'Matrix - Coleção'],
    [MATRIX, 2344, 'Matrix - Coleção'],
  ])
  const page = await run.fixture.ok(filmPage({ id: MATRIX }), run.vars)
  expect(page.tmdbCollection?.films.map((film) => film.id)).toEqual([
    MISS_JERRY,
  ])
})

test('without the dump, the rebuild goes on', async () => {
  const run = useExtras('16')
  await run.fixture.ok(update(), {
    ...run.vars,
    FILMES_TMDB_CHAVE: undefined,
  })

  await run.fixture.ok(rebuild, run.vars)

  expect(
    await run.query(
      "SELECT count(*) FROM classificacoes WHERE propriedade = 'TMDB-BR'",
    ),
  ).toEqual([[0]])
  expect(
    await run.query(
      'SELECT (SELECT count(*) FROM palavras_chave_tmdb) + (SELECT count(*) FROM recomendacoes_tmdb) + (SELECT count(*) FROM colecoes_tmdb)',
    ),
  ).toEqual([[0]])
})

// Tmdb titles

// The TMDB pt-BR titles of the Candidatos (#468): `update` prefetches them
// from TMDB's /find (the recordings here) into a pinned dump, and the
// rebuild makes them the Brazilian title, ahead of the Wikidata label. The
// recordings go in a copy, so the shared ones stay as they were.

const TMDB_TITLES_DUMP = 'tmdb-titulos-pt-br.jsonl.gz'

/** A /find answer with one film. */
const found = (title: string, original: string) =>
  JSON.stringify({
    movie_results: [{ id: 424, title, original_title: original }],
  })

/** An empty catalog, the recordings copied (Schindler's List with the
 * pt-BR title `schindler` gives), and the TMDB key unless `key` is
 * false. */
function useUpdate(schindler: string, key = true) {
  const fixture = useFixture()
  const recordings = join(fixture.root, 'recordings')
  for (const folder of ['catalogo', 'tmdb'])
    cpSync(join(RECORDED, folder), join(recordings, folder), {
      recursive: true,
    })
  writeFileSync(
    join(recordings, 'tmdb', 'find-tt0108052-pt-BR.json'),
    found(schindler, "Schindler's List"),
  )
  const catalog = join(fixture.root, 'dumps')
  const manifest = join(fixture.root, 'versions.json')
  const vars = {
    FILMES_CATALOGO: catalog,
    FILMES_VERSOES: manifest,
    FILMES_GRAVACOES: recordings,
    FILMES_TMDB_CHAVE: key ? 'x' : undefined,
  }
  const brTitles = async () => {
    await fixture.ok(rebuild, vars)
    const { rows } = await fixture.ok(
      consult('SELECT id, titulo_br FROM filmes ORDER BY id'),
      vars,
    )
    return Object.fromEntries(rows)
  }
  return { fixture, catalog, manifest, vars, brTitles }
}

const pinnedDump = (catalog: string, manifest: string) => {
  const { dumps } = JSON.parse(readFileSync(manifest, 'utf8')) as {
    dumps: Record<string, { sha256: string; source: string }>
  }
  const dump = dumps[TMDB_TITLES_DUMP]!
  const lines = gunzipSync(
    readFileSync(join(catalog, dump.sha256, TMDB_TITLES_DUMP)),
  )
    .toString('utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as unknown)
  return { source: dump.source, lines }
}

test('update pins the pt-BR title of each Candidato TMDB knows', async () => {
  const run = useUpdate('A Lista de Schindler (TMDB)')

  const updated = await run.fixture.ok(update(), run.vars)

  expect(updated.warnings).toEqual([])
  // The Candidatos are the films with 1,000 votes and a 7: Game of Thrones
  // is a series, the rest have fewer votes or a lower rating.
  expect(pinnedDump(run.catalog, run.manifest)).toEqual({
    source: 'TMDB',
    lines: [
      {
        tconst: 'tt0108052',
        title: 'A Lista de Schindler (TMDB)',
        original_title: "Schindler's List",
        fetched_on: '2026-11-20',
      },
      {
        tconst: 'tt0133093',
        title: 'Matrix',
        original_title: 'The Matrix',
        fetched_on: '2026-11-20',
      },
    ],
  })
})

test('the TMDB title comes before the Wikidata label', async () => {
  const run = useUpdate('A Lista de Schindler (TMDB)')
  await run.fixture.ok(update(), run.vars)

  const titles = await run.brTitles()

  expect(titles['tt0108052']).toBe('A Lista de Schindler (TMDB)')
  expect(titles['tt0133093']).toBe('Matrix')
})

test('a TMDB title that is only the original one leaves the place to the next source', async () => {
  const run = useUpdate("Schindler's List")
  await run.fixture.ok(update(), run.vars)

  const titles = await run.brTitles()

  expect(titles['tt0108052']).toBe('A Lista de Schindler')
})

test('without the TMDB key, update warns and the rebuild goes on without the dump', async () => {
  const run = useUpdate('A Lista de Schindler (TMDB)', false)

  const updated = await run.fixture.ok(update(), run.vars)

  expect(Object.keys(updated.dumps)).not.toContain(TMDB_TITLES_DUMP)
  expect(updated.warnings).toEqual([
    'TMDB sem chave de API (defina FILMES_TMDB_CHAVE); os títulos em português do TMDB não foram baixados',
  ])
  const titles = await run.brTitles()
  expect(titles['tt0108052']).toBe('A Lista de Schindler')
  // Matrix has no TMDB title here, so the next source (IMDb BR, #467) gives it.
  expect(titles['tt0133093']).toBe('Matrix')
})

// Tag labels

// `config/tag_labels.toml` (#560): the pt-BR label of each Tag Genome tag a
// screen may show, or `hidden` for a tag that says nothing about the film.

const errorOf = async (fixture: Fixture) => {
  const outcome = await fixture.run(tagLabels)
  if (outcome.exitCode === 0) throw new Error('expected an error')
  return outcome.output.error
}

describe('tag labels', () => {
  test('the committed file gives labels and hides tags', async () => {
    const { labels, hidden } = await useFixture().ok(tagLabels)

    expect(labels.get('dark comedy')).toBe('humor negro')
    expect(hidden.has('good')).toBe(true)
    expect(labels.has('good')).toBe(false)
    expect(labels.size).toBeGreaterThan(100)
  })

  test('the committed file has lower-case keys and one of label or hidden', async () => {
    const { labels, hidden } = await useFixture().ok(tagLabels)

    for (const tag of [...labels.keys(), ...hidden])
      expect(tag).toBe(tag.toLowerCase())
    for (const tag of hidden) expect(labels.has(tag)).toBe(false)
  })

  test('a key with an upper-case letter is invalid_config', async () => {
    const fixture = useFixture()
    writeFileSync(
      join(fixture.config, 'tag_labels.toml'),
      '["Dark comedy"]\nlabel = "comédia de humor negro"\n',
    )

    expect(await errorOf(fixture)).toEqual({
      code: 'invalid_config',
      message: expect.stringContaining('"Dark comedy"'),
    })
  })

  test.each([
    ['both', 'label = "bom"\nhidden = true'],
    ['neither', ''],
    ['hidden = false', 'hidden = false'],
  ])('an entry with %s is invalid_config', async (_, body) => {
    const fixture = useFixture()
    writeFileSync(join(fixture.config, 'tag_labels.toml'), `[good]\n${body}\n`)

    expect(await errorOf(fixture)).toEqual({
      code: 'invalid_config',
      message: expect.stringContaining('"good"'),
    })
  })

  test('no file gives no labels', async () => {
    const fixture = useFixture()
    rmSync(join(fixture.config, 'tag_labels.toml'))

    const { labels, hidden } = await fixture.ok(tagLabels)

    expect(labels.size + hidden.size).toBe(0)
  })
})
