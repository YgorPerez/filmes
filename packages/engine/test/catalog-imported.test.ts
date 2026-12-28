import { appendFileSync, cpSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, test } from 'vite-plus/test'
import {
  browseCatalog,
  browseOptions,
  childBirthYearSet,
  consult,
  filmPage,
  importImdb,
  importLetterboxd,
  importTrakt,
  joinImported,
  makeEngine,
  pairTv,
  personImports,
  popularTags,
  previewImport,
  rebuild,
  recommend,
  searchCatalog,
  seedGrid,
  similarTitles,
  tvTitles,
} from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'
import { zipOf } from './imports/zip.ts'
import { OFFLINE, RECORDED, recordingsCopy } from './sources/support.ts'

// What an import names by its tconst joins the Catálogo under the vote floor
// (#4185), as a Lançamento does (ADR 0018). The titles are made up, and so
// are TMDB's answers, written over a copy of the recordings.

const OVA = 'tt9418601'
const SHOW = 'tt9418602'
const ADULT = 'tt9418603'
const FLAGGED = 'tt9418604'
const RATED = 'tt9418605'
const EPISODE = 'tt9418606'
const UNKNOWN = 'tt9418607'

const FILMS = {
  [OVA]: { id: 418601, title: 'Farol de Papel', original_title: '紙の灯台' },
  [ADULT]: { id: 418603, title: 'Proibido', adult: true },
  [FLAGGED]: { id: 418604, title: 'Também Proibido' },
  [RATED]: { id: 418605, title: 'Balão Azul', original_title: 'Balão Azul' },
}

/** The fixture with TMDB's answers of these titles. */
const useRecorded = () => {
  const fixture = useFixture()
  const dir = recordingsCopy(fixture)
  const write = (key: string, body: unknown) =>
    writeFileSync(join(dir, 'tmdb', `${key}.json`), JSON.stringify(body))
  for (const [tconst, film] of Object.entries(FILMS)) {
    write(`find-${tconst}-pt-BR`, {
      movie_results: [
        { release_date: '1998-07-01', poster_path: '/p.jpg', ...film },
      ],
    })
    write(`extras-${film.id}`, {
      keywords: { keywords: [] },
      release_dates: {
        results:
          tconst === RATED
            ? [
                {
                  iso_3166_1: 'BR',
                  release_dates: [
                    {
                      type: 3,
                      certification: '10',
                      release_date: '1998-07-01',
                    },
                  ],
                },
              ]
            : [],
      },
    })
  }
  write(`find-${SHOW}-pt-BR`, {
    movie_results: [],
    tv_results: [
      {
        id: 418602,
        name: 'Ruas de Vidro',
        original_name: 'Glass Streets',
        first_air_date: '2009-01-05',
      },
    ],
  })
  write(`find-${UNKNOWN}-pt-BR`, { movie_results: [], tv_results: [] })
  return { fixture, vars: { ...RECORDED, FILMES_GRAVACOES: dir } }
}

const AUTHOR = { name: 'Bruno', email: 'bruno@example.org' }

const ratings = (...ids: string[]) => {
  const type = (id: string) => (id === EPISODE ? 'TV Episode' : 'Video')
  return importImdb({
    person: 'bruno',
    original: 'ratings.csv',
    content: new TextEncoder().encode(
      `Const,Your Rating,Date Rated,Title,Title Type\n${ids
        .map((id) => `${id},8,2025-03-08,Título ${id},${type(id)}`)
        .join('\n')}\n`,
    ),
    author: AUTHOR,
  })
}

const rows = async (fixture: Fixture, sql: string) =>
  (await fixture.ok(consult(sql))).rows

const notas = (fixture: Fixture, id: string) =>
  rows(
    fixture,
    `SELECT nota FROM notas WHERE pessoa = 'bruno' AND filme_id = '${id}'`,
  )

/** The page, the search and her Nota of a title. */
const shown = async (
  fixture: Fixture,
  id: string,
  title: string,
  database = fixture.database,
) => {
  const page = await fixture.ok(filmPage({ id, viewer: 'bruno' }), {
    ...OFFLINE,
    FILMES_BANCO: database,
  })
  const found = await fixture.ok(searchCatalog({ query: title }), {
    FILMES_BANCO: database,
  })
  return {
    page: [page.kind, page.title, page.year, page.viewer?.rating?.value],
    search: [...found.films, ...found.shows].map((film) => film.id),
  }
}

describe('an imported title joins the Catálogo', () => {
  test('a film and a Série de TV have a page, are found and keep her Nota', async () => {
    const { fixture, vars } = useRecorded()

    const report = await fixture.ok(ratings(OVA, SHOW, UNKNOWN), vars)

    expect(report.outsideCatalog.map((row) => row.film)).toEqual([UNKNOWN])
    expect(await shown(fixture, OVA, 'farol de papel')).toEqual({
      page: ['film', 'Farol de Papel', 1998, 8],
      search: [OVA],
    })
    expect(await shown(fixture, SHOW, 'glass streets')).toEqual({
      page: ['show', 'Ruas de Vidro', 2009, 8],
      search: [SHOW],
    })
  })

  test('it is no Candidato until it passes the minimums', async () => {
    const { fixture, vars } = useRecorded()
    await fixture.ok(ratings(OVA), vars)
    const recommended = async () =>
      (
        await fixture.ok(recommend({ attendees: ['vera'], count: 1000 }))
      ).films.map((film) => film.id)

    expect(await recommended()).not.toContain(OVA)
    const db = new DatabaseSync(fixture.database)
    db.exec(
      `UPDATE filmes SET votos = 90000, nota_imdb = 8.4 WHERE id = '${OVA}'`,
    )
    db.close()
    expect(await recommended()).toContain(OVA)
  })

  test("an adult title is refused by TMDB's flag and by the IMDb's", async () => {
    const { fixture, vars } = useRecorded()
    const db = new DatabaseSync(fixture.database)
    db.exec(
      `INSERT INTO adultos VALUES ('a1', '${FLAGGED}', 'IMDb', '2026-11-20')`,
    )
    db.close()

    const report = await fixture.ok(ratings(ADULT, FLAGGED), vars)

    expect(report.outsideCatalog.map((row) => row.film)).toEqual([
      ADULT,
      FLAGGED,
    ])
    expect(
      await rows(
        fixture,
        `SELECT id FROM filmes WHERE id IN ('${ADULT}', '${FLAGGED}')`,
      ),
    ).toEqual([])
  })

  test('a title the IMDb calls adult after it joined leaves with the rebuild', async () => {
    const { fixture, vars } = useRecorded()
    await fixture.ok(ratings(OVA, RATED), vars)
    const catalog = join(fixture.root, 'catalog')
    cpSync(fixture.vars['FILMES_CATALOGO']!, catalog, { recursive: true })
    appendFileSync(join(catalog, 'adultos.csv'), `${OVA},IMDb,2026-11-20\n`)

    await fixture.ok(rebuild, { ...vars, FILMES_CATALOGO: catalog })

    expect(
      await rows(
        fixture,
        `SELECT id FROM filmes WHERE id IN ('${OVA}', '${RATED}')`,
      ),
    ).toEqual([[RATED]])
  })

  test("an Episódio of the IMDb's file is not asked for", async () => {
    const { fixture, vars } = useRecorded()

    const report = await fixture.ok(ratings(EPISODE), vars)

    expect(report.outsideCatalog.map((row) => row.film)).toEqual([EPISODE])
  })

  test('a rebuild keeps them and her Notas, with TMDB or without', async () => {
    const { fixture, vars } = useRecorded()
    await fixture.ok(ratings(OVA, SHOW), vars)

    for (const source of [vars, OFFLINE]) {
      // Build into a fresh file: Windows can still hold the previous SQLite WAL open.
      const database = join(
        fixture.root,
        source === vars ? 'online.sqlite' : 'offline.sqlite',
      )
      await fixture.ok(rebuild, { ...source, FILMES_BANCO: database })
      expect(
        await shown(fixture, OVA, 'farol de papel', database),
      ).toMatchObject({
        page: ['film', 'Farol de Papel', 1998, 8],
        search: [OVA],
      })
      expect(
        await shown(fixture, SHOW, 'glass streets', database),
      ).toMatchObject({
        page: ['show', 'Ruas de Vidro', 2009, 8],
        search: [SHOW],
      })
    }
  })

  test("a child's profile sees only the one with an age rating she may see", async () => {
    const { fixture, vars } = useRecorded()
    const owner = { owner: 'bruno' }
    const { deviceToken } = await fixture.ok(
      pairTv('casa-do-bruno'),
      undefined,
      owner,
    )
    await fixture.ok(
      childBirthYearSet({ person: 'teo', birthYear: 2013 }),
      undefined,
      owner,
    )
    await fixture.ok(ratings(OVA, SHOW, RATED), vars)

    const seen = (database = fixture.database) =>
      fixture.ok(tvTitles(deviceToken, 'teo', [OVA, SHOW, RATED]), {
        FILMES_BANCO: database,
      })
    expect(await seen()).toEqual([RATED])
    const database = join(fixture.root, 'offline.sqlite')
    await fixture.ok(rebuild, { ...OFFLINE, FILMES_BANCO: database })
    expect(await seen(database)).toEqual([RATED])
  })

  test('the preview of the file counts them and adds nothing', async () => {
    const { fixture, vars } = useRecorded()

    const preview = await fixture.ok(previewImport(ratings(OVA)), vars)

    expect(preview.outsideCatalog).toEqual([])
    expect(preview.newFacts.ratings).toBe(1)
    expect(
      await rows(fixture, `SELECT id FROM filmes WHERE id = '${OVA}'`),
    ).toEqual([])
    const found = await fixture.ok(browseCatalog({ q: 'farol de papel' }))
    expect(found.films).toEqual([])
  })
})

// Making again what the app keeps of the Catálogo stopped the site for minutes
// when 109 titles joined (#5179).
describe('what the app keeps of the Catálogo, when a title joins', () => {
  const LIKED = 'tt9000101'
  /** What it keeps of each kind, as a page reads it. */
  const readKept = async (engine: ReturnType<typeof makeEngine>) => {
    const outcomes = {
      tags: await engine.run(popularTags()),
      options: await engine.run(browseOptions),
      grid: await engine.run(seedGrid({ attendees: ['bruno', 'iara'] })),
      similar: await engine.run(similarTitles({ film: LIKED })),
    }
    for (const outcome of Object.values(outcomes))
      expect(outcome).toMatchObject({ exitCode: 0 })
    return outcomes
  }

  /** One engine for as long as `task` runs, as the app has. */
  const serving = async <A>(
    vars: Fixture['vars'],
    task: (
      engine: ReturnType<typeof makeEngine>,
      read: () => ReturnType<typeof readKept>,
    ) => Promise<A>,
  ) => {
    const engine = makeEngine(vars)
    try {
      return await task(engine, () => readKept(engine))
    } finally {
      await engine.dispose()
    }
  }

  const change = (fixture: Fixture, sql: string) => {
    const db = new DatabaseSync(fixture.database)
    db.exec(sql)
    db.close()
  }

  test('it is not made again, and is what a new start makes', async () => {
    const { fixture, vars: recorded } = useRecorded()
    const vars = { ...fixture.vars, ...recorded }
    await serving(vars, async (engine, read) => {
      const before = await read()
      expect(await engine.run(ratings(OVA, SHOW))).toMatchObject({
        exitCode: 0,
      })
      expect(await shown(fixture, OVA, 'farol de papel')).toMatchObject({
        search: [OVA],
      })
      expect(await serving(vars, (_, started) => started())).toEqual(before)

      // The same file without what they are made from: they are still there.
      change(
        fixture,
        `DELETE FROM posicoes_das_tags; DELETE FROM genoma_relevancias;
         DELETE FROM tags_do_modelo; DELETE FROM tags_movielens;
         DELETE FROM vizinhos; DELETE FROM idiomas_originais`,
      )
      expect(await engine.run(ratings(OVA, SHOW, RATED))).toMatchObject({
        exitCode: 0,
      })
      expect(await read()).toEqual(before)
      const remade = await serving(vars, (_, started) => started())
      expect(remade.tags).not.toEqual(before.tags)
      expect(remade.options).not.toEqual(before.options)
      expect(remade.grid).not.toEqual(before.grid)
      expect(remade.similar).not.toEqual(before.similar)
    })
  })

  test('a third title of a name ends its pair, and all of it is made again', async () => {
    const { fixture, vars: recorded } = useRecorded()
    const vars = { ...fixture.vars, ...recorded }
    // Two shows of the name, of the same source, studio and language, in years
    // that meet: the second is the first's other release.
    change(
      fixture,
      `INSERT INTO filmes (id, titulo, ano, ano_fim, votos, nota_imdb, kind, chave_titulo)
       VALUES ('tt9517901', 'Glass Streets', 2010, 2014, 90000, 8.6, 'show', 'glass streets'),
              ('tt9517902', 'Glass Streets', 2012, 2014, 90000, 8.6, 'show', 'glass streets');
       INSERT INTO generos_imdb (filme_id, ordem, genero)
       VALUES ('tt9517901', 1, 'Drama'), ('tt9517902', 1, 'Drama');
       INSERT INTO arestas (filme_id, predicado, entidade_id, fonte, data, fato_id)
       SELECT f.id, p.value, (SELECT min(id) FROM entidades), 'Wikidata', '2026-11-01', f.id || p.value
       FROM filmes f, json_each('["baseado_em","estudio","idioma"]') p
       WHERE f.chave_titulo = 'glass streets'`,
    )
    await serving(vars, async (engine, read) => {
      const before = await read()
      expect(await engine.run(ratings(SHOW))).toMatchObject({ exitCode: 0 })
      const after = await read()
      expect(after.options).not.toEqual(before.options)
      expect(after).toEqual(await serving(vars, (_, started) => started()))
    })
  })
})

describe('the other imports', () => {
  test('a Série de TV rated on Trakt joins with her Nota', async () => {
    const { fixture, vars } = useRecorded()
    const zip = zipOf([
      [
        'trakt-export/ratings-shows.json',
        JSON.stringify([
          {
            rated_at: '2025-02-03T19:00:00.000Z',
            rating: 9,
            type: 'show',
            show: { title: 'Glass Streets', ids: { trakt: 7, imdb: SHOW } },
          },
        ]),
      ],
    ])

    const report = await fixture.ok(
      importTrakt({
        person: 'bruno',
        original: 'trakt.zip',
        content: zip,
        author: AUTHOR,
      }),
      vars,
    )

    expect(report.shows).toEqual({ resolved: 1, unresolved: [] })
    expect(await notas(fixture, SHOW)).toEqual([[4.5]])
  })

  test('a Letterboxd film that only its title finds joins too', async () => {
    const { fixture, vars } = useRecorded()
    const db = new DatabaseSync(fixture.database)
    db.exec(
      `INSERT INTO slugs_letterboxd (slug, item, imdb, tmdb, ano)
       VALUES ('farol-de-papel', 'Q9418601', '${OVA}', '418601', 1998)`,
    )
    db.close()

    await fixture.ok(
      importLetterboxd({
        person: 'bruno',
        original: 'letterboxd.zip',
        content: zipOf([
          [
            'ratings.csv',
            'Date,Name,Year,Letterboxd URI,Rating\n2024-07-16,Farol de Papel,1998,https://boxd.it/9a7,4\n',
          ],
        ]),
        author: AUTHOR,
      }),
      vars,
    )

    expect(await shown(fixture, OVA, 'farol de papel')).toEqual({
      page: ['film', 'Farol de Papel', 1998, 8],
      search: [OVA],
    })
  })

  test('nothing joins a database from before every adult flag, until its rebuild', async () => {
    const { fixture, vars } = useRecorded()
    // As the migration leaves the database that is live (#4225).
    {
      using db = new DatabaseSync(fixture.database)
      db.exec('PRAGMA application_id = 0')
    }
    await fixture.ok(ratings(OVA), vars)
    expect(await fixture.ok(joinImported, vars)).toBe(0)
    const joined = () =>
      rows(fixture, `SELECT id FROM filmes WHERE id = '${OVA}'`)
    expect(await joined()).toEqual([])

    await fixture.ok(rebuild, vars)

    expect(await fixture.ok(joinImported, vars)).toBe(1)
    expect(await joined()).toEqual([[OVA]])
  })

  test('the daily pass brings what an earlier import left out', async () => {
    const { fixture, vars } = useRecorded()
    await fixture.ok(ratings(OVA, SHOW, UNKNOWN), OFFLINE)
    const leftOut = async () =>
      (await fixture.ok(personImports('bruno'))).leftOut.imdb.map((f) => f.id)
    expect(await leftOut()).toEqual([OVA, SHOW, UNKNOWN])

    expect(await fixture.ok(joinImported, vars)).toBe(2)

    expect(await leftOut()).toEqual([UNKNOWN])
    expect(await notas(fixture, OVA)).toEqual([[4]])
    expect(await fixture.ok(joinImported, vars)).toBe(0)
  })
})
