// The TMDB pt-BR titles of the Candidatos (#468): `update` prefetches them
// from TMDB's /find (the recordings here) into a pinned dump, and the
// rebuild makes them the Brazilian title, ahead of the Wikidata label. The
// recordings go in a copy, so the shared ones stay as they were.
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { expect, test } from 'vite-plus/test'
import { consult, rebuild, update } from '../src/index.ts'
import { ROOT, useFixture } from './fixture.ts'

const RECORDED = join(ROOT, 'tests/fixture/gravacoes')
const DUMP = 'tmdb-titulos-pt-br.jsonl.gz'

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
  const dump = dumps[DUMP]!
  const lines = gunzipSync(readFileSync(join(catalog, dump.sha256, DUMP)))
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

  expect(Object.keys(updated.dumps)).not.toContain(DUMP)
  expect(updated.warnings).toEqual([
    'TMDB sem chave de API (defina FILMES_TMDB_CHAVE); os títulos em português do TMDB não foram baixados',
  ])
  const titles = await run.brTitles()
  expect(titles['tt0108052']).toBe('A Lista de Schindler')
  // Matrix has no TMDB title here, so the next source (IMDb BR, #467) gives it.
  expect(titles['tt0133093']).toBe('Matrix')
})
