import { onTestFinished, describe, expect, test } from 'vite-plus/test'
import {
  browseCatalog,
  computePredictions,
  makeEngine,
  personRate,
  type BrowseFilm,
  type BrowseRequest,
  type Engine,
  type Outcome,
  releases,
  shelves,
  consult,
  expandSeed,
  mergeEmbeddings,
  rebuild,
  seedGrid,
  update,
} from '../src/index.ts'
import { useFixture, type Fixture, ROOT } from './fixture.ts'
import { tasteWeights, engineRecommendation } from './recommendation/support.ts'
import { RECORDED } from './sources/support.ts'
import { appendFileSync, cpSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const ok = async <A>(running: Promise<Outcome<A>>): Promise<A> => {
  const outcome = await running
  if (outcome.exitCode !== 0) throw new Error(JSON.stringify(outcome))
  return outcome.output
}

// Catalog predicted paging

// Paging the Galeria's Nota prevista order (#1723): the cursor is the place
// in a total order (the safe score, then the votes, then the id), so the
// pages never repeat nor skip a film, also when the ranking moved between
// two pages.

const engineOf = (fixture: Fixture) => {
  const vars = {
    ...fixture.vars,
    ...RECORDED,
    ...tasteWeights(fixture, 3, 5),
  }
  const engine = makeEngine(vars, { predictions: () => {} })
  onTestFinished(() => engine.dispose())
  return engine
}

const page = (engine: Engine, request: BrowseRequest) =>
  ok(engine.run(browseCatalog(request)))

/** Every page of `request`, `limit` films at a time. */
async function walk(engine: Engine, request: BrowseRequest, limit: number) {
  const films: BrowseFilm[] = []
  let cursor: string | undefined
  for (;;) {
    const read = await page(engine, { ...request, limit, cursor })
    films.push(...read.films)
    if (read.next === null) return films
    cursor = read.next
  }
}

const ids = (films: ReadonlyArray<BrowseFilm>) => films.map((f) => f.id)

const request: BrowseRequest = {
  sort: 'predicted',
  person: 'bruno',
  seen: 'unseen',
}

describe('paging in Nota prevista order', () => {
  test('small pages give every film once, as one big page does', async () => {
    const engine = engineOf(useFixture())
    await ok(engine.run(computePredictions({ person: 'bruno' })))

    const whole = await walk(engine, request, 60)
    const paged = await walk(engine, request, 2)
    const { total } = await page(engine, request)

    expect(new Set(ids(paged)).size).toBe(paged.length)
    expect(ids(paged)).toEqual(ids(whole))
    expect(paged).toHaveLength(total)
  })
})

describe('prediction changes between pages', () => {
  test('a Nota given between two pages skips no film after the cursor', async () => {
    const engine = engineOf(useFixture())
    await ok(engine.run(computePredictions({ person: 'bruno' })))
    const first = await page(engine, { ...request, limit: 3 })
    const rated = first.films[0]!

    await ok(
      engine.run(
        personRate({
          person: 'bruno',
          ratings: [{ film: rated.id, rating: 8 }],
        }),
      ),
    )
    const rest: BrowseFilm[] = []
    let cursor = first.next ?? undefined
    while (cursor !== undefined) {
      const read = await page(engine, { ...request, limit: 3, cursor })
      rest.push(...read.films)
      cursor = read.next ?? undefined
    }
    const whole = await walk(engine, request, 60)

    // The set in use is the same (a new run was only asked for): the films
    // after the first page are the ranking's after them, none skipped.
    const shown = new Set(ids(first.films))
    expect(ids(rest)).toEqual(ids(whole).filter((id) => !shown.has(id)))
  })

  test('a run that ends between two pages repeats no film', async () => {
    const engine = engineOf(useFixture())
    const computing = await page(engine, { ...request, limit: 3 })
    expect(computing.predicted).toEqual({ computing: true })

    await ok(engine.run(computePredictions({ person: 'bruno' })))
    const rest: BrowseFilm[] = []
    let cursor = computing.next ?? undefined
    while (cursor !== undefined) {
      const read = await page(engine, { ...request, limit: 3, cursor })
      rest.push(...read.films)
      cursor = read.next ?? undefined
    }
    const all = [...ids(computing.films), ...ids(rest)]

    expect(new Set(all).size).toBe(all.length)
    expect(all).toHaveLength(computing.total)
  })
})

// Catalog stored predictions

// The Notas previstas stored in the cache database (#1703): computed all at
// once for every film, kept per Pessoa by the Catálogo and a hash of her
// Notas, and read by the Galeria's Nota prevista order, the Lançamentos and
// the Aposta shelf. The app computes them in the admin worker; an engine
// with no one to hand the job to computes them in the call.

/** An engine whose stored predictions are asked of a worker that only
 * writes down who asked. */
const withJobs = (fixture: Fixture) => {
  const asked: string[] = []
  const vars = {
    ...fixture.vars,
    ...RECORDED,
    ...tasteWeights(fixture, 3, 5),
  }
  const engine = makeEngine(vars, {
    predictions: (person) => asked.push(person),
  })
  onTestFinished(() => engine.dispose())
  return { engine, asked }
}

/** Every page of `request` on `engine`. */
async function all(engine: Engine, request: BrowseRequest) {
  const films: BrowseFilm[] = []
  let cursor: string | undefined
  for (;;) {
    const page = await ok(
      engine.run(browseCatalog({ ...request, limit: 60, cursor })),
    )
    films.push(...page.films)
    if (page.next === null) return films
    cursor = page.next
  }
}

describe('the Nota prevista order before the first run ends', () => {
  test('shows the most voted, says it is computing and asks for the run', async () => {
    const fixture = useFixture()
    const { engine, asked } = withJobs(fixture)

    const page = await ok(
      engine.run(browseCatalog({ sort: 'predicted', person: 'bruno' })),
    )
    const votes = await fixture.ok(browseCatalog({}))

    expect(page.predicted).toEqual({ computing: true })
    expect(page.films.map((f) => f.id)).toEqual(votes.films.map((f) => f.id))
    expect(page.films.every((f) => f.predicted === undefined)).toBe(true)
    expect(asked).toEqual(['bruno'])
  })
})

describe('the stored set', () => {
  test('once computed, the order ranks every film with a Nota prevista, the rest last', async () => {
    const fixture = useFixture()
    const { engine, asked } = withJobs(fixture)

    await ok(engine.run(computePredictions({ person: 'bruno' })))
    const first = await ok(
      engine.run(browseCatalog({ sort: 'predicted', person: 'bruno' })),
    )
    const films = await all(engine, { sort: 'predicted', person: 'bruno' })

    expect(asked).toEqual([])
    expect(first.predicted).toEqual({ computing: false })
    expect(films).toHaveLength(first.total)
    const known = films.filter((f) => f.predicted != null)
    expect(known.length).toBeGreaterThan(0)
    const safe = known.map((f) => f.safe ?? 0)
    expect(safe).toEqual(safe.toSorted((a, b) => b - a))
    expect(films.slice(known.length).every((f) => f.predicted === null)).toBe(
      true,
    )
  })
})

describe('the stored set', () => {
  test('a new Nota of hers asks for another run and keeps the set in use', async () => {
    const fixture = useFixture()
    const { engine, asked } = withJobs(fixture)
    await ok(engine.run(computePredictions({ person: 'bruno' })))
    const before = await all(engine, { sort: 'predicted', person: 'bruno' })
    const rated = before.find((f) => f.predicted != null)!

    await ok(
      engine.run(
        personRate({
          person: 'bruno',
          ratings: [{ film: rated.id, rating: 8 }],
        }),
      ),
    )
    const after = await ok(
      engine.run(browseCatalog({ sort: 'predicted', person: 'bruno' })),
    )

    expect(asked).toEqual(['bruno'])
    expect(after.predicted).toEqual({ computing: false })
    // A Nota of hers is no prediction: the film she just rated is out.
    expect(after.films.some((f) => f.id === rated.id)).toBe(false)
    expect(after.films[0]?.predicted).not.toBeNull()
  })

  test('with no one to hand the job to, the engine computes it in the call', async () => {
    const fixture = useFixture()

    const page = await fixture.ok(
      browseCatalog({ sort: 'predicted', person: 'bruno' }),
      tasteWeights(fixture, 3, 5),
    )

    expect(page.predicted).toEqual({ computing: false })
    expect(page.films[0]?.predicted).not.toBeNull()
  })
})

describe('the Lançamentos and the Aposta shelf', () => {
  test('read a fresh set, and ask for no run', async () => {
    const fixture = useFixture()
    const { engine, asked } = withJobs(fixture)
    await ok(engine.run(computePredictions({ person: 'bruno' })))

    const out = await ok(
      engine.run(releases({ viewer: 'bruno', sort: 'predicted' })),
    )
    const shelf = await ok(engine.run(shelves({ person: 'bruno' })))

    expect(asked).toEqual([])
    // The order of releases.test.ts: Pequenos Milagres, Deserto Branco,
    // then Ventania, outside the Catálogo.
    expect(out.items.map((item) => item.tmdbId)).toEqual([64001, 64004, 64002])
    expect(out.items[0]?.predicted).toBeGreaterThan(8)
    // The Aposta of shelves.test.ts: Pequenos Milagres.
    expect(
      shelf.shelves.find((s) => s.key === 'bet')?.films.map((f) => f.id),
    ).toEqual(['tt9000601'])
  })

  test('a stale set asks for a new run, and they compute as before', async () => {
    const fixture = useFixture()
    const { engine, asked } = withJobs(fixture)
    await ok(engine.run(computePredictions({ person: 'bruno' })))
    await ok(
      engine.run(
        personRate({
          person: 'bruno',
          ratings: [{ film: 'tt9000101', rating: 6 }],
        }),
      ),
    )

    const out = await ok(
      engine.run(releases({ viewer: 'bruno', sort: 'predicted' })),
    )

    expect(asked).toEqual(['bruno'])
    expect(out.items[0]?.tmdbId).toBe(64001)
    expect(out.items[0]?.predicted).toBeGreaterThan(8)
  })

  test('with no set, they compute as before and ask for nothing', async () => {
    const fixture = useFixture()
    const { engine, asked } = withJobs(fixture)

    await ok(engine.run(releases({ viewer: 'bruno', sort: 'predicted' })))
    await ok(engine.run(shelves({ person: 'bruno' })))

    expect(asked).toEqual([])
  })
})

// Embeddings

// The plot embeddings (#1412, ADR 0009): a local model writes one vector
// per film outside the engine, `mergeEmbeddings` quantizes them to int8 per
// dimension and pins the dump in the catalog, `update` keeps the pin and the
// rebuild loads the `vetores_do_enredo` table. The vectors are the fixture's tiny
// fake file (`tests/fixture/embeddings/vectors.jsonl`, 4 dimensions): no
// model runs in the tests.

const EMBEDDINGS_RECORDED = join(ROOT, 'tests/fixture/gravacoes')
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
  cpSync(join(EMBEDDINGS_RECORDED, 'catalogo'), join(recordings, 'catalogo'), {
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
      'SELECT filme_id, modelo, hex(vetor) FROM vetores_do_enredo ORDER BY filme_id',
    ),
  ).toEqual([
    [TWO_DAYS, MODEL, hex([64, 106, 79, 127])],
    [SCHINDLER, MODEL, hex([0, 127, 127, 0])],
    [MATRIX, MODEL, hex([127, 0, 0, 0])],
  ])
  expect(
    await run.query(
      'SELECT modelo, dimensoes, length(escalas) FROM modelos_de_vetor',
    ),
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
    await run.query(
      'SELECT filme_id, modelo, hex(vetor) FROM vetores_do_enredo',
    ),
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

  expect(await run.query('SELECT count(*) FROM vetores_do_enredo')).toEqual([
    [0],
  ])
})

const SIGNAL = 'tt9141401'
const RELAY = 'tt9141402'
const DISTANT = 'tt9141403'
const OTHER_GENRE = 'tt9141404'
const NO_VECTOR = 'tt9141405'
const OPPOSITE = 'tt9141406'

test('the plot alone can match a recent film in a Parecido and open it from a seed', async () => {
  const run = useEmbeddings()
  const recordings = join(run.vars.FILMES_GRAVACOES, 'catalogo')
  const titles = [
    [SIGNAL, 'Sinal Perdido', 'Action', 1500],
    [RELAY, 'Estação Remota', 'Action', 4000],
    [DISTANT, 'Órbita Distante', 'Action', 5000],
    [OTHER_GENRE, 'Nuvem de Outono', 'Drama', 3000],
    [NO_VECTOR, 'Sala Vazia', 'Action', 6000],
    [OPPOSITE, 'Direção Oposta', 'Action', 2000],
  ] as const
  for (const [id, title, genre, votes] of titles) {
    appendFileSync(
      join(recordings, 'title.basics.tsv'),
      `${id}\tmovie\t${title}\t${title}\t0\t2025\t\\N\t100\t${genre}\n`,
    )
    appendFileSync(
      join(recordings, 'title.ratings.tsv'),
      `${id}\t7.5\t${votes}\n`,
    )
  }
  await run.fixture.ok(update(), run.vars)
  await run.merge(MODEL, [
    ...fakeVectors(),
    { tconst: SIGNAL, text_hash: 'signal', vector: [0.9, 0, 0, 0.436] },
    { tconst: RELAY, text_hash: 'relay', vector: [0.8, 0, 0, 0.6] },
    { tconst: DISTANT, text_hash: 'distant', vector: [0.7, 0, 0, 0.714] },
    { tconst: OTHER_GENRE, text_hash: 'other', vector: [0.85, 0, 0, 0.527] },
    { tconst: OPPOSITE, text_hash: 'opposite', vector: [-0.9, 0, 0, 0.436] },
  ])
  await run.fixture.ok(rebuild, run.vars)

  const out = await engineRecommendation(
    run.fixture,
    { attendees: ['teo'], similar: [MATRIX], since: 2024, count: 5 },
    run.vars,
  )

  expect(out.films.map((film) => film.id)).toEqual([SIGNAL, RELAY])
  expect(out.films[0]).toMatchObject({ onlyGuesses: true })
  const line = out.films[0]?.filmLines.find((line) =>
    line.text.startsWith('parecido com'),
  )
  expect(line).toMatchObject({ text: 'parecido com Matrix', person: null })
  // The dequantized cosine is about 0.9, the genre Jaccard is 0.5, and the
  // missing genome gives the cosine weight 1.3. The bonus is about 0.261.
  expect(line?.contribution).toBeCloseTo(0.261, 2)

  const expanded = await run.fixture.ok(
    expandSeed({ attendees: ['teo'], filmId: MATRIX, shown: [] }),
    run.vars,
  )
  expect(expanded.map((tile) => tile.id)).toContain(SIGNAL)

  await run.fixture.ok(
    personRate({
      person: 'teo',
      ratings: [{ film: MATRIX, rating: 10 }],
      author: { name: 'Dono', email: 'dono@example.org' },
    }),
    run.vars,
  )
  const grid = await run.fixture.ok(seedGrid({ attendees: ['teo'] }), run.vars)
  expect(grid.tiles[1]).toMatchObject({
    id: SIGNAL,
    origin: 'similar',
    seedOf: MATRIX,
  })
})

test('a film that shares only cast with the reference keeps that cast when its plot matches', async () => {
  const run = useEmbeddings()
  const recordings = join(run.vars.FILMES_GRAVACOES, 'catalogo')
  appendFileSync(
    join(recordings, 'title.basics.tsv'),
    `${SIGNAL}\tmovie\tSinal Perdido\tSinal Perdido\t0\t2025\t\\N\t100\tAction\n`,
  )
  appendFileSync(
    join(recordings, 'title.ratings.tsv'),
    `${SIGNAL}\t7.5\t1500\n`,
  )
  // Keanu Reeves, Matrix's first credit, is one of Sinal Perdido's three.
  appendFileSync(
    join(recordings, 'title.principals.tsv'),
    `${SIGNAL}\t1\tnm0000206\tactor\t\\N\t["Kai"]\n`,
  )
  await run.fixture.ok(update(), run.vars)
  await run.merge(MODEL, [
    ...fakeVectors(),
    { tconst: SIGNAL, text_hash: 'signal', vector: [0.9, 0, 0, 0.436] },
  ])
  await run.fixture.ok(rebuild, run.vars)

  const out = await engineRecommendation(
    run.fixture,
    { attendees: ['teo'], similar: [MATRIX], since: 2024, count: 5 },
    run.vars,
  )

  const line = out.films
    .find((film) => film.id === SIGNAL)
    ?.filmLines.find((line) => line.text.startsWith('parecido com'))
  // The cosine of about 0.9 weighs 1.3, the genre Jaccard of 0.5 weighs 0.1
  // and one actor of three weighs 0.1: 0.3 × (1.17 + 0.05 + 0.033) / 1.5.
  // Losing the cast would count it as 0 and give about 0.244.
  expect(line?.contribution).toBeCloseTo(0.2505, 3)
})
