// The nightly backup of users.sqlite (#480): a `VACUUM INTO` copy kept by
// day and by week, then the export into the clone of filmes-dados, one
// commit with the messages of the `changes` since the last one, and the
// push. The remote is a bare repository in the test's folder. The test
// picks its store itself (the sqlite one), so it runs on the `git` project
// only.

import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  DataStore,
  importData,
  nightlyBackup,
  nightlyDelay,
  type Author,
  type Outcome,
  type Vars,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const IARA: Author = { name: 'Iara', email: 'iara@example.org' }
const BRUNO: Author = { name: 'Bruno', email: 'bruno@example.org' }

const git = (cwd: string, ...args: string[]): string => {
  const env: Record<string, string | undefined> = {}
  for (const [name, value] of Object.entries(process.env))
    if (!name.startsWith('GIT_')) env[name] = value
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...env,
      GIT_AUTHOR_NAME: 'Setup',
      GIT_AUTHOR_EMAIL: 'setup@example.org',
      GIT_COMMITTER_NAME: 'Setup',
      GIT_COMMITTER_EMAIL: 'setup@example.org',
      GIT_CONFIG_NOSYSTEM: '1',
    },
  })
}

interface Night {
  readonly remote: string
  readonly backups: string
  readonly vars: Vars
}

/** The fixture's filmes-dados committed and pushed to a bare remote, and
 * imported into a users.sqlite of the test's own: the VPS after the
 * cutover. */
const nightOn = async (fixture: Fixture): Promise<Night> => {
  const remote = join(fixture.root, 'remote.git')
  git(fixture.root, 'init', '--quiet', '--bare', '-b', 'master', remote)
  git(fixture.data, 'init', '--quiet', '-b', 'master')
  git(fixture.data, 'add', '--all')
  git(fixture.data, 'commit', '--quiet', '-m', 'initial')
  git(fixture.data, 'remote', 'add', 'origin', remote)
  git(fixture.data, 'push', '--quiet', '-u', 'origin', 'master')
  const backups = join(fixture.root, 'backups')
  const vars: Vars = {
    FILMES_DATA_STORE: 'sqlite',
    FILMES_USERS_DB: join(fixture.root, 'night-users.sqlite'),
    FILMES_BACKUPS: backups,
    FILMES_DATA_REMOTE: remote,
  }
  await fixture.ok(importData(fixture.data), vars)
  return { remote, backups, vars }
}

const write = (author: Author, message: string, path: string, text: string) =>
  Effect.flatMap(DataStore, (store) =>
    store.transaction({ author, message }, () => store.write(path, text)),
  )

/** The remote's commits, newest first: `author <email>|subject|body`. */
const remoteLog = (remote: string): string[] =>
  git(remote, 'log', '--format=%an <%ae>|%s|%b%x00', 'master')
    .split('\0')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '')

const errorOf = (outcome: Outcome<unknown>) => {
  expect(outcome.exitCode).not.toBe(0)
  return (outcome.output as { error: { code: string; message: string } }).error
}

describe('the nightly export to filmes-dados', () => {
  test('one commit with the messages of both writes, pushed; nothing the second time', async () => {
    const fixture = useFixture()
    const { remote, backups, vars } = await nightOn(fixture)
    await fixture.ok(
      write(IARA, 'veto iara: terror', 'people/zz-iara-note.md', 'oi\n'),
      vars,
    )
    await fixture.ok(
      write(BRUNO, 'skip bruno: Cais 2', 'people/zz-bruno-note.md', 'olá\n'),
      vars,
    )

    const first = await fixture.ok(nightlyBackup, vars)

    const log = remoteLog(remote)
    expect(log).toHaveLength(2)
    const [subject, body] = log[0]!.split('|').slice(1)
    expect(log[0]).toMatch(/^filmes <>\|/)
    expect(subject).toBe('nightly export 2026-11-20')
    expect(body).toContain('Iara: veto iara: terror')
    expect(body).toContain('Bruno: skip bruno: Cais 2')
    expect(body).not.toContain('@example.org')
    expect(git(remote, 'show', 'master:people/zz-bruno-note.md')).toBe('olá\n')
    expect(first).toMatchObject({
      date: '2026-11-20',
      export: { written: 2, removed: 0 },
      push: { enabled: true, pending: 0, failures: 0 },
    })
    expect(first.commit).toBe(git(remote, 'rev-parse', 'master').trim())

    const second = await fixture.ok(nightlyBackup, vars)

    expect(remoteLog(remote)).toHaveLength(2)
    expect(second).toMatchObject({ commit: null, changes: 0 })
    // The same day's copy is replaced.
    expect(readdirSync(backups)).toEqual(['users-2026-11-20.sqlite'])
  })

  test('lists only the changes after the last export', async () => {
    const fixture = useFixture()
    const { remote, vars } = await nightOn(fixture)
    await fixture.ok(write(IARA, 'first night', 'a.md', '1\n'), vars)
    await fixture.ok(nightlyBackup, vars)
    await fixture.ok(write(BRUNO, 'second night', 'a.md', '2\n'), vars)

    const night = await fixture.ok(nightlyBackup, vars)

    expect(night.changes).toBe(1)
    const body = remoteLog(remote)[0]!.split('|')[2]
    expect(body).toContain('Bruno: second night')
    expect(body).not.toContain('first night')
  })

  test('keeps the commit when the push fails, and says so', async () => {
    const fixture = useFixture()
    const { vars } = await nightOn(fixture)
    await fixture.ok(write(IARA, 'veto', 'a.md', '1\n'), vars)
    const nowhere = { ...vars, FILMES_DATA_REMOTE: join(fixture.root, 'x.git') }

    const night = await fixture.ok(nightlyBackup, nowhere)

    expect(night.commit).not.toBeNull()
    expect(night.push).toMatchObject({ enabled: true, pending: 1 })
    expect(night.push.failures).toBeGreaterThanOrEqual(1)
    expect(night.push.lastError).toMatch(/git push exited with/)
  })

  test('needs filmes-dados to be a git repository', async () => {
    const fixture = useFixture()
    const vars: Vars = {
      FILMES_DATA_STORE: 'sqlite',
      FILMES_USERS_DB: join(fixture.root, 'night-users.sqlite'),
      FILMES_BACKUPS: join(fixture.root, 'backups'),
    }

    const error = errorOf(await fixture.run(nightlyBackup, vars))

    expect(error.code).toBe('missing_data')
  })

  test('needs the sqlite store', async () => {
    const fixture = useFixture()

    const error = errorOf(
      await fixture.run(nightlyBackup, {
        FILMES_DATA_STORE: 'git',
        FILMES_BACKUPS: join(fixture.root, 'backups'),
      }),
    )

    expect(error.code).toBe('invalid_usage')
  })
})

describe('the nightly copies of users.sqlite', () => {
  test('keeps the 7 newest days and the newest copy of the 4 weeks before them', async () => {
    const fixture = useFixture()
    const { backups, vars } = await nightOn(fixture)
    mkdirSync(backups, { recursive: true })
    for (let day = 1; day <= 19; day++)
      writeFileSync(
        join(backups, `users-2026-11-${String(day).padStart(2, '0')}.sqlite`),
        'old',
      )
    for (let day = 10; day <= 31; day++)
      writeFileSync(join(backups, `users-2026-10-${day}.sqlite`), 'old')
    writeFileSync(join(backups, 'notes.txt'), 'not a copy')

    const night = await fixture.ok(nightlyBackup, {
      ...vars,
      FILMES_HOJE: '2026-11-20',
    })

    expect(readdirSync(backups).sort()).toEqual([
      'notes.txt',
      // The newest copy of each week (from Monday) before the seven days.
      'users-2026-10-25.sqlite',
      'users-2026-11-01.sqlite',
      'users-2026-11-08.sqlite',
      'users-2026-11-13.sqlite',
      // The seven newest.
      'users-2026-11-14.sqlite',
      'users-2026-11-15.sqlite',
      'users-2026-11-16.sqlite',
      'users-2026-11-17.sqlite',
      'users-2026-11-18.sqlite',
      'users-2026-11-19.sqlite',
      'users-2026-11-20.sqlite',
    ])
    expect(night.backup).toBe(join(backups, 'users-2026-11-20.sqlite'))
    expect(night.removed).toHaveLength(42 - 11)
    const copy = new DatabaseSync(night.backup, { readOnly: true })
    try {
      const row = copy.prepare('SELECT count(*) AS n FROM documents').get()
      expect(Number(row?.['n'])).toBeGreaterThan(0)
    } finally {
      copy.close()
    }
  })
})

describe('when the nightly runs', () => {
  const at = (iso: string) => Date.parse(iso)
  const HOUR = 3_600_000

  test('waits for the next 04:00 in São Paulo', () => {
    expect(nightlyDelay(at('2026-11-20T03:00:00-03:00'))).toBe(HOUR)
    expect(nightlyDelay(at('2026-11-20T05:00:00-03:00'))).toBe(23 * HOUR)
    expect(nightlyDelay(at('2026-11-20T23:30:00-03:00'))).toBe(4.5 * HOUR)
  })

  test('at 04:00 sharp, waits for the next day', () => {
    expect(nightlyDelay(at('2026-11-20T04:00:00-03:00'))).toBe(24 * HOUR)
  })
})
