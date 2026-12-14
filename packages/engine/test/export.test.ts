import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vite-plus/test'
import {
  consult,
  exportRatings,
  IMDB_HEADER,
  personSeen,
  recommendSession,
  recordFeedback,
} from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'

// Export

// `exportar --formato imdb` (tests/test_exportar.py): a Pessoa's Notas in
// the IMDb ratings CSV, the one format the MovieLens import takes.
//
// Teo has no Nota in the fixture. Python gives him some through `pessoa
// visto` and a Letterboxd import; until those are ported the test writes
// the same Notas into the database.

/** Rows of a CSV as Python's `csv.reader` reads them. */
function readCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"'
        i++
      } else if (c === '"') quoted = false
      else field += c
    } else if (c === '"') quoted = true
    else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\r' && text[i + 1] === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
      i++
    } else field += c
  }
  return rows
}

const byFilm = (content: string) => {
  const [header = [], ...rows] = readCsv(content)
  return {
    header,
    films: new Map(
      rows.map((row) => [
        row[0],
        Object.fromEntries(header.map((name, i) => [name, row[i]])),
      ]),
    ),
  }
}

function giveTeoRatings(fixture: Fixture) {
  const db = new DatabaseSync(fixture.database)
  try {
    const insert = db.prepare(
      "INSERT INTO notas (fato_id, pessoa, filme_id, nota, data, fonte) VALUES (?, 'teo', ?, ?, ?, 'teste')",
    )
    insert.run('notas:a', 'tt9000602', 3, '2025-01-05')
    insert.run('notas:b', 'tt9000602', 4.5, '2026-02-01')
    insert.run('notas:c', 'tt9000601', 0.5, '2024-07-30')
    // Outside the Catálogo, from the Letterboxd import.
    insert.run('notas:d', 'tt1112223', 2, '2024-01-09')
  } finally {
    db.close()
  }
}

test('the current Notas go into the IMDb CSV, doubled', async () => {
  const fixture = useFixture()
  giveTeoRatings(fixture)

  const result = await fixture.ok(exportRatings('Teo', 'imdb'))

  expect(result).toMatchObject({
    person: 'teo',
    format: 'imdb',
    ratings: 3,
    outsideCatalog: 1,
  })
  const { header, films } = byFilm(result.content)
  expect(header).toEqual(IMDB_HEADER)
  expect([...films.keys()]).toEqual(['tt9000602', 'tt9000601', 'tt1112223'])
  expect(films.get('tt9000602')).toMatchObject({
    'Your Rating': '9',
    'Date Rated': '2026-02-01',
    Title: 'Casa Cheia',
    Year: '2021',
    'Runtime (mins)': '102',
    'Num Votes': '50000',
    'Title Type': 'Movie',
    Directors: 'Lia Moura',
    URL: 'https://www.imdb.com/title/tt9000602/',
  })
  expect(films.get('tt9000601')?.['Your Rating']).toBe('1')
  expect(films.get('tt1112223')).toEqual({
    Const: 'tt1112223',
    'Your Rating': '4',
    'Date Rated': '2024-01-09',
    Title: '',
    'Original Title': '',
    URL: 'https://www.imdb.com/title/tt1112223/',
    'Title Type': '',
    'IMDb Rating': '',
    'Runtime (mins)': '',
    Year: '',
    Genres: '',
    'Num Votes': '',
    'Release Date': '',
    Directors: '',
  })
})

test('genres and the IMDb rating come from the Catálogo', async () => {
  const fixture = useFixture()
  const db = new DatabaseSync(fixture.database)
  db.exec("UPDATE filmes SET nota_imdb = 8 WHERE id = 'tt9000101'")
  db.close()

  const { content } = await fixture.ok(exportRatings('bruno', 'imdb'))

  const film = byFilm(content).films.get('tt9000101')
  const { rows } = await fixture.ok(
    consult(
      "SELECT group_concat(genero, ', ') FROM (SELECT genero FROM generos_imdb WHERE filme_id = 'tt9000101' ORDER BY ordem)",
    ),
  )
  expect(film?.['Genres']).toBe(rows[0]?.[0])
  // Python's str() of a REAL.
  expect(film?.['IMDb Rating']).toBe('8.0')
})

test('the file is Python’s csv: quoted where needed, CRLF rows', async () => {
  const fixture = useFixture()
  const db = new DatabaseSync(fixture.database)
  db.prepare("UPDATE filmes SET titulo = ? WHERE id = 'tt9000101'").run(
    'Um "título", com\nquebra',
  )
  db.close()

  const { content } = await fixture.ok(exportRatings('bruno', 'imdb'))

  expect(content.startsWith(`${IMDB_HEADER.join(',')}\r\n`)).toBe(true)
  expect(content.endsWith('\r\n')).toBe(true)
  expect(content).toContain(',"Um ""título"", com\nquebra",')
})

test('an unknown Pessoa is an error', async () => {
  const fixture = useFixture()

  const outcome = await fixture.run(exportRatings('ninguem', 'imdb'))

  expect(outcome.exitCode).toBe(1)
  expect(outcome.output).toMatchObject({ error: { code: 'unknown_person' } })
})

// Export letterboxd

// The Letterboxd CSV (#286): what a Pessoa rated and saw in filmes, in the
// format letterboxd.com/about/importing-data documents, for her diary.
//
// Teo has no Nota in the fixture: the tests give him a Feedback, two Já
// vistos from the conversation and, like the IMDb test, rows the imports
// would write.

const NOITE_DE_ESTREIA = 'tt9000203'
const PEQUENOS_MILAGRES = 'tt9000601'
const CASA_CHEIA = 'tt9000602'

/** A Feedback where Teo gives 4/10 to Noite de Estreia and says why. */
async function teoFeedback(fixture: Fixture, comment: string) {
  const { session } = await fixture.ok(
    recommendSession({ attendees: ['dono', 'teo'] }),
  )
  await fixture.ok(
    recordFeedback({
      session: session.id,
      film: NOITE_DE_ESTREIA,
      ratings: ['teo=4/10'],
      comments: [`teo=${comment}`],
    }),
    { FILMES_HOJE: '2026-11-21' },
  )
}

/** What the Letterboxd and Trakt imports would have written for Teo. */
function importedRows(fixture: Fixture) {
  const db = new DatabaseSync(fixture.database)
  try {
    // Outside the Catálogo, from the Trakt import.
    db.prepare(
      "INSERT INTO notas (fato_id, pessoa, filme_id, nota, data, fonte) VALUES ('notas:fora', 'teo', 'tt1112223', 4.5, '2024-01-09', 'Trakt do Teo')",
    ).run()
    // A review Letterboxd already has: it does not go back there.
    db.prepare(
      "INSERT INTO declarados (fato_id, pessoa, data, fonte, especifico, alvo, texto) VALUES ('letterboxd:review', 'teo', '2026-11-22', 'Letterboxd do Teo', 1, ?, 'um texto do Letterboxd')",
    ).run(CASA_CHEIA)
  } finally {
    db.close()
  }
}

test('Notas, Já vistos and Reações go into the Letterboxd CSV', async () => {
  const fixture = useFixture()
  await teoFeedback(fixture, 'longo demais')
  await fixture.ok(
    personSeen({
      person: 'teo',
      film: PEQUENOS_MILAGRES,
      date: '2026-11-15',
    }),
  )
  await fixture.ok(
    personSeen({
      person: 'teo',
      film: CASA_CHEIA,
      rating: '8/10',
      date: '2026-10-02',
    }),
  )
  importedRows(fixture)

  const result = await fixture.ok(exportRatings('Teo', 'letterboxd'))

  expect(result).toMatchObject({
    person: 'teo',
    format: 'letterboxd',
    ratings: 3,
    outsideCatalog: 1,
  })
  expect(result.content).toBe(
    [
      'imdbID,Title,Year,Rating10,WatchedDate,Review',
      // The Reação of the Feedback, 2 on the scale of 5, and his comment.
      `${NOITE_DE_ESTREIA},Noite de Estreia,2022,4,2026-11-21,longo demais`,
      // A Já visto with no Nota: a diary entry without a rating.
      `${PEQUENOS_MILAGRES},Pequenos Milagres,2019,,2026-11-15,`,
      `${CASA_CHEIA},Casa Cheia,2021,8,2026-10-02,`,
      // Letterboxd finds it by the imdbID alone.
      'tt1112223,,,9,2024-01-09,',
      '',
    ].join('\r\n'),
  )
})

test('a field with a comma or a quote is quoted, the quote escaped as Letterboxd asks', async () => {
  const fixture = useFixture()
  await teoFeedback(fixture, 'muita violência, "sem" sentido')

  const { content } = await fixture.ok(exportRatings('teo', 'letterboxd'))

  expect(content.split('\r\n')[1]).toBe(
    `${NOITE_DE_ESTREIA},Noite de Estreia,2022,4,2026-11-21,"muita violência, \\"sem\\" sentido"`,
  )
})

test('a film seen again goes with the last day he watched it', async () => {
  const fixture = useFixture()
  await fixture.ok(
    personSeen({ person: 'teo', film: CASA_CHEIA, date: '2025-03-01' }),
  )
  await fixture.ok(
    personSeen({
      person: 'teo',
      film: CASA_CHEIA,
      date: '2026-06-30',
      source: 'Sessão de sábado',
    }),
  )

  const { content, ratings } = await fixture.ok(
    exportRatings('teo', 'letterboxd'),
  )

  expect(ratings).toBe(0)
  expect(content.split('\r\n').slice(1)).toEqual([
    `${CASA_CHEIA},Casa Cheia,2021,,2026-06-30,`,
    '',
  ])
})

test('an unknown Pessoa is an error', async () => {
  const fixture = useFixture()

  const outcome = await fixture.run(exportRatings('ninguem', 'letterboxd'))

  expect(outcome.exitCode).toBe(1)
  expect(outcome.output).toMatchObject({ error: { code: 'unknown_person' } })
})
