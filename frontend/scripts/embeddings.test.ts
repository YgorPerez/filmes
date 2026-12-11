// `pnpm embeddings` over a tiny database and a fake network: `prepare`
// writes the texts of the films that need a vector, `embeddings run` (the
// Python script on the GPU machine) is the fixture's tiny fake vectors
// file, and `merge` checks it and pins the dump in the catalog.
import { createHash } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, expect, it } from 'vite-plus/test'
import { ROOT } from '../../packages/engine/test/fixture.ts'
import { runEmbeddings } from './embeddings.ts'

const FAKE = join(ROOT, 'tests/fixture/embeddings')
const MODEL = 'fake/tiny-embedder'
const MATRIX = 'tt0133093'
const SCHINDLER = 'tt0108052'
const TWO_DAYS = 'tt0017839'
const NO_TEXT = 'tt0000005'

const folders: string[] = []
afterEach(() => {
  for (const folder of folders.splice(0))
    rmSync(folder, { recursive: true, force: true })
})

const PLOT =
  'Thomas Anderson, a programmer who hacks at night, is contacted by a group of rebels who tell him that the world he lives in is a simulation built by machines, and that he may be the one who frees humanity from it.'

const article = (plot: string) =>
  `'''Film''' is a film.\n== Plot ==\n${plot}\n== Cast ==\n* Someone`

/** A database with the tables `prepare` reads: Matrix and Schindler's
 * List are Candidatos, Two Days has few votes but a Nota, a Candidato has
 * no text, a film below the votes and a show are left out. */
function database(root: string): string {
  const file = join(root, 'filmes.sqlite')
  const db = new DatabaseSync(file)
  db.exec(`
    CREATE TABLE filmes (id TEXT, titulo TEXT, ano INTEGER, votos INTEGER, nota_imdb REAL, kind TEXT DEFAULT 'film');
    CREATE TABLE generos_imdb (filme_id TEXT, ordem INTEGER, genero TEXT);
    CREATE TABLE metadados_wikidata (item TEXT, propriedade TEXT, valor TEXT);
    CREATE TABLE notas (pessoa TEXT, filme_id TEXT);
    CREATE TABLE watchlist (pessoa TEXT, filme_id TEXT);
    CREATE TABLE palavras_chave_tmdb (filme_id TEXT, palavra_id INTEGER, palavra TEXT);
    INSERT INTO filmes (id, titulo, ano, votos, nota_imdb, kind) VALUES
      ('${MATRIX}', 'The Matrix', 1999, 2000000, 8.7, 'film'),
      ('${SCHINDLER}', 'Schindler''s List', 1993, 1500000, 9, 'film'),
      ('${TWO_DAYS}', 'Two Days', 1927, 300, 7.2, 'film'),
      ('${NO_TEXT}', 'Sem Nada', 2025, 5000, 7, 'film'),
      ('tt0000006', 'Poucos Votos', 2024, 10, 9, 'film'),
      ('tt0000007', 'Uma Série', 2024, 9000, 8, 'show'),
      ('tt0000008', 'Na Lista', 2025, 50, 6, 'film');
    INSERT INTO notas VALUES ('bruno', '${TWO_DAYS}');
    INSERT INTO watchlist VALUES ('dono', 'tt0000008');
    INSERT INTO palavras_chave_tmdb VALUES
      ('${MATRIX}', 4565, 'dystopia'), ('${MATRIX}', 310, 'artificial intelligence');
    INSERT INTO metadados_wikidata VALUES
      ('Q1', 'P345', '${MATRIX}'), ('Q3', 'P345', '${TWO_DAYS}');
  `)
  db.close()
  return file
}

/** The sources' cache, with Schindler's List's and Na Lista's overviews. */
function cache(root: string): string {
  const file = join(root, 'filmes-cache.sqlite')
  const db = new DatabaseSync(file)
  db.exec(
    'CREATE TABLE respostas (fonte TEXT, chave TEXT, corpo TEXT, obtido_em TEXT, expira_em TEXT)',
  )
  const insert = db.prepare(
    "INSERT INTO respostas VALUES ('tmdb', ?, ?, '', '')",
  )
  for (const [id, overview] of [
    [SCHINDLER, 'Um industrial salva seus operários.'],
    ['tt0000008', 'Uma lista que cresce.'],
  ])
    insert.run(
      `find-${id}-pt-BR`,
      JSON.stringify({ movie_results: [{ overview }] }),
    )
  db.close()
  return file
}

/** Wikidata gives Matrix and Two Days an article; Wikipedia has Matrix's
 * plot and a stub for Two Days. */
const fetch = (async (input: string | URL | Request) => {
  const url = new URL(input instanceof Request ? input.url : input)
  if (url.host === 'www.wikidata.org')
    return Response.json({
      entities: {
        Q1: { sitelinks: { enwiki: { title: 'The Matrix' } } },
        Q3: { sitelinks: { enwiki: { title: 'Two Days' } } },
      },
    })
  return Response.json({
    query: {
      pages: [
        {
          title: 'The Matrix',
          revisions: [{ slots: { main: { content: article(PLOT) } } }],
        },
        {
          title: 'Two Days',
          revisions: [{ slots: { main: { content: 'A stub.' } } }],
        },
      ],
    },
  })
}) as typeof globalThis.fetch

function setUp() {
  const root = mkdtempSync(join(tmpdir(), 'filmes-embeddings-test-'))
  folders.push(root)
  const config = join(root, 'config')
  cpSync(join(ROOT, 'config'), config, {
    recursive: true,
    filter: (path) =>
      !path.endsWith('local.toml') && !path.endsWith('catalog-versions.json'),
  })
  const printed: string[] = []
  const versions = join(root, 'versions.json')
  const catalog = join(root, 'dumps')
  const env = {
    FILMES_CONFIG: config,
    FILMES_BANCO: database(root),
    FILMES_CACHE: cache(root),
    FILMES_CATALOGO: catalog,
    FILMES_VERSOES: versions,
    FILMES_HOJE: '2026-12-11',
  }
  const run = (argv: string[]) =>
    runEmbeddings({
      argv,
      env,
      print: (text) => printed.push(text),
      context: { fetch, wait: async () => {}, log: () => {} },
    })
  const last = () => JSON.parse(printed.at(-1)!) as Record<string, unknown>
  const lines = (file: string) =>
    readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => JSON.parse(line) as Record<string, unknown>)
  /** An out folder with the fixture's prepared texts and fake vectors. */
  const fakeBatch = (vectors?: string) => {
    const out = join(root, 'gpu')
    mkdirSync(out, { recursive: true })
    cpSync(join(FAKE, 'texts.jsonl'), join(out, 'texts.jsonl'))
    if (vectors === undefined)
      cpSync(join(FAKE, 'vectors.jsonl'), join(out, 'vectors.jsonl'))
    else writeFileSync(join(out, 'vectors.jsonl'), vectors)
    return out
  }
  return { root, versions, catalog, run, printed, last, lines, fakeBatch }
}

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

it('prepares the texts of the Candidatos and of the films with a Nota or on a Watchlist', async () => {
  const { root, run, last, lines } = setUp()
  const out = join(root, 'batch')

  expect(await run(['prepare', '--out', out, '--model', MODEL])).toBe(0)

  expect(last()).toEqual({ films: 5, withText: 3, model: MODEL })
  const texts = lines(join(out, 'texts.jsonl'))
  expect(texts.map((line) => line['tconst'])).toEqual([
    'tt0000008',
    SCHINDLER,
    MATRIX,
  ])
  const matrix = texts[2]!
  // The plot, then the TMDB keywords.
  expect(matrix['text']).toBe(
    `${PLOT}\n\nKeywords: artificial intelligence, dystopia`,
  )
  expect(matrix).toEqual({
    tconst: MATRIX,
    model: MODEL,
    text_hash: sha256(String(matrix['text'])),
    text: matrix['text'],
  })
  // No plot long enough: the overview, with no keywords.
  expect(texts[1]!['text']).toBe('Um industrial salva seus operários.')
})

it('merges the vectors run wrote, and the next prepare leaves out the films that have one for the model', async () => {
  const { root, run, last, versions, catalog, fakeBatch } = setUp()
  const gpu = fakeBatch()

  expect(await run(['merge', '--out', gpu])).toBe(0)

  expect(last()).toMatchObject({
    model: MODEL,
    dims: 4,
    added: 3,
    total: 3,
    missing: 0,
  })
  const pin = (
    JSON.parse(readFileSync(versions, 'utf8')) as {
      dumps: Record<string, { sha256: string; source: string }>
    }
  ).dumps['embeddings.jsonl.gz']!
  expect(pin.source).toBe(MODEL)
  expect(existsSync(join(catalog, pin.sha256, 'embeddings.jsonl.gz'))).toBe(
    true,
  )

  const out = join(root, 'batch')
  expect(await run(['prepare', '--out', out, '--model', MODEL])).toBe(0)
  expect(last()).toEqual({ films: 2, withText: 1, model: MODEL })
  // Another model id needs them all again.
  expect(await run(['prepare', '--out', out, '--model', 'fake/other'])).toBe(0)
  expect(last()).toEqual({ films: 5, withText: 3, model: 'fake/other' })
})

it('refuses vectors that do not match the prepared texts, and pins nothing', async () => {
  const { run, printed, versions, fakeBatch } = setUp()
  const [twoDays, schindler, matrix] = readFileSync(
    join(FAKE, 'vectors.jsonl'),
    'utf8',
  )
    .split('\n')
    .map((line) => JSON.parse(line || 'null') as Record<string, unknown>)
  const gpu = fakeBatch(
    [
      { ...twoDays, text_hash: 'x' },
      { ...schindler, vector: [0, 0.6, 0.6, 0] },
      { ...matrix, tconst: 'tt0000001' },
    ]
      .map((line) => JSON.stringify(line))
      .join('\n'),
  )

  expect(await run(['merge', '--out', gpu])).toBe(1)

  expect(JSON.parse(printed.at(-1)!)).toEqual({
    invalid: [
      `linha 1: text_hash diferente do texto de ${TWO_DAYS}`,
      `linha 2: vetor de ${SCHINDLER} sem norma 1`,
      'linha 3: tt0000001 não está em texts.jsonl',
    ],
  })
  expect(existsSync(versions)).toBe(false)
})
