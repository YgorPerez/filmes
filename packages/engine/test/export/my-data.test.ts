import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test, vi } from 'vite-plus/test'
import {
  exportMyData,
  personCreate,
  recommendSession,
  signIn,
  type RunOptions,
  addToCollection,
  createHousehold,
  favoritesSet,
  markEpisodes,
  stremioConnect,
  subscribePush,
  exportFilmList,
  exportRatings,
  listCreate,
  makeEngine,
  sendAllToTrakt,
  TRAKT_REVOKED,
  type TraktConnection,
  consult,
  IMDB_HEADER,
  personSeen,
  recordFeedback,
} from '../../src/index.ts'
import { useFixture, type Fixture, ROOT } from '../fixture.ts'
import { unzipStored } from '../imports/zip.ts'
import { readdirSync, readFileSync } from 'node:fs'

// My data

// "Baixar meus dados" (#605, map #459, LGPD art. 18): a ZIP of everything a
// Conta can call hers, from the registry of path prefixes per kind. Never
// another Conta's documents, never a token or the Google `sub`.

const AUTHOR = { name: 'Teste', email: 'teste@example.org' }

/** A new Conta, her own Pessoa, one Pessoa she keeps and their Session. */
const signUpWith = async (
  fixture: Fixture,
  sub: string,
  name: string,
  kept: string,
) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${name.toLowerCase()}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const person = result.login.person
  const as: RunOptions = { account: result.account, owner: person }
  await fixture.ok(personCreate({ name: kept, author: AUTHOR }), {}, as)
  const opened = await fixture.ok(
    recommendSession({ attendees: [person, kept.toLowerCase()], count: 3 }),
    {},
    as,
  )
  return { account: result.account, person, session: opened.session.id }
}

const zipOf = async (fixture: Fixture, account: string) => {
  const result = await fixture.ok(exportMyData({ account }))
  return { result, members: unzipStored(result.content) }
}

// exportMyData:
test('her ZIP has her Pessoas, Session and diary, nothing of another Conta and no token', async () => {
  const fixture = useFixture()
  const ana = await signUpWith(fixture, 'google-sub-ana-7f3c', 'Ana', 'Caio')
  const beto = await signUpWith(fixture, 'google-sub-beto-91aa', 'Beto', 'Duda')
  fixture.docs.write('diary/ana/2026-11-20-tt0000001.md', 'entrada da Ana\n')
  fixture.docs.write('diary/beto/2026-11-20-tt0000001.md', 'do Beto\n')
  fixture.docs.write('imports/ana/letterboxd-x.zip', 'zip da Ana')
  fixture.docs.write('imports/beto/letterboxd-y.zip', 'zip do Beto')

  const { result, members } = await zipOf(fixture, ana.account)

  expect(result.fileName).toBe('filmes-meus-dados-2026-11-20.zip')
  expect([...members.keys()].sort()).toEqual([
    'LEIAME.txt',
    'account.json',
    'diary/ana/2026-11-20-tt0000001.md',
    'imports/ana/letterboxd-x.zip',
    'manifest.json',
    'people/ana.md',
    'people/caio.md',
    `sessions/${ana.session}.md`,
  ])
  expect(members.get('diary/ana/2026-11-20-tt0000001.md')?.toString()).toBe(
    'entrada da Ana\n',
  )
  const everything = [...members.values()].map(String).join('\n')
  for (const absent of [
    'google-sub-ana-7f3c',
    'google-sub-beto-91aa',
    'beto@example.org',
    beto.session,
    'do Beto',
  ])
    expect(everything).not.toContain(absent)

  const account = JSON.parse(String(members.get('account.json')))
  expect(account).toEqual({
    id: ana.account,
    email: 'ana@example.org',
    createdOn: '2026-11-20',
    access: [
      { person: 'ana', role: 'self' },
      { person: 'caio', role: 'keeper' },
    ],
  })
  const manifest = JSON.parse(String(members.get('manifest.json'))) as {
    version: number
    files: unknown[]
  }
  expect(manifest.version).toBe(1)
  expect(manifest.files).toContainEqual({
    path: 'people/caio.md',
    kind: 'people',
  })
  expect(String(members.get('LEIAME.txt'))).toContain('account.json')
})

test('a Pessoa another Conta also keeps stays out', async () => {
  const fixture = useFixture()
  const ana = await signUpWith(fixture, 'sub-ana', 'Ana', 'Caio')
  const beto = await signUpWith(fixture, 'sub-beto', 'Beto', 'Duda')
  // users.sqlite as the engine names it on either store.
  const db = new DatabaseSync(
    fixture.vars.FILMES_USERS_DB ?? join(fixture.root, 'filmes-users.sqlite'),
  )
  db.prepare("INSERT INTO person_access VALUES ('caio', ?, 'keeper')").run(
    beto.account,
  )
  db.close()

  const { members } = await zipOf(fixture, ana.account)

  expect(members.has('people/ana.md')).toBe(true)
  expect(members.has('people/caio.md')).toBe(false)
})

test('her Comentários públicos go by author, wherever they are filed', async () => {
  const fixture = useFixture()
  const ana = await signUpWith(fixture, 'sub-ana', 'Ana', 'Caio')
  await signUpWith(fixture, 'sub-beto', 'Beto', 'Duda')
  const comment = (author: string) =>
    `---\nauthor: ${author}\nwritten: 2026-11-20\n---\ntexto de ${author}\n`
  fixture.docs.write(
    'comments/diary/2026-11-19-1/2026-11-20-1.md',
    comment('ana'),
  )
  fixture.docs.write(
    'comments/diary/2026-11-19-2/2026-11-20-2.md',
    comment('beto'),
  )

  const { members } = await zipOf(fixture, ana.account)

  expect(members.has('comments/diary/2026-11-19-1/2026-11-20-1.md')).toBe(true)
  expect(members.has('comments/diary/2026-11-19-2/2026-11-20-2.md')).toBe(false)
  expect(String(members.get('LEIAME.txt'))).toContain('Comentários públicos')
})

test('a Conta users.sqlite lacks is refused', async () => {
  const fixture = useFixture()
  await signUpWith(fixture, 'sub-ana', 'Ana', 'Caio')

  const outcome = await fixture.run(exportMyData({ account: 'nenhuma' }))

  expect(outcome.exitCode).toBe(2)
})

// My data kinds

// "Baixar meus dados" takes every kind of document the DataStore keeps of
// her (#928): her episode history, Favoritos, push subscriptions, Stremio
// add-on and the Casas she is a member of, besides the kinds of #605. The
// audit reads the engine's source for every folder a codec writes under,
// so a new per-Pessoa folder without an export kind fails here.

const VILA = 'tt9050701'

const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${name.toLowerCase()}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const person = result.login.person
  const as: RunOptions = { account: result.account, owner: person }
  return { account: result.account, person, as }
}

const exported = async (fixture: Fixture, account: string) => {
  const members = unzipStored(
    (await fixture.ok(exportMyData({ account }))).content,
  )
  const manifest = JSON.parse(String(members.get('manifest.json'))) as {
    files: Array<{ path: string; kind: string }>
  }
  return { members, manifest }
}

test('her episodes, Favoritos, devices and Casas are in her ZIP, not another Conta’s', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'sub-ana', 'Ana')
  const beto = await signUp(fixture, 'sub-beto', 'Beto')
  for (const conta of [ana, beto]) {
    const { person, as } = conta
    await fixture.ok(
      markEpisodes({ person, show: VILA, upTo: 'tt9050712' }),
      {},
      as,
    )
    await fixture.ok(favoritesSet({ person, films: ['tt9000101'] }), {}, as)
    await fixture.ok(
      subscribePush(person, {
        endpoint: `https://push.example/${person}`,
        keys: { p256dh: `B${person}Key`, auth: `${person}Auth` },
        device: 'Chrome no Android',
      }),
      {},
      as,
    )
    await fixture.ok(stremioConnect({ person }), {}, as)
    const { household: slug } = await fixture.ok(
      createHousehold({ name: `Casa de ${person}` }),
      {},
      as,
    )
    await fixture.ok(
      addToCollection({ household: slug, film: 'tt9000101', format: 'disc' }),
      {},
      as,
    )
  }
  fixture.docs.write('household-offers/casa-de-ana.json', '{}\n')

  const { members, manifest } = await exported(fixture, ana.account)

  const kinds = new Map(manifest.files.map((f) => [f.path, f.kind]))
  expect(Object.fromEntries(kinds)).toMatchObject({
    'episodes/ana.md': 'episodes',
    'favorites/ana.json': 'favorites',
    'push/ana.json': 'push',
    'stremio/ana.json': 'stremio',
    'households/casa-de-ana.md': 'households',
    'household-collections/casa-de-ana.json': 'household-collections',
  })
  for (const path of kinds.keys()) expect(members.has(path)).toBe(true)
  expect(
    [...kinds.keys()].filter((path) => /beto|household-offers/.test(path)),
  ).toEqual([])
  expect(String(members.get('episodes/ana.md'))).toContain('tt9050712')
  const readme = String(members.get('LEIAME.txt'))
  for (const folder of ['episodes/', 'favorites/', 'push/', 'households/'])
    expect(readme).toContain(folder)
})

/** The first folder of every path the engine's source writes under: a
 * `*FOLDER` constant, or a path literal (`'push/${slug}...'`,
 * `'notifications/last-run.json'`). */
const sourceFolders = (): Set<string> => {
  const src = join(ROOT, 'packages/engine/src')
  const folders = new Set<string>()
  for (const file of readdirSync(src, {
    recursive: true,
    encoding: 'utf8',
  })) {
    if (!file.endsWith('.ts')) continue
    for (const line of readFileSync(join(src, file), 'utf8').split('\n')) {
      const code = line.trim()
      if (/^(\/\/|\*|\/\*)/.test(code)) continue
      for (const m of code.matchAll(/FOLDER\s*=\s*['`]([a-z][a-z-]*)/g))
        folders.add(m[1]!)
      for (const m of code.matchAll(
        /['`]([a-z][a-z-]*)\/(?:\$\{|[a-z0-9-]+\.(?:md|json)['`])/g,
      ))
        folders.add(m[1]!)
    }
  }
  return folders
}

/** Folders whose documents are hers by a rule other than her slug in the
 * path, each with its own test: the Sessions she sees, the Comentários she
 * wrote (#601), the Casas she is in and the Denúncias she made. */
const BY_OTHER_RULE = new Set([
  'sessions',
  'comments',
  'households',
  'household-collections',
  'moderation',
])

/** Folders that are no Pessoa's: the daily Avisos run (`notifications/`)
 * and the TMDB offers a Casa last saw, a cache (`household-offers/`). */
const NO_ONES = new Set(['notifications', 'household-offers'])

test('every folder the engine writes is in the export, or said here why not', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'sub-ana', 'Ana')
  const folders = sourceFolders()
  // The scan still sees the folders this test knows.
  for (const known of ['people', 'episodes', 'push', ...NO_ONES])
    expect(folders).toContain(known)
  const byPerson = [...folders].filter(
    (f) => !BY_OTHER_RULE.has(f) && !NO_ONES.has(f),
  )
  for (const folder of byPerson)
    fixture.docs.write(`${folder}/ana/audit-928.json`, '{}\n')

  const { members } = await exported(fixture, ana.account)

  const missing = byPerson.filter(
    (folder) => !members.has(`${folder}/ana/audit-928.json`),
  )
  expect(missing).toEqual([])
})

// Letterboxd lists

// The other files Letterboxd imports (#1301): her current Watchlist,
// without what she saw, for its watchlist importer, and each of her Listas
// in its list format (letterboxd.com/about/importing-data).

test('the watchlist CSV has her Watchlist without the films she saw', async () => {
  const fixture = useFixture()
  const db = new DatabaseSync(fixture.database)
  try {
    const listed = db.prepare(
      "INSERT INTO watchlist (fato_id, pessoa, filme_id, data, fonte) VALUES (?, 'teo', ?, ?, 'Letterboxd do Teo')",
    )
    listed.run('w:farol', 'tt9000101', '2026-11-01')
    listed.run('w:mare', 'tt9000102', '2026-11-03')
    listed.run('w:fora', 'tt1112223', '2026-10-01')
    // Seen since: it leaves the file.
    db.prepare(
      "INSERT INTO ja_visto (fato_id, pessoa, filme_id, tipo, data, fonte) VALUES ('j:farol', 'teo', 'tt9000101', 'declarado', '2026-11-10', 'conversa')",
    ).run()
  } finally {
    db.close()
  }
  const file = await fixture.ok(exportRatings('teo', 'letterboxd-watchlist'))
  expect(file).toMatchObject({ films: 2, outsideCatalog: 1, ratings: 0 })
  expect(file.content.split('\r\n')).toEqual([
    'imdbID,Title,Year',
    'tt9000102,Maré Baixa,2015',
    'tt1112223,,',
    '',
  ])
})

test('a numbered Lista goes with its position and each film’s note', async () => {
  const fixture = useFixture()
  const as = { owner: 'bruno' }
  const list = await fixture.ok(
    listCreate({
      title: 'Faróis, marés',
      ranked: true,
      visibility: 'private',
      items: [
        { film: 'tt9000102', note: 'a "melhor", de longe' },
        { film: 'tt9000101' },
      ],
    }),
    {},
    as,
  )
  const file = await fixture.ok(
    exportFilmList({ id: list.id, viewer: 'bruno' }),
    {},
    as,
  )
  expect(file).toMatchObject({ title: 'Faróis, marés', films: 2 })
  expect(file.content.split('\r\n')).toEqual([
    'Position,imdbID,Title,Year,Review',
    '1,tt9000102,Maré Baixa,2015,"a \\"melhor\\", de longe"',
    '2,tt9000101,O Farol de Areia,2012,',
    '',
  ])
  // Private: no one else gets it.
  const other = await fixture.run(exportFilmList({ id: list.id, viewer: null }))
  expect(other.output).toMatchObject({ error: { code: 'not_found' } })
})

test('a Lista without numbers has no Position', async () => {
  const fixture = useFixture()
  const as = { owner: 'bruno' }
  const list = await fixture.ok(
    listCreate({ title: 'Ponte', items: [{ film: 'tt9000201' }] }),
    {},
    as,
  )
  const file = await fixture.ok(
    exportFilmList({ id: list.id, viewer: 'bruno' }),
    {},
    as,
  )
  expect(file.content.split('\r\n')).toEqual([
    'imdbID,Title,Year,Review',
    'tt9000201,Ponte Aérea,2016,',
    '',
  ])
})

// Trakt send

// "Enviar tudo ao Trakt" (#1301): her Já vistos and Notas go to the Trakt
// she connected, but only what her account lacks: it is read first (the
// recordings of `me`, which has O Farol de Areia seen and rated 9). The
// recordings match each POST's exact body: no request reaches the network.
//
// Teo has nothing in the fixture: the tests write the rows his imports
// would.

type Token = Awaited<ReturnType<TraktConnection['accessToken']>>

const FAROL = 'tt9000101'
const PEQUENOS_MILAGRES = 'tt9000601'
const CASA_CHEIA = 'tt9000602'
const OUTSIDE = 'tt1112223'

const setup = (fixture: Fixture, token: Token = 'fixture-token') => {
  const accessToken = vi.fn<TraktConnection['accessToken']>(async () => token)
  const engine = makeEngine(
    {
      ...fixture.vars,
      FILMES_GRAVACOES: join(ROOT, 'tests/fixture/gravacoes'),
    },
    { trakt: { clientId: 'fixture', accessToken } },
  )
  return { engine, accessToken }
}

/** Teo's rows: O Farol as her Trakt has it, a Nota and an Assistida Trakt
 * lacks, and a film outside the Catálogo, which Trakt does not know. */
function teoRows(fixture: Fixture, farol: number) {
  const db = new DatabaseSync(fixture.database)
  try {
    const nota = db.prepare(
      "INSERT INTO notas (fato_id, pessoa, filme_id, nota, data, fonte) VALUES (?, 'teo', ?, ?, ?, 'Letterboxd do Teo')",
    )
    nota.run('n:farol', FAROL, farol, '2025-02-05')
    nota.run('n:milagres', PEQUENOS_MILAGRES, 4, '2026-11-15')
    nota.run('n:fora', OUTSIDE, 3.5, '2024-01-09')
    db.prepare(
      "INSERT INTO ja_visto (fato_id, pessoa, filme_id, tipo, data, fonte, assistida) VALUES ('j:casa', 'teo', ?, 'declarado', '2026-11-12', 'Letterboxd do Teo', '2026-11-10')",
    ).run(CASA_CHEIA)
  } finally {
    db.close()
  }
}

test('sends what her Trakt lacks, in one history and one ratings call', async () => {
  const fixture = useFixture()
  teoRows(fixture, 4.5)
  const { engine, accessToken } = setup(fixture)
  try {
    const out = await engine.run(sendAllToTrakt({ person: 'teo' }))
    expect(out.exitCode).toBe(0)
    // O Farol is in her history with her 9: neither goes. The film outside
    // the Catálogo goes to the history, Trakt does not know it, and its
    // Nota stays home.
    expect(out.output).toEqual({
      person: 'teo',
      history: 2,
      ratings: 1,
      unknown: 1,
      warnings: [`O Trakt não encontrou ${OUTSIDE}; ele ficou fora do envio.`],
    })
    // The read, the history and the ratings.
    expect(accessToken).toHaveBeenCalledTimes(3)
  } finally {
    await engine.dispose()
  }
})

test('what her Trakt already has sends nothing', async () => {
  const fixture = useFixture()
  const db = new DatabaseSync(fixture.database)
  try {
    db.prepare(
      "INSERT INTO notas (fato_id, pessoa, filme_id, nota, data, fonte) VALUES ('n:farol', 'teo', ?, 4.5, '2025-02-05', 'Trakt do Teo')",
    ).run(FAROL)
  } finally {
    db.close()
  }
  const { engine, accessToken } = setup(fixture)
  try {
    const out = await engine.run(sendAllToTrakt({ person: 'teo' }))
    expect(out.output).toEqual({
      person: 'teo',
      history: 0,
      ratings: 0,
      unknown: 0,
    })
    // Only the read: no POST.
    expect(accessToken).toHaveBeenCalledTimes(1)
  } finally {
    await engine.dispose()
  }
})

test('without her connection, nothing goes', async () => {
  const fixture = useFixture()
  const { engine } = setup(fixture, null)
  try {
    const out = await engine.run(sendAllToTrakt({ person: 'teo' }))
    expect(out.exitCode).not.toBe(0)
    expect(out.output).toMatchObject({
      error: { code: 'invalid_usage', reason: 'trakt_not_linked' },
    })
  } finally {
    await engine.dispose()
  }
})

test('a refused grant asks her to reconnect', async () => {
  const fixture = useFixture()
  const { engine } = setup(fixture, TRAKT_REVOKED)
  try {
    const out = await engine.run(sendAllToTrakt({ person: 'teo' }))
    expect(out.output).toEqual({
      person: 'teo',
      history: 0,
      ratings: 0,
      unknown: 0,
      revoked: true,
      warnings: [
        'O Trakt de Teo recusou a conexão; reconecte o Trakt para voltar a ler e enviar o histórico.',
      ],
    })
  } finally {
    await engine.dispose()
  }
})

test('a server without Trakt refuses', async () => {
  const fixture = useFixture()
  const out = await fixture.run(sendAllToTrakt({ person: 'teo' }))
  expect(out.output).toMatchObject({
    error: { code: 'source_unavailable', reason: 'trakt_off' },
  })
})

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
