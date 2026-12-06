// `pnpm data:import`, `pnpm data:export` and `pnpm data:nightly` over the
// fixture's filmes-dados: the round trip, the nightly right after an import
// (the cutover's empty diff, #483), and the usage. The engine's own tests cover the refusals.
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { useFixture } from '../../packages/engine/test/fixture.ts'
import { runDataStore } from './data-store.ts'

const git = (cwd: string, ...args: string[]) => {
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

describe('data-store', () => {
  it('imports filmes-dados and exports it back', async () => {
    const fixture = useFixture()
    git(fixture.data, 'init', '--quiet', '-b', 'master')
    git(fixture.data, 'add', '--all')
    git(fixture.data, 'commit', '--quiet', '-m', 'initial')
    const usersDb = join(fixture.root, 'imported-users.sqlite')
    const out = join(fixture.root, 'exported')
    const printed: string[] = []
    const env = { FILMES_CONFIG: fixture.config }
    const print = (text: string) => printed.push(text)

    expect(
      await runDataStore({
        argv: ['import', fixture.data, usersDb],
        env,
        print,
      }),
    ).toBe(0)
    expect(
      await runDataStore({ argv: ['export', usersDb, out], env, print }),
    ).toBe(0)

    const [imported, exported] = printed.map(
      (text) => JSON.parse(text) as { files: number },
    )
    expect(imported?.files).toBe(exported?.files)
    expect(exported).toMatchObject({ written: imported?.files, removed: 0 })
    const someone = git(fixture.data, 'ls-files').split('\n')[0] ?? ''
    expect(readFileSync(join(out, someone))).toEqual(
      readFileSync(join(fixture.data, someone)),
    )
  })

  it('the nightly right after an import changes nothing in the clone and prints no content (#483)', async () => {
    const fixture = useFixture()
    git(fixture.data, 'init', '--quiet', '-b', 'master')
    git(fixture.data, 'add', '--all')
    git(fixture.data, 'commit', '--quiet', '-m', 'initial')
    const head = git(fixture.data, 'rev-parse', 'HEAD').trim()
    const usersDb = join(fixture.root, 'night-users.sqlite')
    const backups = join(fixture.root, 'night-backups')
    const printed: string[] = []
    const print = (text: string) => printed.push(text)
    const env = {
      FILMES_CONFIG: fixture.config,
      FILMES_HOJE: '2026-11-20',
      FILMES_USERS_DB: usersDb,
      FILMES_DADOS: fixture.data,
      FILMES_BACKUPS: backups,
      // The app's environment during the cutover: it does not stop these.
      FILMES_MAINTENANCE: '1',
    }

    expect(
      await runDataStore({
        argv: ['import', fixture.data, usersDb],
        env,
        print,
      }),
    ).toBe(0)
    expect(await runDataStore({ argv: ['nightly'], env, print })).toBe(0)

    const { files } = JSON.parse(printed[0] ?? '{}') as { files: number }
    expect(JSON.parse(printed[1] ?? '{}')).toEqual({
      date: '2026-11-20',
      backup: 'users-2026-11-20.sqlite',
      removed: 0,
      export: { files, written: 0, removed: 0 },
      changes: 0,
      commit: null,
      pending: 0,
      failures: 0,
    })
    expect(git(fixture.data, 'rev-parse', 'HEAD').trim()).toBe(head)
    expect(git(fixture.data, 'status', '--porcelain')).toBe('')
    expect(readdirSync(backups)).toEqual(['users-2026-11-20.sqlite'])
  })

  it('the nightly needs FILMES_USERS_DB', async () => {
    const printed: string[] = []

    const code = await runDataStore({
      argv: ['nightly'],
      env: {},
      print: (text) => printed.push(text),
    })

    expect(code).toBe(2)
    expect(printed.join('\n')).toContain('pnpm data:nightly')
  })

  it('prints the usage for anything else', async () => {
    const printed: string[] = []

    const code = await runDataStore({
      argv: ['import', 'only-one'],
      env: {},
      print: (text) => printed.push(text),
    })

    expect(code).toBe(2)
    expect(printed.join('\n')).toContain('pnpm data:import')
  })
})
