// `pnpm model-tags` over a tiny database and a fake network: `prepare`
// writes the blind chunks and the rubric, a subagent's output goes in by
// hand, and `merge` adds the checked films to the config's dump.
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
import { ROOT, useFixture } from '../../packages/engine/test/fixture.ts'
import { plotOf, runModelTags, type Item } from './model-tags.ts'

const folders: string[] = []
afterEach(() => {
  for (const folder of folders.splice(0))
    rmSync(folder, { recursive: true, force: true })
})

const PLOT = `The '''film''' follows [[Ana Lima|Ana]], a baker{{efn|A note.}} in a small town.<ref name="a">Source</ref> She loses her shop in a fire and spends the summer rebuilding it with her neighbours, who each bring something, while her estranged brother returns.`

const ARTICLE = `{{Infobox film|name=Riso}}
'''Riso''' is a 2024 film.
== Plot ==
${PLOT}
=== Ending ===
[[File:Shop.jpg|thumb|The [[shop]]]]
In the end the shop opens again.
== Cast ==
* Someone`

/** A database with the tables `prepare` reads: five Candidates, one with
 * a genome, one below the votes. */
function database(root: string): string {
  const file = join(root, 'filmes.sqlite')
  const db = new DatabaseSync(file)
  db.exec(`
    CREATE TABLE filmes (id TEXT, titulo TEXT, ano INTEGER, votos INTEGER, nota_imdb REAL, kind TEXT DEFAULT 'film');
    CREATE TABLE genoma (filme_id TEXT, tag TEXT, relevancia REAL);
    CREATE TABLE generos_imdb (filme_id TEXT, ordem INTEGER, genero TEXT);
    CREATE TABLE metadados_wikidata (item TEXT, propriedade TEXT, valor TEXT);
    INSERT INTO filmes (id, titulo, ano, votos, nota_imdb) VALUES
      ('tt0000001', 'Riso', 2024, 5000, 7.5),
      ('tt0000002', 'Sem Artigo', 2023, 5000, 7.1),
      ('tt0000003', 'Com Genoma', 2001, 5000, 8),
      ('tt0000004', 'Poucos Votos', 2024, 10, 9),
      ('tt0000005', 'Sem Enredo', 2025, 5000, 7),
      ('tt0000006', 'Sem Nada', 2025, 5000, 7);
    INSERT INTO genoma VALUES ('tt0000003', 'funny', 0.9);
    INSERT INTO generos_imdb VALUES ('tt0000001', 2, 'Drama'), ('tt0000001', 1, 'Comedy');
    INSERT INTO metadados_wikidata VALUES
      ('Q1', 'P345', 'tt0000001'), ('Q2', 'P345', 'tt0000002'),
      ('Q5', 'P345', 'tt0000005'), ('Q6', 'P345', 'tt0000006');
  `)
  db.close()
  return file
}

/** The sources' cache, with Sem Artigo's pt-BR overview. */
function cache(root: string): string {
  const file = join(root, 'filmes-cache.sqlite')
  const db = new DatabaseSync(file)
  db.exec(
    'CREATE TABLE respostas (fonte TEXT, chave TEXT, corpo TEXT, obtido_em TEXT, expira_em TEXT)',
  )
  db.prepare("INSERT INTO respostas VALUES ('tmdb', ?, ?, '', '')").run(
    'find-tt0000002-pt-BR',
    JSON.stringify({
      movie_results: [{ overview: 'Uma mulher volta para casa.' }],
    }),
  )
  db.close()
  return file
}

/** Wikidata gives Riso and Sem Enredo an article (Sem Artigo none), and
 * Wikipedia the articles, Riso's under its normalized title; the first
 * Wikidata answer is a 429. */
function network() {
  const asked: URL[] = []
  let busy = true
  const fetch = (async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input)
    asked.push(url)
    if (url.host === 'www.wikidata.org') {
      if (busy) {
        busy = false
        return new Response('', {
          status: 429,
          headers: { 'Retry-After': '5' },
        })
      }
      return Response.json({
        entities: {
          Q1: { sitelinks: { enwiki: { title: 'riso (film)' } } },
          Q2: { sitelinks: {} },
          Q5: { sitelinks: { enwiki: { title: 'Sem Enredo' } } },
          Q6: { sitelinks: { enwiki: { title: 'Sem Nada' } } },
        },
      })
    }
    return Response.json({
      query: {
        normalized: [{ from: 'riso (film)', to: 'Riso (film)' }],
        pages: [
          {
            title: 'Riso (film)',
            revisions: [{ slots: { main: { content: ARTICLE } } }],
          },
          {
            title: 'Sem Enredo',
            revisions: [{ slots: { main: { content: 'A short stub.' } } }],
          },
          { title: 'Sem Nada', missing: true },
        ],
      },
    })
  }) as typeof globalThis.fetch
  return { fetch, asked }
}

function setUp() {
  const root = mkdtempSync(join(tmpdir(), 'filmes-model-tags-test-'))
  folders.push(root)
  const config = join(root, 'config')
  cpSync(join(ROOT, 'config'), config, {
    recursive: true,
    filter: (path) =>
      !path.endsWith('local.toml') && !path.endsWith('model-tags.jsonl'),
  })
  const waits: number[] = []
  const printed: string[] = []
  const { fetch, asked } = network()
  const env = {
    FILMES_BANCO: database(root),
    FILMES_CACHE: cache(root),
    FILMES_HOJE: '2026-11-28',
  }
  const run = (argv: string[]) =>
    runModelTags({
      argv: [...argv, '--config', config],
      env,
      print: (text) => printed.push(text),
      context: {
        fetch,
        wait: async (ms) => {
          waits.push(ms)
        },
        log: () => {},
      },
    })
  return { root, config, out: join(root, 'batch'), run, printed, waits, asked }
}

it('reads the plot section of an article as plain text', () => {
  expect(plotOf(ARTICLE)).toBe(
    'The film follows Ana, a baker in a small town. She loses her shop in a fire and spends the summer rebuilding it with her neighbours, who each bring something, while her estranged brother returns.\nIn the end the shop opens again.',
  )
  expect(plotOf('== Plot ==\nToo short.\n== Cast ==')).toBeUndefined()
  expect(plotOf('No sections at all.')).toBeUndefined()
})

it('prepares blind chunks of the Candidates without a genome, then merges what the subagents wrote', async () => {
  const { config, out, run, printed, waits, asked } = setUp()

  expect(await run(['prepare', '--out', out, '--chunk', '1'])).toBe(0)

  expect(JSON.parse(printed.at(-1)!)).toEqual({
    films: 4,
    withText: 2,
    chunks: 2,
  })
  const chunk1 = JSON.parse(
    readFileSync(join(out, 'in', 'chunk001.json'), 'utf8'),
  ) as Item[]
  const chunk2 = JSON.parse(
    readFileSync(join(out, 'in', 'chunk002.json'), 'utf8'),
  ) as Item[]
  expect(chunk1).toEqual([
    {
      imdb_id: 'tt0000002',
      title: 'Sem Artigo',
      year: 2023,
      imdb_genres: [],
      input: 'tmdb_overview',
      text: 'Uma mulher volta para casa.',
    },
  ])
  expect(chunk2[0]).toMatchObject({
    imdb_id: 'tt0000001',
    imdb_genres: ['Comedy', 'Drama'],
    input: 'wikipedia_plot',
  })
  const rubric = readFileSync(join(out, 'rubric.md'), 'utf8')
  expect(rubric).toContain('use exactly these 86 strings')
  expect(rubric).toContain('feel-good, feel good movie, heartwarming')
  expect(rubric).not.toContain('{{')
  // One Wikimedia request at a time, 3 s apart; a 429 waits a minute.
  expect(waits).toEqual([60_000, 3000, 3000])
  expect(asked.map((url) => url.host)).toEqual([
    'www.wikidata.org',
    'www.wikidata.org',
    'en.wikipedia.org',
  ])

  writeFileSync(
    join(out, 'out', 'chunk001.jsonl'),
    '{"imdb_id":"tt0000002","input":"tmdb_overview","rubric":"388-v1","tags":{"emotional":0.6,"sad":0.4}}\n',
  )
  writeFileSync(
    join(out, 'out', 'chunk002.jsonl'),
    '{"imdb_id":"tt0000001","input":"wikipedia_plot","rubric":"388-v1","tags":{"bananas":0.5}}\n',
  )
  expect(await run(['merge', '--out', out])).toBe(1)
  expect(JSON.parse(printed.at(-1)!)).toEqual({
    added: 1,
    withoutText: 2,
    total: 3,
    invalid: {
      'chunk002.json': ['linha 1: tag fora do vocabulário "bananas"'],
    },
    missing: [],
  })
  // The vocabulary's order, whatever the subagent's.
  expect(readFileSync(join(config, 'model-tags.jsonl'), 'utf8')).toBe(
    [
      '{"imdb_id":"tt0000002","input":"tmdb_overview","rubric":"388-v1","date":"2026-11-28","tags":{"sad":0.4,"emotional":0.6}}',
      '{"imdb_id":"tt0000005","input":null,"rubric":"388-v1","date":"2026-11-28","tags":{}}',
      '{"imdb_id":"tt0000006","input":null,"rubric":"388-v1","date":"2026-11-28","tags":{}}',
      '',
    ].join('\n'),
  )

  // The next run leaves out what the dump has, and the films without text
  // come back only when asked.
  const next = join(out, 'next')
  expect(await run(['prepare', '--out', next])).toBe(0)
  expect(JSON.parse(printed.at(-1)!)).toMatchObject({ films: 1 })
  expect(
    await run(['prepare', '--out', join(out, 'retry'), '--retry-missing']),
  ).toBe(0)
  expect(JSON.parse(printed.at(-1)!)).toMatchObject({ films: 3 })
})

it('checks each line against its input and the rubric', async () => {
  const { out, run, printed } = setUp()
  await run(['prepare', '--out', out])
  writeFileSync(
    join(out, 'out', 'chunk001.jsonl'),
    [
      'not json',
      '{"imdb_id":"tt9","input":"tmdb_overview","rubric":"v0","tags":{"sad":1.5},"extra":1}',
      '{"imdb_id":"tt0000001","input":"wikipedia_plot","rubric":"388-v1","tags":[]}',
    ].join('\n'),
  )

  expect(await run(['merge', '--out', out])).toBe(1)

  const merged = JSON.parse(printed.at(-1)!) as {
    invalid: Record<string, string[]>
  }
  expect(merged.invalid['chunk001.json']).toEqual([
    '3 linhas para 2 filmes',
    'linha 1: não é JSON',
    'linha 2: chaves extra,imdb_id,input,rubric,tags',
    'linha 2: imdb_id ou input diferente da entrada',
    'linha 2: rubric',
    'linha 2: confiança inválida sad=1.5',
  ])
})

it('a chunk with no output yet waits for the next merge', async () => {
  const { config, out, run, printed } = setUp()
  await run(['prepare', '--out', out])

  expect(await run(['merge', '--out', out])).toBe(0)

  expect(JSON.parse(printed.at(-1)!)).toMatchObject({
    added: 0,
    missing: ['chunk001.json'],
  })
  expect(existsSync(join(config, 'model-tags.jsonl'))).toBe(true)
})

/** A sources' cache over the fixture: the /find of Vila Serena answers a
 * show, in `tv_results`, as TMDB does (#510). */
function showCache(root: string): string {
  const file = join(root, 'shows-cache.sqlite')
  const db = new DatabaseSync(file)
  db.exec(
    'CREATE TABLE respostas (fonte TEXT, chave TEXT, corpo TEXT, obtido_em TEXT, expira_em TEXT)',
  )
  db.prepare("INSERT INTO respostas VALUES ('tmdb', ?, ?, '', '')").run(
    'find-tt9050701-pt-BR',
    JSON.stringify({
      movie_results: [],
      tv_results: [{ id: 1, overview: 'Uma vila de pescadores se reergue.' }],
    }),
  )
  db.close()
  return file
}

it('prepares the shows of the Catálogo with their TMDB tv overview, and merges their tags', async () => {
  const fixture = useFixture()
  const out = join(fixture.root, 'batch')
  const printed: string[] = []
  const env = { ...fixture.vars, FILMES_CACHE: showCache(fixture.root) }
  const run = (argv: string[]) =>
    runModelTags({
      argv: [...argv, '--config', fixture.config],
      env,
      print: (text) => printed.push(text),
      context: {
        fetch: () => Promise.reject(new Error('no network in a test')),
        wait: async () => {},
        log: () => {},
      },
    })

  // The fixture's Wikidata metadata gives two shows a QID (#517); neither has
  // an English Wikipedia article, as a sitelinks file from an earlier run says.
  mkdirSync(out, { recursive: true })
  writeFileSync(
    join(out, 'sitelinks.json'),
    JSON.stringify({ Q9050701: null, Q9050703: null }),
  )
  expect(await run(['prepare', '--out', out, '--kind', 'show'])).toBe(0)

  // The three shows, none with a Wikidata article in the fixture; only Vila
  // Serena has a TMDB overview.
  expect(JSON.parse(printed.at(-1)!)).toEqual({
    films: 3,
    withText: 1,
    chunks: 1,
  })
  expect(
    JSON.parse(readFileSync(join(out, 'in', 'chunk001.json'), 'utf8')),
  ).toEqual([
    {
      imdb_id: 'tt9050701',
      title: 'Vila Serena',
      year: 2019,
      imdb_genres: expect.any(Array),
      input: 'tmdb_overview',
      text: 'Uma vila de pescadores se reergue.',
    },
  ])

  writeFileSync(
    join(out, 'out', 'chunk001.jsonl'),
    '{"imdb_id":"tt9050701","input":"tmdb_overview","rubric":"388-v1","tags":{"heartwarming":0.8}}\n',
  )
  expect(await run(['merge', '--out', out])).toBe(0)
  expect(JSON.parse(printed.at(-1)!)).toMatchObject({
    added: 1,
    withoutText: 2,
    invalid: {},
  })
  expect(
    readFileSync(join(fixture.config, 'model-tags.jsonl'), 'utf8'),
  ).toContain(
    '{"imdb_id":"tt9050701","input":"tmdb_overview","rubric":"388-v1","date":"2026-11-20","tags":{"heartwarming":0.8}}',
  )
})

it('refuses a command line it does not know', async () => {
  const { run, printed } = setUp()

  expect(await run(['tag'])).toBe(2)
  expect(await run(['prepare'])).toBe(2)
  expect(await run(['prepare', '--out', 'x', '--chunk', '0'])).toBe(2)
  expect(await run(['prepare', '--out', 'x', '--kind', 'episode'])).toBe(2)
  expect(await run(['prepare', '--bogus'])).toBe(2)
  expect(printed.every((line) => line.startsWith('Usage:'))).toBe(true)
})
