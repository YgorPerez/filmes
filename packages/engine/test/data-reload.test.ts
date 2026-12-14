// The start-up reload (#104): a database built before some writes, reloaded
// from filmes-dados, holds the same rows as a fresh rebuild of that
// filmes-dados. The writes go through the engine (Pessoa actions, the
// Lista do filmes, a Trakt import and its removal, a Session), as the app
// makes them on the VPS.
import { readFileSync, copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, test } from 'vite-plus/test'
import { withObserver } from '@filmes/engine/sqlite-observer'
import {
  importTrakt,
  personCreate,
  personSeen,
  personState,
  rebuild,
  recommendSession,
  reloadData,
  removeImport,
  watchlistAdd,
  heart,
  history,
  signIn,
  socialCounts,
  type RunOptions,
} from '../src/index.ts'
import { watch } from './social/watch.ts'
import { ROOT, useFixture, type Fixture } from './fixture.ts'
import { zipOf } from './imports/zip.ts'
import { Effect, Logger } from 'effect'
const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

const traktZip = () =>
  zipOf(
    ['ratings-movies.json', 'watched-history-1.json'].map(
      (name) =>
        [
          `trakt-export/${name}`,
          readFileSync(join(ROOT, 'tests/fixture/trakt', name)),
        ] as const,
    ),
  )

/** Every table, its rows as JSON in a stable order. */
const tables = (database: string): Record<string, string[]> => {
  const db = new DatabaseSync(database, { readOnly: true })
  try {
    const names = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all()
      .map((row) => String(row['name']))
    return Object.fromEntries(
      names.map((name) => [
        name,
        db
          .prepare(`SELECT * FROM "${name}"`)
          .all()
          .map((row) => JSON.stringify(Object.values(row)))
          .sort(),
      ]),
    )
  } finally {
    db.close()
  }
}

/** A fresh `rebuild` of the fixture's filmes-dados as it is now, into a
 * database of its own. */
const freshRebuild = async (fixture: Fixture): Promise<string> => {
  const database = join(fixture.root, 'rebuild.sqlite')
  await fixture.ok(rebuild, { FILMES_BANCO: database })
  return database
}

describe('reloadData', () => {
  test('a database built before the writes, reloaded, equals a fresh rebuild', async () => {
    const fixture = useFixture()
    // Teo's Trakt export is in the database the VPS gets...
    const { file } = await fixture.ok(
      importTrakt({
        person: 'teo',
        original: 'trakt.zip',
        content: traktZip(),
        author: AUTHOR,
      }),
    )
    const before = join(fixture.root, 'before.sqlite')
    copyFileSync(fixture.database, before)
    // ...and these writes happen after it was built.
    await fixture.ok(removeImport({ file, person: 'teo', author: AUTHOR }))
    await fixture.ok(personCreate({ name: 'Olga', aliases: ['Olguinha'] }))
    await fixture.ok(
      personState({
        person: 'bruno',
        text: 'adora filme de farol',
        source: 'conversa',
        reaction: 'like',
        target: 'tt9000101',
      }),
    )
    await fixture.ok(
      personSeen({ person: 'olga', film: 'tt9000102', rating: '4' }),
    )
    await fixture.ok(
      watchlistAdd({ person: 'olga', film: 'tt9000301', addedBy: 'bruno' }),
    )
    const { session } = await fixture.ok(
      recommendSession({ attendees: ['dono', 'bruno'] }),
    )
    await fixture.ok(
      watch('bruno', { film: 'tt9000103', rating: 7, text: 'Vidro.' }),
      {},
      { owner: 'bruno' },
    )
    await fixture.ok(
      watch('bruno', { film: 'tt9000104' }),
      {},
      { owner: 'bruno' },
    )

    const reload = await fixture.ok(reloadData, { FILMES_BANCO: before })

    expect(reload.people).toContain('olga')
    expect(reload.sessions).toContain(session.id)
    expect(tables(before)).toEqual(tables(await freshRebuild(fixture)))
  })

  test('without a database it is the missing_database error', async () => {
    const fixture = useFixture()

    const outcome = await fixture.run(reloadData, {
      FILMES_BANCO: join(fixture.root, 'none.sqlite'),
    })

    expect(outcome).toMatchObject({
      exitCode: 1,
      output: { error: { code: 'missing_database' } },
    })
  })
})

test('reload commits all stages together', async () => {
  const fixture = useFixture()
  let writes = 0
  await withObserver(
    {
      opened(name, db) {
        if (name !== 'filmes') return
        const exec = db.exec.bind(db)
        db.exec = (sql) => {
          if (sql === 'BEGIN IMMEDIATE') writes++
          exec(sql)
        }
      },
      gitFork() {
        throw new Error('Unexpected git call')
      },
    },
    () => fixture.ok(reloadData),
  )
  expect(writes).toBe(1)
})

test('a second reload leaves unchanged facts in place', async () => {
  const fixture = useFixture()
  await fixture.ok(
    personSeen({ person: 'bruno', film: 'tt9000102', rating: '4' }),
  )
  expect((await fixture.ok(reloadData)).people).toContain('bruno')
  using db = new DatabaseSync(fixture.database)
  db.exec(`CREATE TRIGGER keep_ratings BEFORE DELETE ON notas BEGIN
    SELECT RAISE(ABORT, 'unchanged rating'); END`)
  expect((await fixture.ok(reloadData)).people).toContain('bruno')
})

// The Diário's entries move into the Histórico (#1744, map #1740): the
// start-up reload turns every `diary/<slug>/<id>.md` into a `## Já vistos`
// line of hers with its day, Nota, Resenha, spoiler, "só eu" and Revisão,
// and the document goes. The watch keeps the entry's id: its Fato and its
// target (`diary:<id>`) stay, so Curtidas and comments still find it.
describe('the Diário entries move into the Histórico', () => {
  const entry = (
    fields: Record<string, string | number | boolean | null>,
    writeup = '',
  ) =>
    `---\n${Object.entries(fields)
      .map(([key, value]) => `${key}: ${value === null ? 'null' : value}\n`)
      .join('')}---\n${writeup}`

  /** Two entries of Bruno's, as the Diário wrote them. */
  const withEntries = (fixture: Fixture) => {
    fixture.docs.write(
      'diary/bruno/2026-11-15-1.md',
      entry(
        {
          film: 'tt9000401',
          title: 'Cais',
          watched: '2026-11-15',
          rating: 8,
          rewatched: true,
          spoiler: true,
          visibility: 'public',
          created: '2026-11-16',
        },
        'Lindo até o fim.\nO fim!\n',
      ),
    )
    fixture.docs.write(
      'diary/bruno/2026-11-18-1.md',
      entry({
        film: 'tt9000302',
        title: 'Outro',
        watched: null,
        rewatched: false,
        spoiler: false,
        visibility: 'private',
        created: '2026-11-18',
      }),
    )
  }

  const signUp = async (fixture: Fixture, sub: string, name: string) => {
    const result = await fixture.ok(
      signIn({ sub, email: `${sub}@example.org`, name }),
    )
    if (result.kind !== 'account') throw new Error('no account')
    const as: RunOptions = {
      account: result.account,
      owner: result.login.person,
    }
    return { person: result.login.person, as }
  }

  test('the reload turns each Diário entry into a watch of her Histórico, with its day, Nota, Resenha and marks, and the document goes', async () => {
    const fixture = useFixture()
    withEntries(fixture)
    await fixture.ok(reloadData)
    expect(fixture.docs.exists('diary')).toBe(false)
    expect(fixture.docs.read('people/bruno.md')).toContain(
      '· diário 2026-11-15-1',
    )
    const page = await fixture.ok(
      history({ person: 'bruno', viewer: 'bruno', limit: 100 }),
    )
    const open = page.items.find((item) => item.target === 'diary:2026-11-15-1')
    expect(open).toMatchObject({
      film: 'tt9000401',
      day: '2026-11-15',
      rating: 8,
      text: 'Lindo até o fim.\nO fim!',
      spoiler: true,
      rewatch: true,
      visibility: 'public',
      editable: true,
      source: { kind: 'app', name: 'diário' },
    })
    expect(open?.id).toMatch(/^diario:/)
    const private_ = page.items.find(
      (item) => item.target === 'diary:2026-11-18-1',
    )
    expect(private_).toMatchObject({
      film: 'tt9000302',
      rating: null,
      visibility: 'private',
    })
  })

  test('a second reload changes nothing: the entry is migrated once', async () => {
    const fixture = useFixture()
    withEntries(fixture)
    await fixture.ok(reloadData)
    const once = fixture.docs.read('people/bruno.md')
    await fixture.ok(reloadData)
    expect(fixture.docs.read('people/bruno.md')).toBe(once)
  })

  test('the migrated watch keeps its target: a Curtida on the entry still finds it', async () => {
    const fixture = useFixture()
    const olga = await signUp(fixture, 'olga', 'Olga')
    const ana = await signUp(fixture, 'ana', 'Ana')
    fixture.docs.write(
      `diary/${olga.person}/2026-11-15-1.md`,
      entry(
        {
          film: 'tt9000401',
          title: 'Cais',
          watched: '2026-11-15',
          rating: 8,
          rewatched: false,
          spoiler: false,
          visibility: 'public',
          created: '2026-11-16',
        },
        'Lindo.\n',
      ),
    )
    await fixture.ok(reloadData)
    await fixture.ok(heart({ target: 'diary:2026-11-15-1' }), {}, ana.as)
    const counts = await fixture.ok(
      socialCounts({ targets: ['diary:2026-11-15-1'], viewer: ana.person }),
    )
    expect(counts[0]).toMatchObject({
      target: 'diary:2026-11-15-1',
      hearts: 1,
      hearted: true,
    })
  })

  test('an entry that does not read stays, and the others still move', async () => {
    const fixture = useFixture()
    withEntries(fixture)
    const broken = 'diary/bruno/2026-11-19-1.md'
    fixture.docs.write(broken, entry({ film: 'tt9000401', rating: 'oito' }))

    await fixture.ok(reloadData)

    expect(fixture.docs.exists(broken)).toBe(true)
    expect(fixture.docs.exists('diary/bruno/2026-11-15-1.md')).toBe(false)
    expect(
      (
        await fixture.ok(history({ person: 'bruno', viewer: 'bruno' }))
      ).items.map((item) => item.target),
    ).toEqual(
      expect.arrayContaining(['diary:2026-11-15-1', 'diary:2026-11-18-1']),
    )
  })

  test('an entry of a Pessoa whose file is gone goes, and the log says so', async () => {
    const fixture = useFixture()
    const orphan = 'diary/ninguem/2026-11-15-1.md'
    fixture.docs.write(
      orphan,
      entry({
        film: 'tt9000401',
        title: 'Cais',
        watched: null,
        rewatched: false,
        spoiler: false,
        visibility: 'public',
        created: '2026-11-16',
      }),
    )
    const logged: string[] = []

    const logger = Logger.make(({ message }) => {
      logged.push(
        (Array.isArray(message) ? message : [message]).map(String).join(' '),
      )
    })

    await fixture.ok(reloadData.pipe(Effect.provide(Logger.layer([logger]))))

    expect(fixture.docs.exists(orphan)).toBe(false)
    expect(logged.join('\n')).toContain(orphan)
  })
})
