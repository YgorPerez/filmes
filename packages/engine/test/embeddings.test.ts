// The plot embeddings (#1412, ADR 0009): a local model writes one vector
// per film outside the engine, `mergeEmbeddings` quantizes them to int8 per
// dimension and pins the dump in the catalog, `update` keeps the pin and the
// rebuild loads the `embeddings` table. The vectors are the fixture's tiny
// fake file (`tests/fixture/embeddings/vectors.jsonl`, 4 dimensions): no
// model runs in the tests.
import { cpSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import { consult, mergeEmbeddings, rebuild, update } from '../src/index.ts'
import { ROOT, useFixture } from './fixture.ts'

const RECORDED = join(ROOT, 'tests/fixture/gravacoes')
const VECTORS = join(ROOT, 'tests/fixture/embeddings/vectors.jsonl')
const MODEL = 'fake/tiny-embedder'
const TWO_DAYS = 'tt0017839'
const SCHINDLER = 'tt0108052'
const MATRIX = 'tt0133093'
/** Not in the recorded catalog. */
const OUTSIDE = 'tt9999999'

const hex = (bytes: ReadonlyArray<number>) =>
  Buffer.from(bytes).toString('hex').toUpperCase()

interface Line {
  readonly tconst: string
  readonly text_hash: string
  readonly vector: ReadonlyArray<number>
}

/** The fixture's fake vectors, as `embeddings run` writes them. */
const fakeVectors = (): ReadonlyArray<Line> =>
  readFileSync(VECTORS, 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as Line)

const vectorsOf = (lines: ReadonlyArray<Line>) =>
  lines.map((line) => ({
    tconst: line.tconst,
    textHash: line.text_hash,
    vector: line.vector,
  }))

/** A real catalog from the recordings, in a copy, with its own manifest. */
function useEmbeddings() {
  const fixture = useFixture()
  const recordings = join(fixture.root, 'recordings')
  cpSync(join(RECORDED, 'catalogo'), join(recordings, 'catalogo'), {
    recursive: true,
  })
  const vars = {
    FILMES_CATALOGO: join(fixture.root, 'dumps'),
    FILMES_VERSOES: join(fixture.root, 'versions.json'),
    FILMES_GRAVACOES: recordings,
  }
  const merge = (model: string, lines: ReadonlyArray<Line>) =>
    fixture.ok(mergeEmbeddings({ model, vectors: vectorsOf(lines) }), vars)
  const query = async (sql: string) =>
    (await fixture.ok(consult(sql), vars)).rows
  const pins = () =>
    (
      JSON.parse(readFileSync(vars.FILMES_VERSOES, 'utf8')) as {
        dumps: Record<string, { source: string; url: string }>
      }
    ).dumps
  return { fixture, vars, merge, query, pins }
}

test('the merged vectors are pinned, kept by update and loaded as int8 per dimension', async () => {
  const run = useEmbeddings()
  await run.fixture.ok(update(), run.vars)

  const merged = await run.merge(MODEL, [
    ...fakeVectors(),
    { tconst: OUTSIDE, text_hash: 'x', vector: [0, 0, 0, 0.1] },
  ])
  await run.fixture.ok(update(), run.vars)
  await run.fixture.ok(rebuild, run.vars)

  expect(merged).toMatchObject({ model: MODEL, added: 4, total: 4 })
  expect(run.pins()['embeddings.jsonl.gz']).toMatchObject({
    source: MODEL,
    url: `https://huggingface.co/${MODEL}`,
  })
  // Each dimension's scale is its largest magnitude (1, 0.6, 0.8, 0.5), and
  // a value is round(value / scale × 127). The film outside the Catálogo is
  // left out.
  expect(
    await run.query(
      'SELECT film_id, model, hex(vector) FROM embeddings ORDER BY film_id',
    ),
  ).toEqual([
    [TWO_DAYS, MODEL, hex([64, 106, 79, 127])],
    [SCHINDLER, MODEL, hex([0, 127, 127, 0])],
    [MATRIX, MODEL, hex([127, 0, 0, 0])],
  ])
  expect(
    await run.query('SELECT model, dims, length(scales) FROM embedding_models'),
  ).toEqual([[MODEL, 4, 16]])
})

test('a merge with the same model keeps the other films, and a new model replaces all', async () => {
  const run = useEmbeddings()
  await run.fixture.ok(update(), run.vars)
  const [twoDays, schindler, matrix] = fakeVectors()

  await run.merge(MODEL, [twoDays!, schindler!])
  const same = await run.merge(MODEL, [matrix!])
  const other = await run.merge('fake/other', [
    { ...matrix!, vector: [0, 0, 0, 1] },
  ])
  await run.fixture.ok(rebuild, run.vars)

  expect(same).toMatchObject({ added: 1, total: 3, replaced: false })
  expect(other).toMatchObject({ added: 1, total: 1, replaced: true })
  expect(
    await run.query('SELECT film_id, model, hex(vector) FROM embeddings'),
  ).toEqual([[MATRIX, 'fake/other', '0000007F']])
})

test('vectors of another size than the dump’s, for the same model, are refused', async () => {
  const run = useEmbeddings()
  await run.fixture.ok(update(), run.vars)
  const [twoDays, , matrix] = fakeVectors()
  await run.merge(MODEL, [twoDays!])

  const refused = await run.fixture.run(
    mergeEmbeddings({
      model: MODEL,
      vectors: vectorsOf([{ ...matrix!, vector: [1, 0, 0] }]),
    }),
    run.vars,
  )

  expect(refused.exitCode).toBe(2)
  expect(JSON.stringify(refused.output)).toContain('invalid_usage')
})

test('without the dump, the rebuild goes on with no embeddings', async () => {
  const run = useEmbeddings()
  await run.fixture.ok(update(), run.vars)

  await run.fixture.ok(rebuild, run.vars)

  expect(await run.query('SELECT count(*) FROM embeddings')).toEqual([[0]])
})
