// The TMDB extras of the Candidatos (#568): `update` prefetches them from
// the `extras-<id>` lookup (the recordings here) into a pinned dump, and the
// rebuild puts the BR certification in the child Restrição's chain, the BR
// alternative titles in `titulos` and the cast and backdrop where the Ficha
// técnica reads them. The same call brings the similarity data of #1403:
// TMDB's keywords, its recommendations (as tconsts) and the collection,
// each in a table of its own. The recordings go in a copy, so the shared
// ones stay as they were.
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { expect, test } from 'vite-plus/test'
import {
  consult,
  filmDetails,
  filmPage,
  rebuild,
  recommend,
  update,
} from '../src/index.ts'
import { ROOT, useFixture } from './fixture.ts'

const RECORDED = join(ROOT, 'tests/fixture/gravacoes')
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
  await run.fixture.ok(update(), { ...run.vars, FILMES_TMDB_CHAVE: undefined })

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
