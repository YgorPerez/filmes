// `pnpm data:import` and `pnpm data:export` over the fixture's filmes-dados:
// the round trip, and the usage. The engine's own tests cover the refusals.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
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
