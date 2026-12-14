import {
  existsSync,
  readFileSync,
  mkdirSync,
  mkdtempSync,
  writeFileSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  importLetterboxd,
  importTrakt,
  LETTERBOXD_RSS_KIND,
  personCreate,
  personImports,
  personSeen,
  personView,
  readTraktExport,
  reloadLetterboxd,
  reloadTrakt,
  removeImport,
  resolvePerson,
  Sqlite,
  storeImport,
  TRAKT_ATTRIBUTION,
  type Vars,
  markEpisodes,
  progress,
  makeEngine,
  recommendSession,
  syncTrakt,
  TRAKT_REVOKED,
  type Engine,
  type TraktConnection,
  history as readHistory,
  traktWatchEdit,
  traktWatchRemove,
  type HistoryItem,
  type Outcome,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'
import { RECORDINGS } from '../sources/support.ts'
import { zipOf, type Member } from './zip.ts'
import { tmpdir } from 'node:os'
const TRAKT = join(ROOT, 'tests/fixture/trakt')

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

const VILA = 'tt9050701'

const VALE = 'tt9050702'

const query = (fixture: Fixture, sql: string) =>
  fixture.ok(
    Effect.gen(function* () {
      const rows = yield* (yield* Sqlite).read((db) => db.all(sql))
      return rows.map((row) => Object.values(row))
    }),
  )

const showNotas = (fixture: Fixture) =>
  query(
    fixture,
    `SELECT filme_id, nota, data, fonte, substr(fato_id, 1, instr(fato_id, ':')) FROM notas
     WHERE pessoa = 'teo' AND filme_id LIKE 'tt90507%' ORDER BY filme_id`,
  )

const history = (fixture: Fixture) =>
  query(
    fixture,
    `SELECT episodio_id, data, fonte, nota FROM episodios_vistos
     WHERE pessoa = 'teo' ORDER BY episodio_id`,
  )

// Trakt

// The Trakt import and removing an import (ticket #101), the Vitest twins
// of tests/test_trakt.py and tests/test_importar_remover.py. Teo's export
// comes from tests/fixture/trakt/. Where Python rebuilt the database, these
// reload the imports' Fatos (`reloadLetterboxd` then `reloadTrakt`, the
// loading steps of a rebuild). The RSS import is #100's: here Olga's feed
// is stored from the recording and loaded by her ZIP import.

const OLGA = join(ROOT, 'tests/fixture/letterboxd/olga')

const TMDB_ON: Vars = {
  FILMES_TMDB_CHAVE: 'chave-de-teste',
  FILMES_GRAVACOES: RECORDINGS,
}

const fixtureFile = (name: string) => readFileSync(join(TRAKT, name))

/** Teo's export, the files in a `trakt-export/` folder, as Trakt sends it. */
const traktZip = (
  names = ['ratings-movies.json', 'watched-history-1.json'],
  extra: Member[] = [],
) =>
  zipOf([
    ...names.map(
      (name) => [`trakt-export/${name}`, fixtureFile(name)] as const,
    ),
    ...extra,
  ])

const importZip = (
  content: Uint8Array,
  person = 'teo',
  original = 'trakt.zip',
) => importTrakt({ person, original, content, author: AUTHOR })

const traktQuery = (fixture: Fixture, sql: string, vars: Vars = {}) =>
  fixture.ok(
    Effect.gen(function* () {
      const rows = yield* (yield* Sqlite).read((db) => db.all(sql))
      return rows.map((row) => Object.values(row))
    }),
    vars,
  )

const rebuild = (fixture: Fixture) =>
  fixture.ok(Effect.andThen(reloadLetterboxd, reloadTrakt), {
    FILMES_TMDB_CHAVE: undefined,
  })

const overlappingLetterboxdRatings = () =>
  zipOf([
    [
      'ratings.csv',
      'Date,Name,Year,Letterboxd URI,Rating\n' +
        '2025-02-04,O Farol de Areia,2012,https://boxd.it/9a1,2\n' +
        '2025-04-02,Maré Baixa,2015,https://boxd.it/9a2,5\n',
    ],
  ])

describe('importTrakt', () => {
  test('the UTC day and the full precision of a Trakt rating survive reload', async () => {
    const fixture = useFixture()
    const zip = traktZip(
      [],
      [
        {
          name: 'ratings-movies.json',
          content: fixtureFile('ratings-movies.json')
            .toString()
            .replace(
              '2025-02-05T14:00:00.000Z',
              '2025-02-05T22:30:00.123456-03:00',
            ),
        },
      ],
    )
    await fixture.ok(importZip(zip))
    const rating = () =>
      traktQuery(
        fixture,
        "SELECT data, fato_id FROM notas WHERE pessoa = 'teo' AND filme_id = 'tt9000101'",
      )
    const expected = [['2025-02-06', 'trakt:88ffa75e64a9']]
    expect(await rating()).toEqual(expected)
    await rebuild(fixture)
    expect(await rating()).toEqual(expected)
  })
})

describe('importTrakt', () => {
  test('imports the Notas and the history of Trakt', async () => {
    const fixture = useFixture()
    const zip = traktZip()
    const report = await fixture.ok(importZip(zip))

    expect(report.resolved).toEqual({ imdb: 1, tmdb: 1 })
    expect(report.newFacts).toEqual({ ratings: 2, seen: 1, watchlist: 0 })
    // The film of the history has a Nota too: no film is only seen.
    expect(report.changes).toEqual({
      newRatings: 2,
      changedRatings: [],
      repeatedRatings: 0,
      newSeen: 0,
    })
    expect(report.attributions).toEqual([TRAKT_ATTRIBUTION])
    const sha = createHash('sha256').update(zip).digest('hex')
    expect(report.file).toBe(`imports/teo/trakt-${sha}.zip`)
    expect(fixture.docs.bytes(report.file)).toEqual(zip)
    expect(
      await traktQuery(
        fixture,
        "SELECT filme_id, nota, data, fonte FROM notas WHERE pessoa = 'teo' ORDER BY filme_id",
      ),
    ).toEqual([
      ['tt9000101', 4.5, '2025-02-05', 'Trakt de Teo'],
      ['tt9000102', 0.5, '2025-04-01', 'Trakt de Teo'],
    ])
    expect(
      await traktQuery(
        fixture,
        "SELECT filme_id, tipo, data, fonte, sessao FROM ja_visto WHERE pessoa = 'teo'",
      ),
    ).toEqual([['tt9000101', 'declarado', '2025-02-03', 'Trakt de Teo', null]])
  })
})

describe('importTrakt', () => {
  test('the latest Nota counts, and the database can be rebuilt', async () => {
    const fixture = useFixture()
    const trakt = traktZip()
    await fixture.ok(importZip(trakt))
    const second = await fixture.ok(
      importLetterboxd({
        person: 'teo',
        original: 'letterboxd.zip',
        content: overlappingLetterboxdRatings(),
        author: AUTHOR,
      }),
    )

    expect(
      await traktQuery(
        fixture,
        "SELECT filme_id, nota, fonte FROM notas_vigentes WHERE pessoa = 'teo' ORDER BY filme_id",
      ),
    ).toEqual([
      ['tt9000101', 4.5, 'Trakt de Teo'],
      ['tt9000102', 5, 'Letterboxd de Teo'],
    ])
    // Maré Baixa's newer Letterboxd Nota replaced the Trakt one, and says
    // so; O Farol de Areia kept its newer Trakt Nota (#274).
    expect(second.changes).toEqual({
      newRatings: 0,
      changedRatings: [
        {
          film: 'tt9000102',
          title: 'Maré Baixa',
          year: 2015,
          from: 0.5,
          to: 5,
        },
      ],
      repeatedRatings: 1,
      newSeen: 0,
    })
    const facts = () =>
      traktQuery(
        fixture,
        `SELECT fato_id, fonte FROM notas WHERE pessoa = 'teo'
         UNION ALL SELECT fato_id, fonte FROM ja_visto WHERE pessoa = 'teo'
         ORDER BY fato_id`,
      )
    const before = await facts()
    expect(before).toHaveLength(5)
    const again = await fixture.ok(importZip(trakt))
    expect(again.newFile).toBe(false)
    expect(again.newFacts).toEqual({ ratings: 0, seen: 0, watchlist: 0 })
    expect(await facts()).toEqual(before)
    await rebuild(fixture)
    expect(await facts()).toEqual(before)
  })
})

describe('importTrakt', () => {
  test('the paged history wins, and a film outside the Catalog is reported', async () => {
    const fixture = useFixture()
    const history = JSON.parse(
      fixtureFile('watched-history-1.json').toString(),
    ) as [Record<string, unknown>]
    const otherSession = {
      ...history[0],
      id: 1111111120,
      watched_at: '2025-02-03T21:00:00.000Z',
    }
    const outside = {
      id: 1111111121,
      watched_at: '2025-02-04T21:00:00.000Z',
      type: 'movie',
      movie: {
        title: 'Filme perdido',
        ids: { imdb: 'tt9999999', trakt: 99 },
      },
    }
    const zip = traktZip(
      ['watched-history-1.json'],
      [
        {
          name: 'watched-history-2.json',
          content: JSON.stringify([otherSession, outside]),
        },
        {
          name: 'watched-movies.json',
          content: JSON.stringify([
            {
              plays: 2,
              last_watched_at: '2025-02-01T21:00:00.000Z',
              movie: history[0].movie,
            },
          ]),
        },
      ],
    )
    const report = await fixture.ok(importZip(zip))

    expect(report.facts).toEqual({ ratings: 0, seen: 2, watchlist: 0 })
    expect(report.unresolved).toEqual([
      { name: 'Filme perdido', imdb: 'tt9999999', tmdb: null, trakt: 99 },
    ])
    // What the notice said was left out stays on the page (#348).
    const page = await fixture.ok(personImports('teo'))
    expect(page.leftOut.trakt).toEqual([
      { name: 'Filme perdido', year: null, id: 'tt9999999' },
    ])
  })
})

describe('importTrakt', () => {
  test('an export without Trakt files is not kept', async () => {
    const fixture = useFixture()
    const outcome = await fixture.run(
      importZip(zipOf([['profile.json', '{}']]), 'teo', 'outro.zip'),
    )

    expect(outcome).toEqual({
      exitCode: 1,
      output: {
        error: {
          code: 'invalid_file',
          message: 'outro.zip: ZIP sem notas ou histórico do Trakt',
        },
      },
    })
    expect(fixture.docs.exists('imports/teo')).toBe(false)
  })

  test('the watched-movies summary counts when there is no history', async () => {
    const fixture = useFixture()
    const zip = zipOf([
      [
        'watched-movies.json',
        JSON.stringify([
          {
            last_watched_at: '2025-02-01T21:00:00.000Z',
            movie: {
              title: 'Maré Baixa',
              ids: { imdb: null, tmdb: 9003, trakt: 25 },
            },
          },
        ]),
      ],
    ])
    const report = await fixture.ok(importZip(zip))
    expect(report.resolved).toEqual({ imdb: 0, tmdb: 1 })
    expect(
      await traktQuery(
        fixture,
        "SELECT filme_id, data FROM ja_visto WHERE pessoa = 'teo'",
      ),
    ).toEqual([['tt9000102', '2025-02-01']])
  })
})

describe('importTrakt', () => {
  test('a TMDB id two films share does not resolve', async () => {
    const fixture = useFixture()
    await fixture.ok(
      Effect.flatMap(Sqlite, (s) =>
        s.write((db) =>
          db.run(
            "INSERT INTO slugs_letterboxd (slug, item, imdb, tmdb) VALUES ('outro', 'Q1', 'tt9000101', '9003')",
          ),
        ),
      ),
    )
    const report = await fixture.ok(
      importZip(traktZip(['ratings-movies.json'])),
    )
    expect(report.resolved).toEqual({ imdb: 1, tmdb: 0 })
    expect(report.unresolved).toEqual([
      { name: 'Maré Baixa', imdb: null, tmdb: '9003', trakt: 25 },
    ])
  })
})

describe('readTraktExport', () => {
  test.each([
    ['not a ZIP', Buffer.from('not a zip'), 'x.zip: ZIP do Trakt inválido'],
    [
      'an encrypted member',
      zipOf([{ name: 'ratings.json', content: '[]', encrypted: true }]),
      'x.zip: ZIP do Trakt inválido',
    ],
    [
      'a folder named like a file',
      zipOf([['ratings.json/', '']]),
      'x.zip: ZIP sem notas ou histórico do Trakt',
    ],
    [
      'invalid JSON',
      zipOf([['history.json', '[']]),
      'history.json: JSON inválido',
    ],
    [
      'a Nota of 1 to 10 as a float',
      zipOf([
        [
          'ratings-2.json',
          '[{"type": "movie", "rating": 9.0, "rated_at": "2025-01-01"}]',
        ],
      ]),
      'ratings-2.json, item 1: nota fora da escala inteira de 1 a 10',
    ],
  ])('%s', (_, content, message) => {
    expect(() => readTraktExport('x.zip', content)).toThrow(message)
  })

  test('an unsupported compression method is not a valid ZIP', () => {
    const zip = zipOf([['ratings.json', '[]']])
    // The method field of the local header and of the central directory.
    zip.writeUInt16LE(12, 8)
    zip.writeUInt16LE(12, zip.indexOf(Buffer.from([0x50, 0x4b, 1, 2])) + 10)
    expect(() => readTraktExport('x.zip', zip)).toThrow(
      'x.zip: ZIP do Trakt inválido',
    )
  })
})

const olgaZip = () =>
  zipOf(
    ['diary.csv', 'ratings.csv', 'reviews.csv', 'watched.csv', 'watchlist.csv']
      .filter((name) => existsSync(join(OLGA, name)))
      .map((name) => [name, readFileSync(join(OLGA, name))] as const),
  )

const olgaRatings = (fixture: Fixture) =>
  traktQuery(
    fixture,
    "SELECT filme_id, data, fonte FROM notas WHERE pessoa = 'olga' ORDER BY data, filme_id",
  )

/** Stores the recorded RSS as Olga's import and gives its file. */
const storeOlgaRss = (fixture: Fixture) => {
  const feed = readFileSync(
    join(ROOT, 'tests/fixture/gravacoes/letterboxd/rss-olga_farol.xml'),
  )
  return fixture.ok(
    Effect.gen(function* () {
      const olga = yield* resolvePerson('olga')
      return (yield* storeImport(
        olga,
        LETTERBOXD_RSS_KIND,
        'https://letterboxd.com/olga_farol/rss/',
        feed,
        'xml',
      )).file
    }),
  )
}

const olgaFacts = (fixture: Fixture) =>
  traktQuery(
    fixture,
    "SELECT fato_id FROM notas WHERE pessoa = 'olga' UNION ALL SELECT fato_id FROM ja_visto WHERE pessoa = 'olga' ORDER BY 1",
  )

describe('removeImport', () => {
  test('removing the RSS leaves only the Fatos of the ZIP', async () => {
    const fixture = useFixture()
    await fixture.ok(personCreate({ name: 'Olga' }))
    const rss = await storeOlgaRss(fixture)
    const zip = (
      await fixture.ok(
        importLetterboxd({
          person: 'olga',
          original: 'letterboxd-olga.zip',
          content: olgaZip(),
          author: AUTHOR,
        }),
        TMDB_ON,
      )
    ).file
    expect(await olgaRatings(fixture)).toContainEqual([
      'tt9000101',
      '2024-05-05',
      'RSS do Letterboxd de Olga',
    ])

    const removed = await fixture.ok(
      removeImport({ file: rss, author: AUTHOR }),
      TMDB_ON,
    )

    expect(removed.person).toBe('olga')
    expect(removed.removed).toMatchObject({
      file: rss,
      kind: 'letterboxd-rss',
    })
    expect(removed.removedFacts.ratings).toBeGreaterThanOrEqual(1)
    expect(fixture.docs.exists(rss)).toBe(false)
    expect(fixture.docs.exists(zip)).toBe(true)
    expect(
      (await fixture.ok(personView('olga'))).imports.map(
        (i) => (i as { file: string }).file,
      ),
    ).toEqual([zip])
    expect(
      new Set((await olgaRatings(fixture)).map(([, , source]) => source)),
    ).toEqual(new Set(['Letterboxd de Olga']))
    const facts = () => olgaFacts(fixture)
    const after = await facts()
    await rebuild(fixture)
    expect(await facts()).toEqual(after)
  })
})

describe('removeImport', () => {
  test("removing Trakt's last import takes all its Fatos", async () => {
    const fixture = useFixture()
    const { file } = await fixture.ok(importZip(traktZip()))
    await fixture.ok(personSeen({ person: 'teo', film: 'tt9000601' }))

    const removed = await fixture.ok(
      removeImport({
        file: file.slice(file.lastIndexOf('/') + 1),
        person: 'teo',
        author: AUTHOR,
      }),
    )

    expect(removed.removedFacts).toEqual({
      ratings: 2,
      seen: 1,
      stated: 0,
      watchlist: 0,
    })
    expect((await fixture.ok(personView('teo'))).imports).toEqual([])
    expect(fixture.docs.exists(file)).toBe(false)
    expect(
      await traktQuery(
        fixture,
        "SELECT filme_id, fonte FROM ja_visto WHERE pessoa = 'teo' UNION ALL SELECT filme_id, fonte FROM notas WHERE pessoa = 'teo'",
      ),
    ).toEqual([['tt9000601', 'conversa com o Dono']])
  })

  test("a file that is not the Pessoa's import is an error", async () => {
    const fixture = useFixture()
    const { file } = await fixture.ok(importZip(traktZip()))

    const outcome = await fixture.run(
      removeImport({ file, person: 'iara', author: AUTHOR }),
    )

    expect(outcome).toEqual({
      exitCode: 1,
      output: {
        error: {
          code: 'unknown_import',
          message: `nenhum import de iara tem o arquivo '${file}'; veja \`imports\` em \`pessoa ver\``,
        },
      },
    })
    expect(fixture.docs.exists(file)).toBe(true)
    expect((await fixture.ok(personView('teo'))).imports).toHaveLength(1)
  })
})

describe('removeImport', () => {
  test('a name two imports share is ambiguous; an unknown one names no Pessoa', async () => {
    const fixture = useFixture()
    const zip = traktZip()
    const teo = (await fixture.ok(importZip(zip))).file
    const iara = (await fixture.ok(importZip(zip, 'iara'))).file
    const name = teo.slice(teo.lastIndexOf('/') + 1)

    expect(
      (await fixture.run(removeImport({ file: name, author: AUTHOR }))).output,
    ).toEqual({
      error: {
        code: 'ambiguous_import',
        message: `'${name}' pode ser mais de um import: ${iara}, ${teo}`,
      },
    })
    expect(
      (await fixture.run(removeImport({ file: 'x.zip', author: AUTHOR })))
        .output,
    ).toEqual({
      error: {
        code: 'unknown_import',
        message:
          "nenhum import tem o arquivo 'x.zip'; veja `imports` em `pessoa ver`",
      },
    })
  })

  test('an outdated database is refused before anything changes', async () => {
    const fixture = useFixture()
    const { file } = await fixture.ok(importZip(traktZip()))
    await fixture.ok(
      Effect.flatMap(Sqlite, (s) =>
        s.write((db) => db.exec('DROP TABLE itens_letterboxd')),
      ),
    )

    expect(
      (await fixture.run(removeImport({ file, author: AUTHOR }))).output,
    ).toEqual({
      error: {
        code: 'outdated_database',
        message:
          'o banco ainda não tem o import do Letterboxd. Rode `reconstruir`.',
      },
    })
    expect(fixture.docs.exists(file)).toBe(true)
    expect((await fixture.run(importZip(traktZip()))).exitCode).toBe(1)
  })
})

// Trakt shows

// The Séries de TV of a Trakt export (#514): show Notas and the show
// watchlist load as Trakt Fatos, the episodes go into the episode history
// of #513. Teo's export is tests/fixture/trakt/ (see the LEIAME).

const SHOW_FILES = [
  'ratings-movies.json',
  'watched-history-1.json',
  'watched-history-2.json',
  'ratings-shows.json',
  'ratings-episodes.json',
  'watchlist-shows.json',
]

const zipOfFiles = (names: readonly string[]) =>
  zipOf(
    names.map(
      (name) =>
        [`trakt-export/${name}`, readFileSync(join(TRAKT, name))] as const,
    ),
  )

const traktShowsImportZip = (content: Uint8Array) =>
  importTrakt({
    person: 'teo',
    original: 'trakt.zip',
    content,
    author: AUTHOR,
  })

// importTrakt with Séries de TV:
test('gives the show Notas, the episode history and the show watchlist', async () => {
  const fixture = useFixture()
  const report = await fixture.ok(traktShowsImportZip(zipOfFiles(SHOW_FILES)))

  // The films count as before, apart from the shows and the episodes.
  expect(report.newFacts).toEqual({ ratings: 2, seen: 1, watchlist: 0 })
  expect(report.newShowFacts).toEqual({ ratings: 1, watchlist: 1 })
  expect(report.shows).toEqual({
    resolved: 2,
    unresolved: [
      { name: 'Série Perdida', imdb: 'tt9999901', tmdb: '90599', trakt: 62 },
    ],
  })
  expect(report.episodes).toEqual({
    new: 5,
    rated: 4,
    unresolved: [
      {
        show: 'A Longa Série',
        showImdb: null,
        season: 1,
        number: 1,
        imdb: null,
      },
    ],
  })

  // Vila Serena's own Nota; O Vale Calado's is derived: the median of 8,
  // 6 and 10, at the latest rating.
  expect(await showNotas(fixture)).toEqual([
    [VILA, 4.5, '2025-03-10', 'Trakt de Teo', 'trakt:'],
    [VALE, 4, '2025-04-03', 'Trakt de Teo', 'notas_de_episodios:'],
  ])
  // T1E1 of Vila Serena, watched twice, is one Fato at the first watch.
  expect(await history(fixture)).toEqual([
    ['tt9050711', '2025-03-01', 'Trakt de Teo', 7],
    ['tt9050712', '2025-03-02', 'Trakt de Teo', null],
    ['tt9050721', '2025-04-01', 'Trakt de Teo', 8],
    ['tt9050722', '2025-04-02', 'Trakt de Teo', 6],
    ['tt9050723', '2025-04-03', 'Trakt de Teo', 10],
  ])
  expect(
    await query(
      fixture,
      "SELECT filme_id, data, fonte FROM watchlist WHERE pessoa = 'teo'",
    ),
  ).toEqual([['tt9050703', '2025-06-01', 'Trakt de Teo']])
  // O Vale Calado is over; Vila Serena goes on at T2E1.
  const shows = (await fixture.ok(progress({ person: 'teo' }))).shows
  expect(shows.map((s) => [s.show, s.last.code, s.next.code])).toEqual([
    [VILA, 'T1E2', 'T2E1'],
  ])
  const file = fixture.docs.read('episodes/teo.md')
  expect(file).toContain(
    '- 2025-03-02 · Trakt de Teo · Vila Serena (tt9050701) · T1E2 A Maré Volta (tt9050712)\n',
  )
})

test('importing the same ZIP again adds no Fato, and a rebuild keeps them', async () => {
  const fixture = useFixture()
  const zip = zipOfFiles(SHOW_FILES)
  await fixture.ok(traktShowsImportZip(zip))
  const notas = await showNotas(fixture)
  const episodes = await history(fixture)

  const again = await fixture.ok(traktShowsImportZip(zip))
  expect(again.newFile).toBe(false)
  expect(again.newShowFacts).toEqual({ ratings: 0, watchlist: 0 })
  expect(again.episodes).toMatchObject({ new: 0, rated: 0 })
  expect(await history(fixture)).toEqual(episodes)

  await fixture.ok(reloadTrakt)
  expect(await showNotas(fixture)).toEqual(notas)
})

test('a rating given by hand stays; removing the export keeps the history', async () => {
  const fixture = useFixture()
  await fixture.ok(
    markEpisodes({
      person: 'teo',
      show: VILA,
      episodes: ['tt9050711'],
      date: '2025-01-01',
      rating: 3,
    }),
  )
  const report = await fixture.ok(traktShowsImportZip(zipOfFiles(SHOW_FILES)))
  expect(report.episodes).toMatchObject({ new: 4, rated: 3 })
  expect((await history(fixture))[0]).toEqual([
    'tt9050711',
    '2025-01-01',
    'conversa com o Dono',
    3,
  ])

  await fixture.ok(
    removeImport({ person: 'teo', file: report.file, author: AUTHOR }),
  )
  expect(await history(fixture)).toHaveLength(5)
  // Vila Serena's Trakt Nota left; its 1 rated episode gives no Nota.
  expect(await showNotas(fixture)).toEqual([
    [VALE, 4, '2025-04-03', 'Trakt de Teo', 'notas_de_episodios:'],
  ])
})

test('the watched-shows summary counts when there is no history', async () => {
  const fixture = useFixture()
  const report = await fixture.ok(
    traktShowsImportZip(zipOfFiles(['watched-shows.json'])),
  )
  expect(report.episodes).toEqual({ new: 2, rated: 0, unresolved: [] })
  expect(await history(fixture)).toEqual([
    ['tt9050711', '2025-03-01', 'Trakt de Teo', null],
    ['tt9050712', '2025-03-02', 'Trakt de Teo', null],
  ])
})

test('a broken show or episode item is skipped, not refused', async () => {
  const fixture = useFixture()
  const show = { title: 'Vila Serena', ids: { imdb: VILA } }
  const episode = { season: 1, number: 1, ids: { imdb: 'tt9050711' } }
  const zip = zipOf([
    [
      'history.json',
      JSON.stringify([
        { watched_at: '2025-03-01T22:00:00Z', type: 'show', show },
        { watched_at: 'ontem', type: 'episode', episode, show },
        { watched_at: '2025-03-02T22:00:00Z', type: 'episode', show },
      ]),
    ],
    [
      'ratings.json',
      JSON.stringify([
        { rated_at: '2025-03-01T22:00:00Z', rating: 11, type: 'show', show },
        {
          rated_at: '2025-03-01T22:00:00Z',
          rating: 8,
          type: 'episode',
          episode,
        },
      ]),
    ],
    [
      'watchlist.json',
      JSON.stringify([
        { listed_at: '2025-03-01T22:00:00Z', type: 'episode', episode, show },
      ]),
    ],
  ])
  const report = await fixture.ok(traktShowsImportZip(zip))
  expect(report.shows.resolved).toBe(0)
  expect(report.episodes).toEqual({ new: 0, rated: 0, unresolved: [] })
})

// Trakt sync

// Reading a Pessoa's Trakt by the API (#269): a public username with the
// client id alone, her connected account with its token, and the read a new
// Session makes for its Presentes. Trakt answers from
// tests/fixture/gravacoes/trakt (`get-<user>-<list>`), never the network:
// Teo's profile is the same as his Raw Export in tests/fixture/trakt.

const TRAKT_SYNC_RECORDINGS = join(ROOT, 'tests/fixture/gravacoes')

/** An engine whose Trakt connection has a token for `connected` only. */
const withTrakt = (
  fixture: Fixture,
  connected: readonly string[] = [],
): Engine => {
  const connection: TraktConnection = {
    clientId: 'fixture',
    accessToken: async (person) =>
      connected.includes(person) ? 'fixture-token' : null,
  }
  return makeEngine(
    { ...fixture.vars, FILMES_GRAVACOES: TRAKT_SYNC_RECORDINGS },
    { trakt: connection },
  )
}

/** An engine whose Trakt refuses the grants of `revoked`: the app drops a
 * refused grant, so the next ask finds her not connected. */
const withRevoked = (fixture: Fixture, revoked: readonly string[]): Engine => {
  const dropped = new Set<string>()
  const connection: TraktConnection = {
    clientId: 'fixture',
    accessToken: async (person) => {
      if (!revoked.includes(person) || dropped.has(person)) return null
      dropped.add(person)
      return TRAKT_REVOKED
    },
  }
  return makeEngine(
    { ...fixture.vars, FILMES_GRAVACOES: TRAKT_SYNC_RECORDINGS },
    { trakt: connection },
  )
}

const RECONNECT = (name: string) =>
  `O Trakt de ${name} recusou a conexão; reconecte o Trakt para voltar a ler e enviar o histórico.`

const using = async <A>(engine: Engine, task: (e: Engine) => Promise<A>) => {
  try {
    return await task(engine)
  } finally {
    await engine.dispose()
  }
}

const sync = (person: string, user?: string) =>
  syncTrakt({ person, user, author: AUTHOR })

describe('syncTrakt', () => {
  test('reads a public profile by its username and keeps it', async () => {
    const fixture = useFixture()
    const done = await using(withTrakt(fixture), async (engine) => {
      const first = await engine.run(sync('teo', '@teo_trakt'))
      // Unchanged since: the same snapshot, nothing new, and the
      // username is remembered.
      const again = await engine.run(sync('teo'))
      return { first, again }
    })
    expect(done.first).toMatchObject({
      exitCode: 0,
      output: {
        user: 'teo_trakt',
        newFile: true,
        newFacts: { ratings: 2, seen: 1, watchlist: 0 },
      },
    })
    expect(done.again).toMatchObject({
      exitCode: 0,
      output: { newFile: false, newFacts: { ratings: 0, seen: 0 } },
    })
    const page = await fixture.ok(personImports('teo'))
    expect(page.trakt).toEqual({ ratings: 2, seen: 1, watchlist: 0 })
    const [record] = page.imports.filter((i) => i.kind === 'trakt-api')
    expect(record?.original).toBe('@teo_trakt')
    expect(fixture.docs.exists(String(record?.file))).toBe(true)
  })

  test('is one Fato with the ZIP of the same plays', async () => {
    const fixture = useFixture()
    const zip = zipOf(
      ['ratings-movies.json', 'watched-history-1.json'].map(
        (name) =>
          [
            `trakt-export/${name}`,
            readFileSync(join(ROOT, 'tests/fixture/trakt', name)),
          ] as const,
      ),
    )
    await fixture.ok(
      importTrakt({
        person: 'teo',
        original: 'trakt.zip',
        content: zip,
        author: AUTHOR,
      }),
    )
    const synced = await using(withTrakt(fixture), (engine) =>
      engine.run(sync('teo', 'teo_trakt')),
    )
    expect(synced).toMatchObject({
      output: { newFacts: { ratings: 0, seen: 0, watchlist: 0 } },
    })
  })

  test('reads the connected account with its token, and keeps one snapshot', async () => {
    const fixture = useFixture()
    await using(withTrakt(fixture, ['teo']), async (engine) => {
      expect(await engine.run(sync('teo', 'teo_trakt'))).toMatchObject({
        exitCode: 0,
      })
      expect(await engine.run(sync('teo'))).toMatchObject({
        exitCode: 0,
        output: { user: 'me' },
      })
    })
    const page = await fixture.ok(personImports('teo'))
    expect(
      page.imports.filter((i) => i.kind === 'trakt-api').map((i) => i.original),
    ).toEqual(['conta conectada'])
    expect(page.trakt).toEqual({ ratings: 2, seen: 1, watchlist: 0 })
  })

  test('says why it cannot read', async () => {
    const fixture = useFixture()
    const reasons = await using(withTrakt(fixture), async (engine) =>
      Promise.all(
        [
          sync('teo', 'ninguem_aqui'),
          sync('teo', 'privado'),
          sync('teo', 'não vale'),
          sync('teo'),
        ].map(async (effect) => {
          const outcome = await engine.run(effect)
          return outcome.exitCode === 0 ? null : outcome.output.error.reason
        }),
      ),
    )
    expect(reasons).toEqual([
      'trakt_user_missing',
      'trakt_private',
      'trakt_user_missing',
      'trakt_not_linked',
    ])
    // A server with no Trakt client id.
    const off = await fixture.run(sync('teo', 'teo_trakt'))
    expect(off.exitCode === 0 ? null : off.output.error.reason).toBe(
      'trakt_off',
    )
  })

  test('a refused grant falls back to her username and asks to reconnect', async () => {
    const fixture = useFixture()
    await using(withTrakt(fixture), (engine) =>
      engine.run(sync('teo', 'teo_trakt')),
    )
    const synced = await using(withRevoked(fixture, ['teo']), (engine) =>
      engine.run(sync('teo')),
    )
    expect(synced).toMatchObject({
      exitCode: 0,
      output: { user: 'teo_trakt', warnings: [RECONNECT('Teo')] },
    })
  })

  test('a refused grant with no username asks to reconnect', async () => {
    const fixture = useFixture()
    const refused = await using(withRevoked(fixture, ['iara']), (engine) =>
      engine.run(sync('iara')),
    )
    expect(refused).toMatchObject({
      exitCode: 2,
      output: {
        error: { reason: 'trakt_not_linked', message: RECONNECT('Iara') },
      },
    })
  })

  test('a read that works has no warning', async () => {
    const fixture = useFixture()
    const synced = await using(withTrakt(fixture), (engine) =>
      engine.run(sync('teo', 'teo_trakt')),
    )
    expect(synced.output).not.toHaveProperty('warnings')
  })
})

test('a new Session reads the Trakt of its linked Presentes first', async () => {
  const fixture = useFixture()
  await using(withTrakt(fixture), (engine) =>
    engine.run(sync('teo', 'teo_trakt')),
  )
  // Teo is linked by his username, Iara by her connection: both are read
  // before the Session ranks; Bruno has neither and is left alone.
  await using(withTrakt(fixture, ['iara']), async (engine) => {
    const open = await engine.run(
      recommendSession({ attendees: ['dono', 'iara', 'teo'] }),
    )
    expect(open.exitCode).toBe(0)
    if (open.exitCode !== 0) return
    expect(open.output).not.toHaveProperty(
      'warnings',
      expect.arrayContaining([expect.stringContaining('Trakt')]),
    )
  })
  const iara = await fixture.ok(personImports('iara'))
  expect(
    iara.imports.filter((i) => i.kind === 'trakt-api').map((i) => i.original),
  ).toEqual(['conta conectada'])
  expect(iara.trakt).toMatchObject({ ratings: 2, seen: 1 })
})

test('a new Session says whose Trakt grant was refused', async () => {
  const fixture = useFixture()
  await using(withTrakt(fixture), (engine) =>
    engine.run(sync('teo', 'teo_trakt')),
  )
  // Teo still has his username, and his Trakt is read by it; Iara has
  // nothing else, and her read is left out. Both are asked to reconnect.
  const open = await using(withRevoked(fixture, ['iara', 'teo']), (engine) =>
    engine.run(recommendSession({ attendees: ['dono', 'iara', 'teo'] })),
  )
  expect(open).toMatchObject({
    exitCode: 0,
    output: {
      warnings: expect.arrayContaining([RECONNECT('Iara'), RECONNECT('Teo')]),
    },
  })
  if (open.exitCode !== 0) return
  expect(
    open.output.warnings?.filter((warning) => warning.includes('Trakt')),
  ).toEqual([RECONNECT('Iara'), RECONNECT('Teo')])
})

// Trakt sync shows

// The Séries de TV of a Trakt profile read by the API (#515): the show
// Notas, the show watchlist and the episode history, kept in the
// `trakt-api` snapshot and loaded as the ZIP's (#514), so the same episode
// is one Fato. Trakt answers from tests/fixture/gravacoes/trakt: Teo's
// profile has the shows of his Raw Export (see the LEIAME).

const SHOWS_FAILED =
  'As séries do Trakt de Teo não vieram (o Trakt não respondeu: HTTP 503); ficou o que já estava.'

const withShowHistory = (fixture: Fixture): Engine =>
  makeEngine(
    {
      ...fixture.vars,
      FILMES_GRAVACOES: join(ROOT, 'tests/fixture/gravacoes'),
    },
    { trakt: { clientId: 'fixture', accessToken: async () => null } },
  )

const syncShows = (fixture: Fixture, user: string) =>
  Effect.runPromise(
    Effect.acquireUseRelease(
      Effect.sync(() => withShowHistory(fixture)),
      (engine) =>
        Effect.promise(() =>
          engine.run(syncTrakt({ person: 'teo', user, author: AUTHOR })),
        ),
      (engine) => Effect.promise(() => engine.dispose()),
    ),
  )

const showWatchlist = (fixture: Fixture) =>
  query(
    fixture,
    "SELECT filme_id, data FROM watchlist WHERE pessoa = 'teo' AND filme_id LIKE 'tt90507%'",
  )

const EPISODES = [
  ['tt9050711', '2025-03-01', 'Trakt de Teo', 7],
  ['tt9050712', '2025-03-02', 'Trakt de Teo', null],
  ['tt9050721', '2025-04-01', 'Trakt de Teo', 8],
  ['tt9050722', '2025-04-02', 'Trakt de Teo', 6],
  ['tt9050723', '2025-04-03', 'Trakt de Teo', 10],
]

// syncTrakt with Séries de TV:
test('brings the show Notas, the show watchlist and the episode history', async () => {
  const fixture = useFixture()
  const synced = await syncShows(fixture, 'teo_trakt')
  expect(synced).toMatchObject({
    exitCode: 0,
    output: {
      newFacts: { ratings: 2, seen: 1, watchlist: 0 },
      newShowFacts: { ratings: 1, watchlist: 1 },
      shows: { resolved: 2 },
      episodes: { new: 5, rated: 4, unresolved: [] },
    },
  })
  expect(synced.output).not.toHaveProperty('warnings')
  expect(await showNotas(fixture)).toEqual([
    [VILA, 4.5, '2025-03-10', 'Trakt de Teo', 'trakt:'],
    [VALE, 4, '2025-04-03', 'Trakt de Teo', 'notas_de_episodios:'],
  ])
  expect(await history(fixture)).toEqual(EPISODES)
  expect(await showWatchlist(fixture)).toEqual([['tt9050703', '2025-06-01']])
  const shows = (await fixture.ok(progress({ person: 'teo' }))).shows
  expect(shows.map((s) => [s.show, s.next.code])).toEqual([[VILA, 'T2E1']])

  // Read again: nothing new; a rebuild keeps the show Notas.
  const again = await syncShows(fixture, 'teo_trakt')
  expect(again).toMatchObject({
    output: {
      newFile: false,
      newShowFacts: { ratings: 0, watchlist: 0 },
      episodes: { new: 0, rated: 0 },
    },
  })
  await fixture.ok(reloadTrakt)
  expect(await showNotas(fixture)).toHaveLength(2)
  expect(await showWatchlist(fixture)).toHaveLength(1)
})

test('a later ZIP with the same shows and episodes adds no Fato', async () => {
  const fixture = useFixture()
  await syncShows(fixture, 'teo_trakt')
  const notas = await showNotas(fixture)
  const zip = zipOf(
    [
      'ratings-movies.json',
      'watched-history-1.json',
      'watched-history-2.json',
      'ratings-shows.json',
      'ratings-episodes.json',
      'watchlist-shows.json',
    ].map(
      (name) =>
        [`trakt-export/${name}`, readFileSync(join(TRAKT, name))] as const,
    ),
  )
  const imported = await fixture.ok(
    importTrakt({
      person: 'teo',
      original: 'trakt.zip',
      content: zip,
      author: AUTHOR,
    }),
  )
  expect(imported.newShowFacts).toEqual({ ratings: 0, watchlist: 0 })
  expect(imported.episodes).toMatchObject({ new: 0, rated: 0 })
  expect(imported.newFacts).toEqual({ ratings: 0, seen: 0, watchlist: 0 })
  expect(await showNotas(fixture)).toEqual(notas)
  expect(await history(fixture)).toEqual(EPISODES)
})

test('a failing episode endpoint is a warning: the films load, the shows stay as they were', async () => {
  const fixture = useFixture()
  const failed = await syncShows(fixture, 'teo_sem_episodios')
  expect(failed).toMatchObject({
    exitCode: 0,
    output: {
      newFacts: { ratings: 2, seen: 1, watchlist: 0 },
      // The show lists that answered still come.
      newShowFacts: { ratings: 1, watchlist: 1 },
      episodes: { new: 4, rated: 4 },
      warnings: [SHOWS_FAILED],
    },
  })
  expect(failed.output).not.toHaveProperty('revoked')
  // Only the rated episodes came; T1E2 of Vila Serena, watched without
  // a rating, waits for the history.
  expect((await history(fixture)).map(([id]) => id)).toEqual([
    'tt9050711',
    'tt9050721',
    'tt9050722',
    'tt9050723',
  ])

  // Read again with the history back: it comes; a later failure keeps
  // the history the snapshot had, so nothing leaves.
  await syncShows(fixture, 'teo_trakt')
  expect(await history(fixture)).toEqual(EPISODES)
  const notas = await showNotas(fixture)
  const again = await syncShows(fixture, 'teo_sem_episodios')
  expect(again).toMatchObject({
    output: {
      newShowFacts: { ratings: 0, watchlist: 0 },
      episodes: { new: 0, rated: 0 },
      warnings: [SHOWS_FAILED],
    },
  })
  expect(await showNotas(fixture)).toEqual(notas)
  expect(await history(fixture)).toEqual(EPISODES)
})

// Editing and deleting a watch her Trakt gave (#1745, map #1740): with her
// Trakt connected, the change is kept in her file and goes to Trakt (a
// Nota to /sync/ratings, a day and a delete to /sync/history), so its next
// read does not bring the watch back; when Trakt fails, the change stays.
// Trakt answers from recordings this test writes, never the network: a POST
// with no recording of its exact body is a failure.
describe('editing a watch her Trakt gave', () => {
  const AUTHOR = { name: 'Teo', email: 'teo@example.org' }

  /** Teo's Raw Export: O Farol de Areia seen on 2025-02-03 (play
   * 1111111111) and rated 9, Maré Baixa rated 1. */
  const withTeo = async (fixture: Fixture) => {
    const file = (name: string) =>
      readFileSync(join(ROOT, 'tests/fixture/trakt', name))
    await fixture.ok(
      importTrakt({
        person: 'teo',
        original: 'trakt.zip',
        content: zipOf([
          ['ratings-movies.json', file('ratings-movies.json')],
          ['watched-history-1.json', file('watched-history-1.json')],
        ]),
        author: AUTHOR,
      }),
    )
  }

  type Post = { path: string; body: unknown; response: unknown }

  /** Recordings of Trakt's answers to exactly these POSTs. */
  const recordings = (posts: readonly Post[]) => {
    const dir = mkdtempSync(join(tmpdir(), 'trakt-edit-'))
    mkdirSync(join(dir, 'trakt'))
    for (const { path, body, response } of posts) {
      const hash = createHash('sha256')
        .update(JSON.stringify(body))
        .digest('hex')
        .slice(0, 12)
      const kind = path.slice('/sync/'.length).replace('/', '-')
      writeFileSync(
        join(dir, 'trakt', `post-${kind}-${hash}.json`),
        JSON.stringify({ request: { path, body }, response }),
      )
    }
    return dir
  }

  const engineFor = (
    fixture: Fixture,
    dir: string,
    token: string | null | typeof TRAKT_REVOKED = 'fixture-token',
    connected = true,
  ): Engine => {
    const connection: TraktConnection = {
      clientId: 'fixture',
      accessToken: async () => token,
      connected: async (person) => connected && person === 'teo',
    }
    return makeEngine(
      { ...fixture.vars, FILMES_GRAVACOES: dir },
      { trakt: connection },
    )
  }

  const using = async <A>(engine: Engine, task: (e: Engine) => Promise<A>) => {
    try {
      return await task(engine)
    } finally {
      await engine.dispose()
    }
  }

  /** The output of a run that must succeed. */
  const ok = async <A>(running: Promise<Outcome<A>>): Promise<A> => {
    const done = await running
    if (done.exitCode !== 0) throw new Error(JSON.stringify(done.output))
    return done.output
  }

  const traktItems = (engine: Engine) =>
    ok(engine.run(readHistory({ person: 'teo', viewer: 'teo' }))).then(
      ({ items }) => items.filter((item) => item.source.kind === 'trakt'),
    )

  const farol = (items: readonly HistoryItem[]) =>
    items.find((item) => item.title === 'O Farol de Areia')

  const NONE_MISSING = { not_found: { movies: [] } }

  test('a new day and Nota go to Trakt and stay in her Histórico', async () => {
    const fixture = useFixture()
    await withTeo(fixture)
    const dir = recordings([
      {
        path: '/sync/history/remove',
        body: { ids: [1111111111] },
        response: { deleted: { movies: 1 }, ...NONE_MISSING },
      },
      {
        path: '/sync/history',
        body: {
          movies: [
            {
              ids: { imdb: 'tt9000101' },
              watched_at: '2025-03-01T12:00:00.000Z',
            },
          ],
        },
        response: { added: { movies: 1 }, ...NONE_MISSING },
      },
      {
        path: '/sync/ratings',
        body: {
          movies: [
            {
              ids: { imdb: 'tt9000101' },
              rating: 7,
              rated_at: '2025-03-01T12:00:00.000Z',
            },
          ],
        },
        response: { added: { movies: 1 }, ...NONE_MISSING },
      },
    ])
    const { result, after } = await using(
      engineFor(fixture, dir),
      async (engine) => {
        const before = farol(await traktItems(engine))!
        expect(before).toMatchObject({ day: '2025-02-03', rating: 9 })
        const result = await ok(
          engine.run(
            traktWatchEdit({
              person: 'teo',
              id: before.id,
              watched: '2025-03-01',
              rating: 7,
              author: AUTHOR,
            }),
          ),
        )
        // Her Trakt Fatos loaded again from her exports, as the app's start
        // does: the edit is in her file and holds.
        await ok(engine.run(reloadTrakt))
        return { result, after: farol(await traktItems(engine)) }
      },
    )

    expect(result).toEqual({ person: 'teo', id: after!.id, sent: true })
    expect(after).toMatchObject({
      day: '2025-03-01',
      rating: 7,
      editable: true,
    })
  })

  test('a delete takes the play and the Nota out of Trakt', async () => {
    const fixture = useFixture()
    await withTeo(fixture)
    const dir = recordings([
      {
        path: '/sync/history/remove',
        body: { ids: [1111111111] },
        response: { deleted: { movies: 1 }, ...NONE_MISSING },
      },
      {
        path: '/sync/ratings/remove',
        body: { movies: [{ ids: { imdb: 'tt9000101' } }] },
        response: { deleted: { movies: 1 }, ...NONE_MISSING },
      },
    ])
    const { result, items } = await using(
      engineFor(fixture, dir),
      async (engine) => {
        const id = farol(await traktItems(engine))!.id
        const result = await ok(
          engine.run(traktWatchRemove({ person: 'teo', id, author: AUTHOR })),
        )
        return { result, items: await traktItems(engine) }
      },
    )

    expect(result.sent).toBe(true)
    expect(farol(items)).toBeUndefined()
    // Maré Baixa stays.
    expect(items.length).toBeGreaterThan(0)
  })

  test('when Trakt fails, the change stays here with a warning', async () => {
    const fixture = useFixture()
    await withTeo(fixture)
    const { result, after } = await using(
      engineFor(fixture, recordings([])),
      async (engine) => {
        const id = farol(await traktItems(engine))!.id
        const result = await ok(
          engine.run(
            traktWatchEdit({ person: 'teo', id, rating: 5, author: AUTHOR }),
          ),
        )
        return { result, after: farol(await traktItems(engine)) }
      },
    )

    expect(result.sent).toBe(false)
    expect(result.warnings).toEqual([
      expect.stringContaining('o envio ao Trakt falhou'),
    ])
    expect(after).toMatchObject({ day: '2025-02-03', rating: 5 })
  })

  test('a refused grant asks her to reconnect and keeps the change', async () => {
    const fixture = useFixture()
    await withTeo(fixture)
    const { result, items } = await using(
      engineFor(fixture, recordings([]), TRAKT_REVOKED),
      async (engine) => {
        const id = farol(await traktItems(engine))!.id
        const result = await ok(
          engine.run(traktWatchRemove({ person: 'teo', id, author: AUTHOR })),
        )
        return { result, items: await traktItems(engine) }
      },
    )

    expect(result).toMatchObject({
      sent: false,
      warnings: [expect.stringContaining('reconecte o Trakt')],
    })
    expect(farol(items)).toBeUndefined()
  })

  test('without her Trakt connected, a Trakt watch is not hers to change', async () => {
    const fixture = useFixture()
    await withTeo(fixture)
    const done = await using(
      engineFor(fixture, recordings([]), null, false),
      async (engine) => {
        const id = farol(await traktItems(engine))!.id
        return engine.run(
          traktWatchEdit({ person: 'teo', id, rating: 5, author: AUTHOR }),
        )
      },
    )

    expect(done.exitCode).not.toBe(0)
    expect(done.output).toMatchObject({
      error: { code: 'invalid_usage', reason: 'trakt_not_linked' },
    })
  })

  test('a watch from another source is no Trakt watch', async () => {
    const fixture = useFixture()
    const done = await using(
      engineFor(fixture, recordings([])),
      async (engine) =>
        engine.run(
          traktWatchRemove({
            person: 'teo',
            id: 'trakt:000000000000',
            author: AUTHOR,
          }),
        ),
    )

    expect(done.output).toMatchObject({ error: { code: 'not_found' } })
  })
})
