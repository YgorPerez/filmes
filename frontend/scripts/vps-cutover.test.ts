// The cutover of the data store to users.sqlite and back (#483), against
// the same fake VPS as `vps.test.ts`; split from it to keep each file under
// its test time ceiling.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { ADDONS, type StoreStep } from './deploy-plan.ts'
import {
  aDataRemote,
  aVps,
  commitElsewhere,
  git,
  KEY,
  NO_BASH,
  proxyTo,
  SHA_1,
} from './vps-test-kit.ts'

describe.skipIf(NO_BASH)('the cutover to users.sqlite (#483)', () => {
  /** A VPS live on the git store, with its clone of filmes-dados. */
  function onGit() {
    const vps = aVps()
    const remote = aDataRemote()
    vps.publish(SHA_1, { remote, key: KEY })
    vps.calls()
    vps.log.length = 0
    const clone = join(vps.paths.data, 'filmes-dados')
    const appEnv = () => vps.read(join(vps.paths.folder, 'app.env')) ?? ''
    return { ...vps, remote, clone, appEnv }
  }

  it('runs maintenance, pull, import, sqlite, nightly and open, and prints counts, not content', () => {
    const vps = onGit()
    const head = git(vps.clone, 'rev-parse', 'HEAD').trim()

    vps.store('maintenance')
    expect(vps.envFile('filmes-app')).toContain('FILMES_MAINTENANCE=1\n')
    expect(vps.live().include).toBe(proxyTo(3092, SHA_1))

    vps.store('pull')
    vps.store('import')
    const tree = git(vps.clone, 'rev-parse', 'HEAD^{tree}').trim()
    expect(vps.read(join(vps.paths.data, 'cutover-head'))).toBe(
      `${head} ${tree}\n`,
    )

    vps.store('sqlite')
    expect(vps.envFile('filmes-app')).toContain('FILMES_DATA_STORE=sqlite\n')
    expect(vps.envFile('filmes-app')).toContain('FILMES_MAINTENANCE=1\n')

    vps.store('nightly')
    vps.store('open')

    expect(vps.appEnv()).toContain('FILMES_DATA_STORE=sqlite\n')
    expect(vps.appEnv()).toContain('FILMES_USERS_DB=/data/users.sqlite\n')
    expect(vps.appEnv()).not.toContain('FILMES_MAINTENANCE')
    expect(vps.envFile('filmes-app')).not.toContain('FILMES_MAINTENANCE')
    expect(vps.live().app?.image).toBe(`filmes-app:sha-${SHA_1}`)
    expect(
      vps.throwaway().filter((image) => image !== ADDONS.comet.image),
    ).toEqual(Array(3).fill(`filmes-app:sha-${SHA_1}`))
    const short = head.slice(0, 7)
    expect(vps.log.filter((l) => /files|documents|diff/.test(l))).toEqual([
      `filmes-dados at ${short}, in step with its remote: 2 files (it was 0 commits behind).`,
      `Before: filmes-dados at ${short}, 2 files.\nAfter: users.sqlite has 2 documents, from ${short}.`,
      expect.stringMatching(
        new RegExp(
          `^Nightly: \\{"commit":"[0-9a-f]{40}"\\}\\nEmpty diff: the export is the tree imported from ${short}, 2 files\\.$`,
        ),
      ),
    ])
    // The nightly made a new root over the imported commit (#917).
    expect(git(vps.clone, 'rev-parse', 'HEAD').trim()).not.toBe(head)
    expect(git(vps.clone, 'rev-parse', 'HEAD^{tree}').trim()).toBe(tree)
    expect(
      vps
        .calls()
        .filter((c) => c.startsWith('node '))
        .map((c) => c.split(' ').slice(1, 3).join(' ')),
    ).toEqual([
      '/app/ops/data-store.mjs import',
      '/app/ops/data-store.mjs nightly',
    ])
  })

  it('the pull fast-forwards a clone behind its remote', () => {
    const vps = onGit()
    commitElsewhere(vps.remote)

    vps.store('pull')

    expect(vps.log.join('\n')).toContain('3 files (it was 1 commits behind)')
    expect(git(vps.clone, 'status', '--porcelain')).toBe('')
  })

  it('the pull waits for commits the remote lacks, and refuses changes outside a commit', () => {
    const vps = onGit()
    writeFileSync(join(vps.clone, 'people', 'dora.md'), 'dora\n')

    expect(() => vps.store('pull')).toThrow(
      'filmes-dados has changes outside a commit; nothing was imported.',
    )

    git(vps.clone, 'add', '--all')
    git(vps.clone, 'commit', '--quiet', '-m', 'dora')
    expect(() => vps.store('pull')).toThrow(
      'filmes-dados has 1 commits its remote lacks',
    )
  })

  it('an import that takes fewer documents than files stops, with no head kept for the nightly', () => {
    const vps = onGit()
    vps.breakWith('import-short')

    expect(() => vps.store('import')).toThrow(
      "users.sqlite took 1 documents of 2 files: run the rollback's export before anything else.",
    )
    expect(vps.read(join(vps.paths.data, 'cutover-head'))).toBeNull()
    expect(() => vps.store('nightly')).toThrow(
      'No import to compare with: run the import step first.',
    )
  })

  it('a second import is refused by the engine, and the step stops', () => {
    const vps = onGit()
    vps.store('import')

    expect(() => vps.store('import')).toThrow(
      'data:import refused: {"error":{"code":"invalid_usage","message":"users.sqlite já tem documentos"}}',
    )
  })

  it('a nightly export that differs from the import stops and says to roll back', () => {
    const vps = onGit()
    vps.store('import')
    vps.breakWith('nightly-differs')
    const imported = git(vps.clone, 'rev-parse', 'HEAD').trim().slice(0, 7)
    const tree = git(vps.clone, 'rev-parse', 'HEAD^{tree}').trim().slice(0, 7)

    expect(() => vps.store('nightly')).toThrow(
      new RegExp(
        `the nightly committed the tree [0-9a-f]{7} at [0-9a-f]{7,}, not the tree ${tree} imported from ${imported}\\. Roll back \\(maintenance, export, git\\)\\.`,
      ),
    )
  })

  it('the rollback exports users.sqlite into the clone as one commit, pushes it and goes back to git', () => {
    const vps = onGit()
    for (const step of ['maintenance', 'pull', 'import', 'sqlite'] as const)
      vps.store(step)
    vps.vps.run(`echo written-after-the-cutover > "$STATE/exported"\n`)

    vps.store('maintenance')
    vps.store('export')
    vps.store('git')

    expect(git(vps.clone, 'log', '-1', '--format=%an <%ae> %s')).toBe(
      'filmes <> store rollback: export of users.sqlite\n',
    )
    expect(git(vps.remote, 'rev-parse', 'master')).toBe(
      git(vps.clone, 'rev-parse', 'HEAD'),
    )
    expect(vps.appEnv()).toContain('FILMES_DATA_STORE=git\n')
    expect(vps.appEnv()).not.toContain('FILMES_MAINTENANCE')
    expect(vps.envFile('filmes-app')).toContain('FILMES_DATA_STORE=git\n')
    expect(vps.log.join('\n')).toContain('3 files, pushed.')
  })

  it('a step that is not one stops before the VPS', () => {
    const vps = onGit()

    expect(() => vps.store('everything' as StoreStep)).toThrow(
      '"everything" is not a step: maintenance, pull, import, sqlite, nightly, open, export, git.',
    )
    expect(vps.calls()).toEqual([])
  })

  it('with no app live, a step stops and app.env says nothing new', () => {
    const vps = aVps()

    expect(() => vps.store('pull')).toThrow('No app is live on the VPS')
    expect(vps.throwaway()).toEqual([])
  })
})
