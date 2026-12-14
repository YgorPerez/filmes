// `avaliar` (#103): the offline cut, the online measures, the weights grid
// and the report.
import {
  cpSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
  appendFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { parse } from 'yaml'
import { describe, expect, test } from 'vite-plus/test'
import {
  evaluate,
  evaluationsFolder,
  importImdb,
  importLetterboxd,
  importSimkl,
  openSessions,
  progressTo,
  rebuild,
  recommendSession,
  recordFeedback,
  update,
  type Evaluation,
  type EvaluationProgress,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'

const reports = (fixture: Fixture) => ({
  FILMES_AVALIACOES: join(fixture.root, 'avaliacoes'),
})

/** The result as an edge prints it. */
const evaluated = async (
  fixture: Fixture,
  vars: Record<string, string | undefined> = {},
  grid = false,
): Promise<Evaluation> =>
  JSON.parse(
    JSON.stringify(
      await fixture.ok(evaluate({ grid }), { ...reports(fixture), ...vars }),
    ),
  ) as Evaluation

describe('avaliar', () => {
  test('writes the results without opening a Session', async () => {
    const fixture = useFixture()
    const before = await fixture.ok(openSessions)
    const events: EvaluationProgress[] = []
    const result = await fixture.ok(
      evaluate({ onProgress: progressTo((event) => void events.push(event)) }),
      reports(fixture),
    )

    expect(await fixture.ok(openSessions)).toEqual(before)
    expect(result.offline.people.people).toBe(4)
    expect(result.offline.people.heldOut4Plus).toBe(5)
    expect(result.offline.movielens.people).toBe(0)
    expect(result.online.sessions).toBe(0)
    expect(result.priority).toBe('offline')
    expect(result.file).toBe(join(fixture.root, 'avaliacoes', '2026-11-20.md'))
    const text = readFileSync(result.file, 'utf8')
    for (const part of [
      'Recall@50',
      'Cobertura',
      'Pesos',
      'Versões dos dados',
      'notas.csv',
    ])
      expect(text).toContain(part)
    expect(result.warnings).toEqual([
      'A amostra offline do MovieLens exige ml-32m/ratings.csv e ml-32m/links.csv no Catálogo.',
    ])
    // Progress goes from 0 to 100, in order, with Python's messages.
    expect(events[0]).toEqual({
      progress: 0,
      total: 100,
      message: 'Lendo o Feedback e os diários',
    })
    expect(events.at(-1)).toEqual({
      progress: 100,
      total: 100,
      message: 'Relatório gravado',
    })
    const values = events.map((e) => e.progress)
    expect([...values].sort((a, b) => a - b)).toEqual(values)
  })
})

describe('avaliar', () => {
  test('says where the reports go, or that nothing says so', async () => {
    const fixture = useFixture()
    expect(await fixture.ok(evaluationsFolder, reports(fixture))).toBe(
      join(fixture.root, 'avaliacoes'),
    )
    const unset = await fixture.run(evaluationsFolder)
    expect(unset).toMatchObject({
      exitCode: 1,
      output: { error: { code: 'missing_config' } },
    })
    expect(unset.exitCode === 1 && unset.output.error.message).toContain(
      'FILMES_AVALIACOES',
    )
  })
})

describe('avaliar', () => {
  test(
    'uses only the ten latest Sessions with Feedback',
    { timeout: 60_000 },
    async () => {
      const fixture = useFixture()
      const old = await fixture.ok(recommendSession({ attendees: ['dono'] }))
      await fixture.ok(
        recordFeedback({
          session: old.session.id,
          film: old.films[0]!.id,
          ratings: ['dono=0.5'],
        }),
      )
      for (let day = 21; day <= 30; day++) {
        const today = { FILMES_HOJE: `2026-11-${day}` }
        const session = await fixture.ok(
          recommendSession({ attendees: ['dono'], count: 6 }),
          today,
        )
        const id = session.session.id
        if (day === 21)
          await fixture.ok(recordFeedback({ session: id, film: null }), today)
        else
          await fixture.ok(
            recordFeedback({
              session: id,
              film: session.films[day === 22 ? 5 : 0]!.id,
              ratings: ['dono=5'],
            }),
            today,
          )
      }
      const last = { FILMES_HOJE: '2026-11-30' }
      await fixture.ok(recommendSession({ attendees: ['dono'] }), last)
      const result = await evaluated(fixture, last)
      expect(result.priority).toBe('online')
      // "Não vimos nada" counts in the window of 10, not in the rate's
      // denominator.
      expect(result.online).toEqual({
        sessions: 10,
        withFilm: 9,
        chosenTop5: 8,
        rateTop5: 8 / 9,
        reactions: 9,
        meanReaction: 1.0,
        // Alone, there is no group to disagree (#171).
        satisfaction: {
          people: { bruno: { sessions: 9, satisfaction: 1 } },
          groupSessions: 0,
          minimum: null,
          disagreement: null,
        },
      })
    },
  )
})

const neighbourhoodCatalog = (fixture: Fixture) => {
  const catalog = join(fixture.root, 'catalogo')
  cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
  rmSync(join(catalog, 'genoma.csv'))
  for (let i = 0; i < 55; i++)
    // Rating 9: the IMDb rating bonus (#56) keeps them ahead of As Horas
    // Lentas (7.4).
    appendFileSync(
      join(catalog, 'filmes.csv'),
      `tt927${String(i).padStart(4, '0')},Filme popular ${i},2020,90,999999,9.0,film,\n`,
    )
  const ml = join(catalog, 'ml-32m')
  mkdirSync(ml)
  writeFileSync(
    join(ml, 'links.csv'),
    'movieId,imdbId,tmdbId\n' +
      [1, 2, 3, 4, 5, 6]
        .map((i) => `${i},90010${String(i).padStart(2, '0')},${i}\n`)
        .join(''),
  )
  // Of the 60 users outside the sample, 30 gave 4+ to films 1 and 3, and
  // 30 gave both a 2: film 3's base rate is half, so its lift from film 1
  // is 2 (#519). Film 2 enters the top 50 if the held-out ratings leak
  // into the neighbours.
  const users = Array.from({ length: 1060 }, (_, i) => i + 1)
  const training = new Set([
    1, 9, 19, 30, 37, 40, 47, 73, 84, 89, 137, 141, 175, 196, 197, 201, 206,
    222, 243, 251, 273, 279, 305, 321, 323, 342, 382, 383, 416, 423, 431, 460,
    468, 512, 513, 519, 545, 565, 570, 585, 590, 632, 665, 690, 720, 734, 750,
    756, 770, 789, 814, 870, 929, 939, 946, 955, 975, 1011, 1038, 1041,
  ])
  const lines = ['userId,movieId,rating,timestamp']
  let outside = 0
  for (const user of users) {
    const low = training.has(user) && outside++ % 2 === 1
    lines.push(`${user},1,${low ? 2 : 5},1700000000`)
    if (!training.has(user)) {
      for (const film of [4, 5, 6]) lines.push(`${user},${film},2,1700000000`)
      lines.push(`${user},2,5,1700000001`)
    }
    lines.push(`${user},3,${low ? 2 : 5},1700000002`)
  }
  writeFileSync(join(ml, 'ratings.csv'), lines.join('\n') + '\n')
  return catalog
}

describe('avaliar', () => {
  test('leaves the sampled users out of the neighbourhood', async () => {
    const fixture = useFixture()
    const catalog = neighbourhoodCatalog(fixture)
    await fixture.ok(rebuild, { FILMES_CATALOGO: catalog })

    const result = await evaluated(fixture, { FILMES_CATALOGO: catalog })
    const sample = result.offline.movielens
    expect(sample.people).toBe(1000)
    expect(sample.retrieved).toBe(1000)
    expect(sample.heldOut4Plus).toBe(2000)
    // Her training films are Já vistos: with that Fact they sort ahead of
    // the popular films, and its strong "já viu" counts as backed.
    expect(sample.coverageTop5).toBe(0.8)
    expect(sample.recall50).toBe(0.5)
    expect(result.versions).toHaveProperty(['ml-32m/ratings.csv'])
    expect(result.movielensSample).toEqual({ seed: 27, users: 1000 })
    expect(result.warnings).toEqual([])
  })
})

describe('avaliar', () => {
  test('a held-out film is not a Já visto before the cut', async () => {
    const fixture = useFixture()
    const catalog = join(fixture.root, 'catalogo')
    cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
    for (let i = 0; i < 55; i++)
      appendFileSync(
        join(catalog, 'filmes.csv'),
        `tt928${String(i).padStart(4, '0')},Filme popular ${i},2020,90,999999,9.0,film,\n`,
      )
    await fixture.ok(rebuild, { FILMES_CATALOGO: catalog })

    const { people } = (await evaluated(fixture, { FILMES_CATALOGO: catalog }))
      .offline
    // Bruno's two held-out 4+ films have Evidence from his earlier Notas.
    // Iara's, Quim's and Rosa's have nothing before their cuts: only
    // guesses, behind the 55 popular ones. Their own later Notas, read as
    // a Já visto, would give each a Fact and lift it into the top 50.
    expect([people.retrieved, people.heldOut4Plus]).toEqual([2, 5])
  })
})

describe('avaliar', () => {
  test('measures a Pessoa whose Notas came from an IMDb CSV (#285)', async () => {
    const fixture = useFixture()
    await fixture.ok(
      importImdb({
        person: 'vera',
        original: 'ratings.csv',
        content: readFileSync(join(ROOT, 'tests/fixture/imdb/vera.csv')),
        author: { name: 'Dono', email: 'dono@example.org' },
      }),
    )

    // The fixture's four, and Vera, cut in her rating dates.
    expect((await evaluated(fixture)).offline.people.people).toBe(5)
  })
})

describe('avaliar', () => {
  test('measures a Pessoa whose Notas came from a Simkl backup (#299)', async () => {
    const fixture = useFixture()
    await fixture.ok(
      importSimkl({
        person: 'vera',
        original: 'SimklBackup.json',
        content: readFileSync(
          join(ROOT, 'tests/fixture/simkl/SimklBackup.json'),
        ),
        author: { name: 'Dono', email: 'dono@example.org' },
      }),
    )

    // The fixture's four, and Vera, cut in her rating dates.
    expect((await evaluated(fixture)).offline.people.people).toBe(5)
  })
})

describe('avaliar', () => {
  test('uses the diary dates when the export has loose ratings', async () => {
    const fixture = useFixture()
    const olga = join(ROOT, 'tests/fixture/letterboxd/olga')
    const content = zipOf(
      ['ratings.csv', 'diary.csv', 'watched.csv'].map(
        (name) => [name, readFileSync(join(olga, name))] as const,
      ),
    )
    await fixture.ok(
      importLetterboxd({
        person: 'teo',
        original: 'letterboxd.zip',
        content,
        author: { name: 'Dono', email: 'dono@example.org' },
      }),
    )

    const result = (await evaluated(fixture)).offline.people
    // The latest loose rating got 5. In the diary the latest is Maré Baixa,
    // which got 2 and counts only in the coverage.
    expect(result.people).toBe(5)
    expect(result.filmsTop5).toBe(25)
    expect(result.heldOut4Plus).toBe(5)
  })

  test('the report keeps the manifest of the pinned Catalog', async () => {
    const fixture = useFixture()
    const vars = {
      FILMES_CATALOGO: join(fixture.root, 'catalogo'),
      FILMES_VERSOES: join(fixture.root, 'catalog-versions.json'),
    }
    const pinned = await fixture.ok(update(), {
      ...vars,
      FILMES_GRAVACOES: join(ROOT, 'tests/fixture/gravacoes'),
    })
    await fixture.ok(rebuild, vars)

    const result = await evaluated(fixture, vars)

    const manifest = result.versions['manifest'] as { dumps: unknown }
    expect(manifest.dumps).toEqual(JSON.parse(JSON.stringify(pinned.dumps)))
    expect(readFileSync(result.file, 'utf8')).toContain(
      pinned.dumps['title.basics.tsv.gz']!.sha256,
    )
  })
})

describe('avaliar', () => {
  test('a missing MovieLens file is invalid data; no report folder is missing_config', async () => {
    const fixture = useFixture()
    const catalog = join(fixture.root, 'catalogo')
    cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
    mkdirSync(join(catalog, 'ml-32m'))
    writeFileSync(
      join(catalog, 'ml-32m', 'links.csv'),
      'movieId,imdbId,tmdbId\n',
    )
    const halfDump = await fixture.run(evaluate(), {
      ...reports(fixture),
      FILMES_CATALOGO: catalog,
    })
    expect(halfDump).toEqual({
      exitCode: 1,
      output: {
        error: {
          code: 'invalid_data',
          message: `${join(catalog, 'ml-32m')}: são necessários ratings.csv e links.csv para avaliar o MovieLens`,
        },
      },
    })
    const noFolder = await fixture.run(evaluate(), {
      FILMES_AVALIACOES: undefined,
    })
    expect(noFolder.exitCode).toBe(1)
    expect(noFolder.output).toMatchObject({ error: { code: 'missing_config' } })
  })
})

/** The grid tries three values per weight and keeps the config. */
const expectGridShape = (grid: NonNullable<Evaluation['grid']>) => {
  const values = grid.values as Record<string, Record<string, unknown[]>>
  // 27 sets of multipliers; the eight path weights vary one at a time (1
  // current set + 8 × 2 variations); the cut's N (3, 8 and 10 besides 5) and
  // the Decaimento's half-life (2.5, 10 and 20 years besides 5) vary alone,
  // with the rest as the config has it.
  expect(Object.keys(values['path.weight']!).sort()).toEqual([
    'cast',
    'cinematography',
    'creator',
    'director',
    'genre',
    'producer',
    'series',
    'writer',
  ])
  expect(grid.combinations).toBe(27 * 17 + 3 + 3)
  for (const section of ['path.weight', 'strength.multiplier'])
    for (const tried of Object.values(values[section]!))
      expect(tried).toHaveLength(3)
  expect(values['utility']).toEqual({ decay: [0.5, 0.7, 0.8, 0.9] })
  expect(values['rating_decay']).toEqual({
    halfLifeYears: [2.5, 5, 10, 20],
  })
  const best = grid.best as Array<{
    weights: Record<string, Record<string, number>>
  }>
  expect(best).toHaveLength(3)
  expect(best[0]).toMatchObject({ coverageTop5: 0.7 })
  for (const entry of best) {
    expect(entry.weights['utility']).toHaveProperty('decay')
    expect(entry.weights['rating_decay']).toHaveProperty('halfLifeYears')
  }
}

/** The report's YAML blocks, parsed, and the text around them. */
const splitReport = (text: string) => {
  const blocks: unknown[] = []
  const prose = text.replace(/```yaml\n([\s\S]*?)```/g, (_, yaml: string) => {
    blocks.push(parse(yaml, { version: '1.1' }))
    return '```yaml\n<bloco>\n```'
  })
  return { prose, blocks }
}

describe('avaliar', () => {
  /** The result without the report's path, and the report split. */
  const evaluatedWithReport = async (fixture: Fixture, grid: boolean) => {
    const { file, ...result } = await evaluated(fixture, {}, grid)
    return { result, report: splitReport(readFileSync(file, 'utf8')) }
  }

  test('gives the active weights in the report', async () => {
    const fixture = useFixture()
    const { result, report } = await evaluatedWithReport(fixture, false)

    expect(result).toMatchObject({
      date: '2026-11-20',
      priority: 'offline',
      movielensSample: { seed: 27, users: 0 },
    })
    expect(report.prose).toContain('# Avaliação de 2026-11-20')
    expect(report.blocks[0]).toEqual(result.weights)
  })

  // The grid ranks every Pessoa for each of its 465 weight sets: the file
  // runs it once, and this test checks both the report and how the
  // grid is made.
  test(
    'the grid gives the best weights and report',
    { timeout: 600_000 },
    async () => {
      const fixture = useFixture()
      const weights = join(fixture.config, 'weights.toml')
      const before = readFileSync(weights)
      const { result, report } = await evaluatedWithReport(fixture, true)

      expect(report.blocks[2]).toEqual(result.grid!.best)
      expectGridShape(result.grid!)
      expect(readFileSync(weights)).toEqual(before)
      expect(await fixture.ok(openSessions)).toEqual({ sessions: [] })
      expect(report.prose).toContain('## Grade de pesos')
    },
  )
})
