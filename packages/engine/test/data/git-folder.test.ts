// What only the git store does, seen through each area's operations:
// filmes-dados as a folder that may be missing, and as a repository that
// takes a commit per write. The sqlite store has neither, so this file runs
// on the `git` project only (`vite.config.ts`). The store's own writes,
// stash and push are in ../data-store-git.test.ts.

import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  deleteMyAccount,
  ownerByEmail,
  personReport,
  readPeople,
  rebuild,
  recommendSession,
  signIn,
  Sqlite,
  type EngineServices,
  type Run,
  type Vars,
} from '../../src/index.ts'
import { doc, useFixture, type Fixture } from '../fixture.ts'

const errorOf = async <A, E>(
  fixture: Fixture,
  effect: Effect.Effect<A, E, EngineServices | Run>,
  vars?: Vars,
) => {
  const outcome = await fixture.run(effect, vars)
  if (outcome.exitCode === 0) throw new Error('expected an error')
  return { exitCode: outcome.exitCode, ...outcome.output.error }
}

describe('without filmes-dados', () => {
  test('a rebuild without FILMES_DADOS says what is missing', async () => {
    const fixture = useFixture()
    rmSync(fixture.database)

    const error = await errorOf(fixture, rebuild, { FILMES_DADOS: undefined })

    expect(error.code).toBe('missing_config')
    expect(error.message).toContain('FILMES_DADOS')
    expect(existsSync(fixture.database)).toBe(false)
    expect(
      readdirSync(fixture.root).filter((f) => f.endsWith('.novo')),
    ).toEqual([])
  })

  test('the login directory finds no one', async () => {
    const fixture = useFixture()

    expect(
      await fixture.ok(ownerByEmail('bruno@example.org'), {
        FILMES_DADOS: join(fixture.root, 'nowhere'),
      }),
    ).toBeNull()
  })

  test('reading the Pessoas is missing_data', async () => {
    const fixture = useFixture()
    rmSync(fixture.data, { recursive: true })

    expect(await errorOf(fixture, readPeople)).toEqual({
      exitCode: 1,
      code: 'missing_data',
      message: `repo de dados não encontrado em ${fixture.data}`,
    })
  })
})

describe('filmes-dados as a folder', () => {
  // Outside a git repository the git store keeps a file whose sync
  // failed; the sqlite store rolls it back with the database.
  test('a sync the database refuses keeps the file and asks for a rebuild', async () => {
    const fixture = useFixture()
    await fixture.ok(
      Effect.gen(function* () {
        yield* (yield* Sqlite).write((db) => db.exec('DROP TABLE relatos'))
      }),
    )

    const error = await errorOf(
      fixture,
      personReport({ person: 'teo', text: 'odeia filme lento' }),
    )

    expect(error).toEqual({
      exitCode: 1,
      code: 'outdated_database',
      message:
        'o arquivo da Pessoa foi salvo, mas o banco não aceitou a mudança (no such table: relatos): rode `reconstruir`',
    })
    expect(fixture.docs.read(doc('people', 'teo.md'))).toContain(
      '"odeia filme lento"',
    )
  })
})

describe('filmes-dados as a git repository', () => {
  const gitIn = (cwd: string, ...args: string[]) => {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8' })
    if (result.status !== 0) throw new Error(result.stderr)
    return result.stdout
  }

  test('opening a Session is one commit by the Dono', async () => {
    const fixture = useFixture()
    gitIn(fixture.data, 'init', '--quiet', '-b', 'master')
    gitIn(fixture.data, 'add', '--all')
    gitIn(
      fixture.data,
      '-c',
      'user.name=x',
      '-c',
      'user.email=x@x',
      'commit',
      '--quiet',
      '-m',
      'initial',
    )

    await fixture.ok(recommendSession({ attendees: ['dono', 'iara'] }))

    expect(
      gitIn(fixture.data, 'log', '-1', '--format=%an|%s', '--name-only').trim(),
    ).toBe(
      'Bruno|open session 2026-11-20 (bruno, iara)\n\nsessions/2026-11-20-iara.md',
    )
  })

  test('deleteMyAccount refuses: every write there is a commit kept in the history', async () => {
    const fixture = useFixture()
    const ana = await fixture.ok(
      signIn({ sub: 'ana', email: 'ana@example.org', name: 'Ana' }),
    )
    if (ana.kind !== 'account') throw new Error('no account')

    const outcome = await fixture.run(
      deleteMyAccount({ confirm: 'ana' }),
      {},
      { account: ana.account },
    )

    expect(outcome.output).toMatchObject({
      error: { code: 'invalid_usage', reason: 'git_store' },
    })
    expect(fixture.docs.exists('people/ana.md')).toBe(true)
  })
})
