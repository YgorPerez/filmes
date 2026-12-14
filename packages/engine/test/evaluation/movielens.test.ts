import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  dumpReportYaml,
  evaluate,
  importTrakt,
  rebuild,
  type Vars,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'

/** Fixture films, so the sample's training reaches real Candidates. */
const FILMS = ['9000101', '9000102', '9000103', '9000104', '9000105', '9000106']

/** A Catalog copy with `ml-32m/` holding `files`. */
const catalogWith = (
  fixture: Fixture,
  files: Record<string, string>,
): string => {
  const catalog = join(fixture.root, 'catalogo')
  cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
  mkdirSync(join(catalog, 'ml-32m'), { recursive: true })
  for (const [name, text] of Object.entries(files))
    writeFileSync(join(catalog, 'ml-32m', name), text)
  return catalog
}

const evaluateOutcome = async (fixture: Fixture, vars: Vars) => {
  return fixture.run(evaluate(), {
    ...vars,
    FILMES_AVALIACOES: join(fixture.root, 'avaliacoes'),
  })
}

const ratings = (rows: string[], header = 'userId,movieId,rating,timestamp') =>
  [header, ...rows].join('\n') + '\n'

const links =
  '﻿movieId,imdbId,tmdbId\r\n' +
  FILMS.map((f, i) => `${i + 1},${f},${i}\r\n`).join('') +
  '7,,7\r\n'

/** 1,100 users, so 100 stay out of the sample and feed the neighbours. */
const manyRatings = (mappedUsers = 1100) => {
  const rows: string[] = []
  for (let user = 1; user <= mappedUsers; user++)
    for (let film = 1; film <= 6; film++)
      if ((user + film) % 3 !== 0)
        rows.push(
          `${user},${film},${((user * film) % 5) + 1}${film % 2 ? '.5' : ''},${1_600_000_000 + user * 1000 + film * 7}`,
        )
  // Keep the draw fixed. Users beyond the test population only rated
  // movie 7, which has no IMDb id and cannot enter the evaluation.
  for (let user = mappedUsers + 1; user <= 1100; user++)
    rows.push(`${user},7,3,1600000000`)
  // A repeated rating: the later one wins, an earlier one is ignored.
  rows.push('5,1,1,1600005000', '5,1,5,1500000000')
  return ratings(rows)
}

// Only user 1 belongs to the holdout, so only her tag is excluded.
const TAGS =
  'userId,movieId,tag,timestamp\n' +
  '1,1,"funny, dark",1\n' +
  '5,1,"says ""hi""",1\n' +
  '27,2,"two\nlines",1\n' +
  '33,3,"after"quote,1\n' +
  '43,3,  Slow  ,1\n' +
  '57,3,slow,1\n' +
  '65,9,unmapped,1\n' +
  '71,4,,1\n' +
  '76,3,SLOW,1\n'

describe('avaliar on MovieLens files', () => {
  test('a messy CSV with tags evaluates all sampled users', async () => {
    const fixture = useFixture()
    const catalog = catalogWith(fixture, {
      'links.csv': links,
      'ratings.csv': manyRatings(),
      'tags.csv': TAGS,
    })
    const engine = await evaluateOutcome(fixture, {
      FILMES_CATALOGO: catalog,
    })
    expect(engine).toMatchObject({
      exitCode: 0,
      output: {
        movielensSample: { seed: 27, users: 1000 },
        offline: { movielens: { people: 1000, retrieved: 0, recall50: 0 } },
      },
    })
  })

  test('a small sample warns that MovieLens had few users', async () => {
    const fixture = useFixture()
    const rows = [
      '1,1,5,100',
      '1,2,4,200',
      '1,3,2,300',
      '2,1,5,100',
      '2,2,"4.5",200',
      '3,1,5,100',
    ]
    // A last line with no line break, inside quotes: not strict, it stays.
    const catalog = catalogWith(fixture, {
      'links.csv': links,
      'ratings.csv': ratings(rows) + '4,4,5,"400',
    })
    const engine = await evaluateOutcome(fixture, {
      FILMES_CATALOGO: catalog,
    })
    expect(engine).toMatchObject({
      exitCode: 0,
      output: {
        movielensSample: { seed: 27, users: 4 },
        offline: {
          movielens: { people: 2, heldOut4Plus: 1, retrieved: 1, recall50: 1 },
        },
      },
    })
    expect(engine.output).toMatchObject({
      warnings: expect.arrayContaining([
        expect.stringMatching(/^O MovieLens tinha só 4 usuários/),
      ]),
    })
  })
})

describe('avaliar on MovieLens files', () => {
  test.each([
    ['only links.csv', { 'links.csv': links }],
    ['a short row', { 'links.csv': links, 'ratings.csv': ratings(['1,1,5']) }],
    [
      'a blank row',
      { 'links.csv': links, 'ratings.csv': ratings(['1,1,5,1', '']) },
    ],
    [
      'a user that is not an int',
      { 'links.csv': links, 'ratings.csv': ratings(['x,1,5,1']) },
    ],
    [
      'a rating that is not a float',
      { 'links.csv': links, 'ratings.csv': ratings(['1,1,cinco,1']) },
    ],
    [
      'an instant that is not an int',
      { 'links.csv': links, 'ratings.csv': ratings(['1,1,5,1.5']) },
    ],
    [
      'a movieId that is not an int',
      { 'links.csv': 'movieId,imdbId\nx,1\n', 'ratings.csv': ratings([]) },
    ],
    [
      'a missing column',
      {
        'links.csv': links,
        'ratings.csv': ratings(['1,1,1'], 'userId,movieId,timestamp'),
      },
    ],
    [
      'a tag user that is not an int',
      {
        'links.csv': links,
        'ratings.csv': manyRatings(),
        'tags.csv': 'userId,movieId,tag\nx,1,a\n',
      },
    ],
  ])('%s is refused', async (_, files) => {
    const fixture = useFixture()
    const catalog = catalogWith(fixture, files)
    const engine = await evaluateOutcome(fixture, {
      FILMES_CATALOGO: catalog,
    })
    expect(engine).toMatchObject({
      exitCode: 1,
      output: { error: { code: 'invalid_data' } },
    })
  })
})

describe('avaliar on MovieLens files', () => {
  test('a manifest without the MovieLens dump is invalid_versions', async () => {
    const fixture = useFixture()
    const catalog = catalogWith(fixture, {
      'links.csv': links,
      'ratings.csv': manyRatings(),
    })
    const manifest = join(fixture.root, 'versoes.json')
    writeFileSync(manifest, JSON.stringify({ dumps: {} }))
    const engine = await evaluateOutcome(fixture, {
      FILMES_CATALOGO: catalog,
      FILMES_VERSOES: manifest,
    })
    expect(engine.output).toMatchObject({
      error: { code: 'invalid_versions' },
    })
    const missing = await fixture.run(evaluate(), {
      FILMES_CATALOGO: catalog,
      FILMES_VERSOES: join(fixture.root, 'none.json'),
      FILMES_AVALIACOES: join(fixture.root, 'avaliacoes'),
    })
    expect(missing.output).toEqual({
      error: {
        code: 'invalid_versions',
        message: `${join(fixture.root, 'none.json')}: sem fonte e data de ml-32m.zip ([Errno 2] No such file or directory: '${join(fixture.root, 'none.json')}')`,
      },
    })
  })
})

/** The users' ratings of `manyRatings`, as the taste neighbours' sample
 * of the Catalog (capped at 5), with k = 3 and 1 film shared. */
const sampleOf = async (fixture: Fixture, users: readonly number[]) => {
  const catalog = catalogWith(fixture, {
    'links.csv': links,
    'ratings.csv': manyRatings(100),
  })
  const rows = users.flatMap((user) =>
    FILMS.flatMap((film, i) =>
      (user + i + 1) % 3 === 0
        ? []
        : [
            `${user},tt${film},${Math.min(5, ((user * (i + 1)) % 5) + 1 + ((i + 1) % 2 ? 0.5 : 0))}`,
          ],
    ),
  )
  writeFileSync(
    join(catalog, 'notas_gosto_movielens.csv'),
    ['usuario,filme_id,nota', ...rows].join('\n') + '\n',
  )
  const weights = join(fixture.root, 'weights-test.toml')
  writeFileSync(
    weights,
    readFileSync(join(ROOT, 'config/weights.toml'), 'utf8').replace(
      'k = 50\nmin_shared = 10',
      'k = 3\nmin_shared = 1',
    ),
  )
  const vars = { FILMES_CATALOGO: catalog, FILMES_PESOS: weights }
  await fixture.ok(rebuild, vars)
  const result = await fixture.ok(evaluate(), {
    ...vars,
    FILMES_AVALIACOES: join(fixture.root, 'avaliacoes'),
  })
  return result.offline.movielens.predictedRatingError
}

/** Users 1 to 100 outside the seed-27 sample of 1,100. */
const OUTSIDE = [5, 27, 33, 43, 57, 65, 71, 76]

describe('the taste neighbours of the sample (#174)', () => {
  test('users outside the sample predict the sampled ones', async () => {
    const error = await sampleOf(useFixture(), OUTSIDE)
    expect(error.films).toBeGreaterThan(0)
    // The confidence beside what it promises, and the safe order beside
    // the prediction's (#1702): shares of the held-out films and pairs.
    const { confidence } = error
    expect(confidence?.mean).toBeGreaterThan(0)
    expect(confidence?.mean).toBeLessThanOrEqual(1)
    expect(confidence?.withinMargin).toBeGreaterThanOrEqual(0)
    expect(confidence?.withinMargin).toBeLessThanOrEqual(1)
    for (const share of Object.values(confidence?.pairsInOrder ?? {}))
      expect(share ?? 0).toSatisfy((s: number) => s >= 0 && s <= 1)
  })

  test('a sampled user is never a neighbour, not even his own', async () => {
    const sampled = Array.from({ length: 100 }, (_, i) => i + 1).filter(
      (user) => !OUTSIDE.includes(user),
    )
    expect(await sampleOf(useFixture(), sampled)).toEqual({
      films: 0,
      meanAbsoluteError: null,
      rawMeanAbsoluteError: null,
    })
  })
})

describe('the diaries', () => {
  test('a Trakt history dates the cut', async () => {
    const fixture = useFixture()
    const trakt = join(ROOT, 'tests/fixture/trakt')
    await fixture.ok(
      importTrakt({
        person: 'teo',
        original: 'trakt.zip',
        content: zipOf(
          ['ratings-movies.json', 'watched-history-1.json'].map(
            (name) =>
              [
                `trakt-export/${name}`,
                readFileSync(join(trakt, name)),
              ] as const,
          ),
        ),
        author: { name: 'Dono', email: 'dono@example.org' },
      }),
    )
    const engine = await evaluateOutcome(fixture, {})
    expect(engine).toMatchObject({
      exitCode: 0,
      output: {
        movielensSample: { seed: 27, users: 0 },
        offline: {
          people: { people: 4, heldOut4Plus: 5, retrieved: 4, recall50: 0.8 },
        },
      },
    })
  })

  test('without a data folder the Letterboxd diaries are skipped', async () => {
    const fixture = useFixture()
    const withData = await fixture.ok(evaluate(), {
      FILMES_AVALIACOES: join(fixture.root, 'a'),
    })
    const without = await fixture.ok(evaluate(), {
      FILMES_AVALIACOES: join(fixture.root, 'b'),
      FILMES_DADOS: undefined,
    })
    expect(without.offline).toEqual(withData.offline)
  })
})

describe('the report YAML, edges', () => {
  test('an empty mapping, a list and a scalar at the top', () => {
    expect(dumpReportYaml({})).toBe('{}\n')
    expect(dumpReportYaml([])).toBe('[]\n')
    expect(dumpReportYaml('x')).toBe('x\n...\n')
    expect(dumpReportYaml(null)).toBe('null\n...\n')
    expect(
      dumpReportYaml({ a: Number.NaN, b: Infinity, c: -Infinity, d: 1e-5 }),
    ).toBe('a: .nan\nb: .inf\nc: -.inf\nd: 1.0e-05\n')
  })

  test('a key PyYAML would not keep simple, or a line break, is refused', () => {
    expect(() => dumpReportYaml({ e: 'a\nb' })).toThrow(RangeError)
    expect(() => dumpReportYaml({ '': 1 })).toThrow(RangeError)
    expect(() => dumpReportYaml({ ['k'.repeat(128)]: 1 })).toThrow(RangeError)
  })
})
