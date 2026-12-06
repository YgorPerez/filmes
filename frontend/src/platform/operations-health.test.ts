import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vite-plus/test'
import {
  importData,
  makeEngine,
  nightlyBackup,
  personCreate,
} from '@filmes/engine'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { health, operationsFromEngine, pushAlert } from './operations'

async function probe(vars: Record<string, string | undefined>) {
  const engine = makeEngine(vars)
  try {
    const response = await health(engine)
    return { status: response.status, body: await response.text() }
  } finally {
    await engine.dispose()
  }
}

describe('health', () => {
  it('is ok on a database this schema built', async () => {
    const fixture = useFixture()
    expect(await probe(fixture.vars)).toEqual({ status: 200, body: 'ok\n' })
  })

  it('says the database is outdated when another schema built it', async () => {
    const fixture = useFixture()
    const db = new DatabaseSync(fixture.database)
    db.exec('PRAGMA user_version = 0')
    db.close()
    expect(await probe(fixture.vars)).toEqual({
      status: 503,
      body: 'banco-desatualizado\n',
    })
  })

  it('says there is no database before the first publish', async () => {
    const fixture = useFixture()
    expect(
      await probe({
        ...fixture.vars,
        FILMES_BANCO: join(fixture.root, 'none.sqlite'),
      }),
    ).toEqual({ status: 503, body: 'sem-banco\n' })
  })

  it('is ok on a users.sqlite it can read, even an empty one (#483)', async () => {
    const fixture = useFixture()
    const vars = {
      ...fixture.vars,
      FILMES_DATA_STORE: 'sqlite',
      FILMES_USERS_DB: join(fixture.root, 'health-users.sqlite'),
    }
    expect(await probe(vars)).toEqual({ status: 200, body: 'ok\n' })
  })

  it('says the user data is unreadable when users.sqlite is not a database (#483)', async () => {
    const fixture = useFixture()
    const broken = join(fixture.root, 'broken-users.sqlite')
    writeFileSync(broken, 'not a database, only text long enough to be read')
    expect(
      await probe({
        ...fixture.vars,
        FILMES_DATA_STORE: 'sqlite',
        FILMES_USERS_DB: broken,
      }),
    ).toEqual({ status: 503, body: 'sem-dados\n' })
  })
})

const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    'git',
    [
      '-c',
      'user.name=fixture',
      '-c',
      'user.email=fixture@example.org',
      ...args,
    ],
    { cwd, encoding: 'utf8' },
  )

describe('the nightly export’s push (#480)', () => {
  it('shows in the admin banner while it keeps failing', async () => {
    const fixture = useFixture()
    git(fixture.data, 'init', '--quiet', '-b', 'master')
    git(fixture.data, 'add', '--all')
    git(fixture.data, 'commit', '--quiet', '-m', 'initial')
    const engine = makeEngine({
      ...fixture.vars,
      FILMES_DATA_STORE: 'sqlite',
      FILMES_USERS_DB: join(fixture.root, 'night-users.sqlite'),
      FILMES_BACKUPS: join(fixture.root, 'backups'),
      FILMES_DATA_REMOTE: join(fixture.root, 'nowhere.git'),
    })
    try {
      expect((await engine.run(importData(fixture.data))).exitCode).toBe(0)
      const wrote = await engine.run(personCreate({ name: 'Noturna' }))
      expect(wrote.exitCode).toBe(0)
      const night = await engine.run(nightlyBackup)
      expect(night.exitCode).toBe(0)
      const ops = operationsFromEngine(engine)
      await ops.push()
      await ops.push()
      const alert = await pushAlert({ admin: true }, ops)
      expect(alert).toMatchObject({ enabled: true, alert: true })
      expect(alert?.queued[0]).toBe('nightly export 2026-11-20')
      expect(await pushAlert({ admin: false }, ops)).toBeNull()
    } finally {
      await engine.dispose()
    }
  })
})
