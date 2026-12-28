// `anon:copy` (#1005) over the engine's fixture on the sqlite store, with
// what production has that the fixture lacks written through the engine:
// Contas, a Session with the Dono's request, a Relato, an entry of the
// Diário with its Resenha, a Lista, a Seguir, a Letterboxd ZIP with the
// profile and a review, a claim link and a Stremio add-on document of
// before #1818. After the
// copy, no original name, slug, e-mail or text is in its bytes, and the
// engine loads it: a fake Dono logs in and gets a Recomendação.

import { copyFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test, vi } from 'vite-plus/test'

vi.hoisted(() => {
  process.env['FILMES_ENGINE_TEST_STORE'] = 'sqlite'
})

import {
  saveEditReceipt,
  countPlatformCheck,
  countPlatformOpen,
  setHouseholdPlatformKey,
  setPlatformKey,
  createClaimLink,
  follow,
  importLetterboxd,
  listCreate,
  makeEngine,
  personReport,
  recommend,
  recommendSession,
  releases,
  reloadData,
  SCHEMA_VERSION,
  type RunOptions,
} from '@filmes/engine'
import {
  ROOT,
  useFixture,
  type Fixture,
} from '../../packages/engine/test/fixture.ts'
import { makeAdmin } from '../../packages/engine/test/data/accounts.ts'
import { signedUp } from '../../packages/engine/test/consent.ts'
import { zipOf } from '../../packages/engine/test/imports/zip.ts'
import { watch } from '../../packages/engine/test/social/watch.ts'
import { appEnv, makeCopy, runAnonCopy } from './anon-copy.ts'
import type { Vps } from './vps.ts'
import { Identities, parseCsv } from './anonymize.ts'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'

/** What must not survive the copy: the fixture's names, slugs and
 * e-mails, the Letterboxd profile's, and the texts written below. */
const ORIGINALS = [
  'Bruno',
  'Iara',
  'Quim',
  'Rosa',
  'Teo',
  'Vera',
  'bruno@example.org',
  'vera@example.org',
  'iara@example.org',
  'verinha99',
  'vera.lucia',
  'Lúcia',
  // A place no made-up word can be: they are three syllables of a consonant and
  // a vowel, and one run in some thousands drew `recife` (#4264).
  'Olinda',
  'segredo de família',
  'chorou no cinema',
  'Chorei de soluçar',
  'Oi, sou eu',
  'pra ver no domingo',
  'nossa noite de pizza',
  'leve e engraçado pra noite de pizza',
]

const LETTERBOXD = zipOf([
  [
    'profile.csv',
    'Date Joined,Username,Given Name,Family Name,Email Address,Location,Website,Bio,Pronoun,Favorite Films\n2020-01-01,verinha99,Vera,Lúcia,vera.lucia@example.org,Olinda,https://letterboxd.com/verinha99/,"Oi, sou eu",,\n',
  ],
  [
    'ratings.csv',
    'Date,Name,Year,Letterboxd URI,Rating\n2024-10-01,Jardim Suspenso,2017,https://boxd.it/9b1,4\n',
  ],
  [
    'reviews.csv',
    'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date\n2024-10-01,Jardim Suspenso,2017,https://letterboxd.com/verinha99/film/jardim-suspenso/,4,,"Chorei de soluçar, com a Iara.",,2024-09-30\n',
  ],
])

/** Who signs the writes that ask for it. */
const VERA = { name: 'Vera', email: 'vera@example.org' }

/** A Conta for the fixture's Pessoa, as the app's login makes it. */
async function signUp(
  fixture: Fixture,
  slug: string,
  name: string,
): Promise<RunOptions> {
  const result = await fixture.ok(
    signedUp({ sub: `g-${slug}`, email: `${slug}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  return { account: result.account, owner: result.login.person }
}

/** A Chave do Finder, the Casa that may use it (#3448) and what it opened
 * (#3452) and checked (#3456). */
async function lendPlatformKey(
  fixture: Fixture,
  vera: Awaited<ReturnType<typeof signUp>>,
) {
  makeAdmin(fixture, 'vera')
  await fixture.ok(
    setPlatformKey({ service: 'torbox', key: 'fake-platform-key' }),
    { FILMES_DEBRID_CHAVE: 'fake-encryption-key-for-tests' },
    vera,
  )
  await fixture.ok(
    setHouseholdPlatformKey({ household: 'casa-do-bruno', enabled: true }),
    {},
    vera,
  )
  await fixture.ok(countPlatformOpen('casa-do-bruno'))
  await fixture.ok(countPlatformCheck('casa-do-bruno'))
}

/** The fixture with what production has besides it. */
async function production(fixture: Fixture) {
  const vera = await signUp(fixture, 'vera', 'Vera')
  await signUp(fixture, 'bruno', 'Bruno')
  await fixture.ok(
    saveEditReceipt(
      { email: 'vera@example.org', person: 'vera', operation: 'private' },
      { payload: 'digest', destination: 'private-reply' },
    ),
    {},
    vera,
  )
  await fixture.ok(follow({ handle: 'bruno' }), {}, vera)
  await fixture.ok(
    personReport({ person: 'iara', text: 'a Iara chorou no cinema' }),
    {},
    vera,
  )
  await fixture.ok(
    watch('vera', {
      film: 'tt9000103',
      rating: 7,
      text: 'Vi com o Quim, segredo de família.',
    }),
    {},
    vera,
  )
  await fixture.ok(
    listCreate({
      title: 'Lista da Vera',
      description: 'pra ver no domingo com a Rosa',
      items: [{ film: 'tt9000102', note: 'a Rosa ama' }],
    }),
    {},
    vera,
  )
  await fixture.ok(
    recommendSession({
      attendees: ['vera', 'iara'],
      count: 5,
      request: 'algo leve e engraçado pra noite de pizza com a Iara',
    }),
    {},
    vera,
  )
  await fixture.ok(
    importLetterboxd({
      person: 'vera',
      original: 'letterboxd-verinha99.zip',
      content: LETTERBOXD,
      author: VERA,
    }),
    {},
    vera,
  )
  await fixture.ok(createClaimLink({ person: 'teo' }), {}, vera)
  await lendPlatformKey(fixture, vera)
  // What the Stremio add-on left in production before it was retired (#1818).
  fixture.docs.write('stremio/vera.json', '{"hash":"x","opened":[]}\n')
}

/** The Lançamentos that joined the Catálogo when the list was read (#2459):
 * films, no one. */
const joinReleases = (fixture: Fixture) =>
  fixture.ok(releases({}), {
    FILMES_TMDB_CHAVE: 'chave-de-teste',
    FILMES_GRAVACOES: join(ROOT, 'tests/fixture/gravacoes'),
  })

const lent = (usersDb: string) => {
  const db = new DatabaseSync(usersDb, { readOnly: true })
  try {
    return [
      'platform_keys',
      'household_platform_key',
      'platform_key_opens',
    ].map((table) => db.prepare(`SELECT * FROM ${table}`).all().length)
  } finally {
    db.close()
  }
}

/** Every whole-word mention of `word` in the file's bytes, read as UTF-8. */
const mentions = (text: string, word: string) =>
  [
    ...text.matchAll(
      new RegExp(
        `(?<![\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}(?![\\p{L}\\p{N}])`,
        'giu',
      ),
    ),
  ].length

/** The bytes without the SQL comments of the schema: the engine's own
 * comments name the fixture's Pessoas (`-- "Letterboxd do Bruno"`). */
const withoutSqlComments = (text: string) => text.replace(/--[^\n]*/gu, '')

const filesOf = (out: string) =>
  ['filmes.sqlite', 'users.sqlite', 'users.sqlite-wal', 'filmes.sqlite-wal']
    .map((name) => join(out, name))
    .filter((path) => existsSync(path))

test('the copy names none of the Pessoas, and the engine still serves it', async () => {
  const fixture = useFixture()
  await production(fixture)
  await joinReleases(fixture)
  const out = tempFolder('anon-copy')
  expect(lent(fixture.usersDb)).toEqual([1, 1, 1])
  const counts = await makeCopy({
    raw: { database: fixture.database, usersDb: fixture.usersDb },
    out,
    env: {
      FILMES_CONFIG: fixture.config,
      FILMES_LOCAL: join(out, 'none.toml'),
    },
  })
  expect(counts).toMatchObject({ people: 6, owners: 2, accounts: 2 })
  expect(counts.dropped).toBe(1)

  for (const file of filesOf(out)) {
    const text = withoutSqlComments(readFileSync(file).toString('utf8'))
    expect(text).not.toContain('private-reply')
    for (const original of ORIGINALS)
      expect.soft(mentions(text, original), `${original} in ${file}`).toBe(0)
  }

  expect(lent(join(out, 'users.sqlite'))).toEqual([0, 0, 0])
  const users = new DatabaseSync(join(out, 'users.sqlite'), { readOnly: true })
  const accounts = users
    .prepare('SELECT email, google_sub, person FROM accounts ORDER BY email')
    .all()
  const paths = users
    .prepare('SELECT path FROM documents')
    .all()
    .map((r) => String(r['path']))
  const claims = users.prepare('SELECT count(*) AS n FROM claim_links').get()
  const changes = users.prepare('SELECT count(*) AS n FROM changes').get()
  const additions = users
    .prepare(
      "SELECT tconst, tmdb_id, added_on, title, original_title, year FROM catalog_additions WHERE kind = 'film'",
    )
    .all()
  users.close()
  expect(accounts.map((a) => a['email'])).toEqual([
    'dono-1@example.test',
    'dono-2@example.test',
  ])
  expect(accounts.every((a) => a['google_sub'] === a['email'])).toBe(true)
  expect(paths.some((path) => path.startsWith('stremio/'))).toBe(false)
  expect(claims?.['n']).toBe(0)
  expect(changes?.['n']).toBe(1)
  expect(additions).toEqual([
    {
      tconst: 'tt9200601',
      tmdb_id: 64006,
      added_on: '2026-11-20',
      title: 'Guardiões: Hora Final',
      original_title: 'Guardians: Final Hour',
      year: 2026,
    },
    {
      tconst: 'tt9200602',
      tmdb_id: 64005,
      added_on: '2026-11-20',
      title: 'Longe Demais',
      original_title: 'Too Far Gone',
      year: 2027,
    },
  ])

  const engine = makeEngine({
    FILMES_CONFIG: fixture.config,
    FILMES_LOCAL: join(out, 'none.toml'),
    FILMES_HOJE: '2026-11-20',
    FILMES_DATA_STORE: 'sqlite',
    FILMES_USERS_DB: join(out, 'users.sqlite'),
    FILMES_BANCO: join(out, 'filmes.sqlite'),
  })
  try {
    const reloaded = await engine.run(reloadData)
    expect(reloaded.exitCode).toBe(0)
    const email = String(accounts[0]?.['email'])
    const login = await engine.run(
      signedUp({ sub: email, email, name: 'Persona' }),
    )
    if (login.exitCode !== 0 || login.output.kind !== 'account')
      throw new Error('no login')
    const person = login.output.login.person
    expect(person).toBe(accounts[0]?.['person'])
    const recommended = await engine.run(
      recommend({ attendees: [person], count: 5 }),
      {
        account: login.output.account,
        owner: person,
      },
    )
    if (recommended.exitCode !== 0)
      throw new Error(JSON.stringify(recommended.output))
    expect(recommended.output.films.length).toBeGreaterThan(0)
  } finally {
    await engine.dispose()
  }
})

test('the copy comes from a folder, says only counts, and --clean deletes it', async () => {
  const fixture = useFixture()
  const from = tempFolder('anon-from')
  copyFileSync(fixture.database, join(from, 'filmes.sqlite'))
  copyFileSync(fixture.usersDb, join(from, 'users.sqlite'))
  const out = join(tempFolder('anon-out'), 'copy')
  const said: string[] = []
  const run = (argv: string[]) =>
    runAnonCopy({
      argv,
      env: {},
      connect: () => {
        throw new Error('no VPS here')
      },
      say: (line) => said.push(line),
    })
  const made = await run(['--from', from, '--dir', out, '--no-start'])
  expect(made.serve).toBe(false)
  expect(existsSync(join(out, 'raw'))).toBe(false)
  expect(said.join('\n')).not.toMatch(/Bruno|Vera|example\.org/u)
  await expect(run(['--from', from, '--dir', out])).rejects.toThrow(
    /already has a copy/u,
  )
  expect((await run(['--start', '--dir', out])).serve).toBe(true)
  await run(['--clean', '--dir', out])
  expect(existsSync(out)).toBe(false)
  await expect(run(['--dir', join(process.cwd(), 'copy')])).rejects.toThrow(
    /inside the repository/u,
  )
  await expect(run(['--dir', out])).rejects.toThrow(/VPS_HOST/u)
  expect(existsSync(join(out, 'raw'))).toBe(false)
})

test('the app on the copy gets none of the machine’s keys or paths', () => {
  const env = appEnv(
    {
      PATH: '/bin',
      FILMES_TMDB_CHAVE: 'k',
      VPS_HOST: 'h',
      GOOGLE_CLIENT_SECRET: 's',
    },
    '/copy',
    3500,
  )
  expect(env['FILMES_TMDB_CHAVE']).toBeUndefined()
  expect(env['VPS_HOST']).toBeUndefined()
  expect(env['GOOGLE_CLIENT_SECRET']).toBe('anon-copy')
  expect(env['GOOGLE_STUB_ORIGIN']).toBe('http://localhost:3501')
  expect(env['PATH']).toBe('/bin')
})

test('a name becomes the same made-up word in every shape', () => {
  const identities = new Identities()
  identities.addName('Ana Paula')
  identities.addEmail('Ana.Paula@Example.org', true)
  identities.seal()
  const out = identities.replace(
    'ana-paula, Ana Paula, ANA; ana.paula@example.org; banana',
  )
  expect(out).not.toMatch(/\bana\b|\bpaula\b/iu)
  expect(out).toContain('dono-1@example.test')
  expect(out.endsWith('banana')).toBe(true)
  expect(identities.leftovers(out)).toBe(0)
  expect(parseCsv('a,"b,""c""\nd"\r\ne,f\n')).toEqual([
    ['a', 'b,"c"\nd'],
    ['e', 'f'],
  ])
})

test('the copy pulls the live database and a snapshot of users.sqlite, then takes the snapshot out', async () => {
  const fixture = useFixture()
  const scripts: string[] = []
  const vps: Vps = {
    run: (script) => {
      scripts.push(script)
      if (script.includes('VACUUM INTO'))
        return '/opt/filmes/data/backups/anon-copy-users.sqlite\n'
      if (script.startsWith('rm -f')) return ''
      return `20261120-1 4096 ${SCHEMA_VERSION}\n`
    },
    upload: () => undefined,
    send: () => undefined,
    receive: (from, to) =>
      copyFileSync(
        from.endsWith('anon-copy-users.sqlite')
          ? fixture.usersDb
          : fixture.database,
        to,
      ),
  }
  const out = join(tempFolder('anon-pull'), 'copy')
  const said: string[] = []
  const made = await runAnonCopy({
    argv: ['--dir', out, '--no-start'],
    env: { VPS_HOST: 'vps.example' },
    connect: () => vps,
    say: (line) => said.push(line),
  })
  expect(made.counts).toMatchObject({ people: 6, owners: 2 })
  expect(scripts.at(-1)).toMatch(/^rm -f .*anon-copy-users\.sqlite/u)
  expect(existsSync(join(out, 'raw'))).toBe(false)
  expect(said.join('\n')).not.toMatch(/vps\.example/u)
})
