// The TMDB extras of the Candidatos (#568): `update` prefetches them from
// the `extras-<id>` lookup (the recordings here) into a pinned dump, and the
// rebuild puts the BR certification in the child Restrição's chain, the BR
// alternative titles in `titulos` and the cast and backdrop where the Ficha
// técnica reads them. The recordings go in a copy, so the shared ones stay
// as they were.
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { expect, test } from 'vite-plus/test'
import {
  consult,
  filmDetails,
  rebuild,
  recommend,
  update,
} from '../src/index.ts'
import { ROOT, useFixture } from './fixture.ts'

const RECORDED = join(ROOT, 'tests/fixture/gravacoes')
const DUMP = 'tmdb-extras.jsonl.gz'
const SCHINDLER = 'tt0108052'
const MATRIX = 'tt0133093'

/** An `extras-<id>` answer with one actor, the BR certification `rating`
 * (none when empty), one backdrop and one BR alternative title. */
const extras = (rating: string, title: string) =>
  JSON.stringify({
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

/** An empty catalog, the recordings copied, Matrix with the TMDB BR
 * certification `matrix` and Schindler's List (which has Wikidata's
 * ClassInd) with a TMDB 18. */
function useExtras(matrix: string) {
  const fixture = useFixture()
  const recordings = join(fixture.root, 'recordings')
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
  writeFileSync(
    join(tmdb, 'extras-603.json'),
    extras(matrix, 'Matrix: o filme'),
  )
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
  return { fixture, catalog, manifest, vars, built, query }
}

test('update pins the TMDB extras of each Candidato TMDB knows', async () => {
  const run = useExtras('16')

  await run.fixture.ok(update(), run.vars)

  const { dumps } = JSON.parse(readFileSync(run.manifest, 'utf8')) as {
    dumps: Record<string, { sha256: string; source: string }>
  }
  const dump = dumps[DUMP]!
  expect(dump.source).toBe('TMDB')
  const lines = gunzipSync(readFileSync(join(run.catalog, dump.sha256, DUMP)))
    .toString('utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as unknown)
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
      fetched_on: '2026-11-20',
    },
  ])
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

test('without the dump, the rebuild goes on', async () => {
  const run = useExtras('16')
  await run.fixture.ok(update(), { ...run.vars, FILMES_TMDB_CHAVE: undefined })

  await run.fixture.ok(rebuild, run.vars)

  expect(
    await run.query(
      "SELECT count(*) FROM classificacoes WHERE propriedade = 'TMDB-BR'",
    ),
  ).toEqual([[0]])
})
