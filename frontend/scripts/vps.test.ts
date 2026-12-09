// The deploy against a fake VPS (`fake-vps.ts`): the same plan that goes
// over SSH, run in a bash, with no real Docker or Nginx. The fake VPS already
// serves temestudo, as the real one does.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { fakeFrontend, fakeVps, NEIGHBOUR_CONTAINERS } from './fake-vps.ts'
import type { DataRepo } from './deploy-plan.ts'
import type { StoreStep } from './deploy-plan.ts'
import type { SocialPart } from './deploy-plan.ts'
import {
  dataRepoFrom,
  publish,
  rollback,
  social,
  socialArgs,
  store,
  targetFrom,
} from './vps.ts'

const SHA_1 = 'aaaaaaa'
const SHA_2 = 'bbbbbbb'
const SHA_3 = 'ccccccc'

/** The include that tells Nginx the app's port. */
const proxyTo = (port: number) =>
  `# 127.0.0.1:${port}\nproxy_pass http://filmes_${port};\n`

function aVps() {
  const vps = fakeVps()
  const log: string[] = []
  const say = (line: string) => log.push(line)
  const neighbourBefore = vps.neighbour()
  return {
    ...vps,
    log,
    neighbourBefore,
    publish: (sha: string, dataRepo?: DataRepo) =>
      publish({
        output: fakeFrontend(sha),
        sha,
        dataRepo,
        vps: vps.vps,
        paths: vps.paths,
        say,
      }),
    rollback: (sha?: string) =>
      rollback({ sha, vps: vps.vps, paths: vps.paths, say }),
    store: (step: StoreStep) =>
      store({ step, vps: vps.vps, paths: vps.paths, say }),
    social: (
      part: SocialPart,
      options: { apply?: boolean; account?: string } = {},
    ) => social({ part, ...options, vps: vps.vps, paths: vps.paths, say }),
    /** What is live: the include's port, and the app's image and port. */
    live: () => ({
      include: vps.read(vps.paths.include),
      app: vps.container('filmes-app'),
    }),
  }
}

/** The VPS tests run the plan in a bash, which Windows lacks. */
const NO_BASH = process.platform === 'win32'

describe.skipIf(NO_BASH)('the deploy on the VPS', () => {
  it('the first deploy starts the app on the first port, with the volume, and installs the vhost', () => {
    const vps = aVps()

    vps.publish(SHA_1)

    expect(vps.live()).toEqual({
      include: proxyTo(3091),
      app: {
        image: `filmes-app:sha-${SHA_1}`,
        port: '3091',
        volume: `${vps.paths.data}:/data`,
        running: true,
      },
    })
    expect(vps.read(vps.paths.vhost)).toBe(`filmes.conf ${SHA_1}\n`)
    const { sitesEnabled, folder, data } = vps.paths
    expect(vps.read(join(sitesEnabled, 'filmes.conf'))).not.toBeNull()
    expect(vps.read(join(folder, 'live'))).toBe(`${SHA_1}\n`)
    expect(vps.read(join(folder, 'previous'))).toBeNull()
    expect(vps.calls()).toContain(`chown 1000:1000 ${data} ${data}/db`)
  })

  it("leaves temestudo's containers, images, vhost and the default site alone", () => {
    const vps = aVps()

    vps.publish(SHA_1)
    vps.publish(SHA_2)
    vps.publish(SHA_3)
    vps.rollback()

    expect(vps.neighbour()).toEqual(vps.neighbourBefore)
    for (const [name, image, port] of NEIGHBOUR_CONTAINERS) {
      expect(vps.container(name)).toEqual({
        image,
        port,
        volume: '',
        running: true,
      })
      expect(vps.images()).toContain(image)
    }
    expect(vps.containers().sort()).toEqual([
      'filmes-app',
      'saude-app',
      'temestudo-app',
      'temestudo-stats',
    ])
  })
})

describe.skipIf(NO_BASH)('the app on the 1 vCPU, 3.9 GB VPS', () => {
  it('runs with a memory limit and a V8 heap under it', () => {
    const vps = aVps()

    vps.publish(SHA_1)

    const run = vps
      .calls()
      .find((call) => call.startsWith('docker run -d --name filmes-app-next'))
    expect(run).toContain('--memory 1536m --memory-swap 2560m')
    expect(vps.variables('filmes-app')).toContain(
      'NODE_OPTIONS=--max-old-space-size=1024',
    )
  })

  it('a VPS still on the include of before swaps to the other port, through its upstream', () => {
    const vps = aVps()
    vps.publish(SHA_1)
    writeFileSync(vps.paths.include, 'proxy_pass http://127.0.0.1:3091;\n')

    vps.publish(SHA_2)

    expect(vps.live()).toMatchObject({
      include: proxyTo(3092),
      app: { image: `filmes-app:sha-${SHA_2}`, port: '3092', running: true },
    })
  })
})

describe.skipIf(NO_BASH)('the next deploys on the VPS', () => {
  it('the log says how long each step took, and the total', () => {
    const vps = aVps()

    vps.publish(SHA_1)

    const times = vps.log.filter((l) => /took|Total/.test(l))
    expect(times.map((l) => l.replace(/[\d.]+ s/, 'N s'))).toEqual([
      'Upload took N s.',
      'Image took N s.',
      'Volume took N s.',
      'Swap took N s.',
      'Total: N s.',
    ])
  })

  it('the next deploy starts on the other port, reloads Nginx and stops the old one', () => {
    const vps = aVps()
    vps.publish(SHA_1)
    vps.calls()

    vps.publish(SHA_2)

    expect(vps.live()).toMatchObject({
      include: proxyTo(3092),
      app: { image: `filmes-app:sha-${SHA_2}`, port: '3092', running: true },
    })
    expect(vps.read(join(vps.paths.folder, 'previous'))).toBe(`${SHA_1}\n`)
    const calls = vps.calls()
    const reload = calls.indexOf('systemctl reload nginx')
    const stop = calls.indexOf('docker stop --timeout 30 filmes-app')
    expect(reload).toBeGreaterThan(-1)
    // The old one only stops after Nginx already passes to the new one.
    expect(stop).toBeGreaterThan(reload)
  })

  it('the third deploy goes back to the first port and deletes the images before the previous one', () => {
    const vps = aVps()
    vps.publish(SHA_1)
    vps.publish(SHA_2)

    vps.publish(SHA_3)

    expect(vps.live().include).toBe(proxyTo(3091))
    expect(vps.images()).toEqual([
      ...NEIGHBOUR_CONTAINERS.map(([, image]) => image),
      `filmes-app:sha-${SHA_2}`,
      `filmes-app:sha-${SHA_3}`,
    ])
  })
})

describe.skipIf(NO_BASH)('rolling back on the VPS', () => {
  it('rolling back without a SHA swaps to the previous deploy, without touching the vhost', () => {
    const vps = aVps()
    vps.publish(SHA_1)
    vps.publish(SHA_2)

    vps.rollback()

    expect(vps.live()).toMatchObject({
      include: proxyTo(3091),
      app: { image: `filmes-app:sha-${SHA_1}`, port: '3091', running: true },
    })
    expect(vps.read(vps.paths.vhost)).toBe(`filmes.conf ${SHA_2}\n`)
    expect(vps.read(join(vps.paths.folder, 'previous'))).toBe(`${SHA_2}\n`)
    expect(vps.log).toContain(`Rolling back to sha-${SHA_1}.`)
  })

  it('rolling back to a SHA the VPS did not keep leaves what is live alone', () => {
    const vps = aVps()
    vps.publish(SHA_1)
    const before = vps.live()

    expect(() => vps.rollback('deadbee')).toThrow(
      'The VPS does not have the image filmes-app:sha-deadbee.',
    )
    expect(vps.live()).toEqual(before)
  })

  it('rolling back with no previous deploy asks for the SHA', () => {
    const vps = aVps()
    vps.publish(SHA_1)

    expect(() => vps.rollback()).toThrow('give the SHA')
  })

  it('a SHA that could break out of the script stops the deploy before the VPS', () => {
    const vps = aVps()

    expect(() => vps.publish('abc; rm -rf /')).toThrow('is not a SHA')
    expect(vps.calls()).toEqual([])
  })
})

describe.skipIf(NO_BASH)('a deploy on the VPS that fails', () => {
  it('a new container that does not answer goes, and the old one stays live', () => {
    const vps = aVps()
    vps.publish(SHA_1)
    const before = vps.live()
    vps.calls()
    vps.breakWith('app-does-not-answer')

    expect(() => vps.publish(SHA_2)).toThrow(
      /The new app did not answer on \/ at port 3092.*the log of filmes-app-next/s,
    )
    expect(vps.live()).toEqual(before)
    expect(vps.containers()).not.toContain('filmes-app-next')
    expect(vps.calls()).not.toContain('systemctl reload nginx')
    expect(vps.read(vps.paths.vhost)).toBe(`filmes.conf ${SHA_1}\n`)
  })

  it('an nginx -t that refuses undoes the new configuration, and the old one stays live', () => {
    const vps = aVps()
    vps.publish(SHA_1)
    const before = vps.live()
    vps.calls()
    vps.breakWith('nginx-refuses')

    expect(() => vps.publish(SHA_2)).toThrow(
      /unknown directive.*nginx -t refused the new configuration/s,
    )
    expect(vps.live()).toEqual(before)
    expect(vps.containers()).not.toContain('filmes-app-next')
    expect(vps.calls()).not.toContain('systemctl reload nginx')
    for (const [name, target] of vps.paths.config)
      expect(vps.read(target)).toBe(`${name} ${SHA_1}\n`)
  })

  it('an nginx -t that refuses the first deploy leaves no filmes vhost at all', () => {
    const vps = aVps()
    vps.breakWith('nginx-refuses')

    expect(() => vps.publish(SHA_1)).toThrow(/nginx -t refused/)
    expect(vps.live()).toEqual({ include: null, app: null })
    for (const [, target] of vps.paths.config)
      expect(vps.read(target)).toBeNull()
    expect(vps.read(join(vps.paths.sitesEnabled, 'filmes.conf'))).toBeNull()
    expect(vps.neighbour()).toEqual(vps.neighbourBefore)
  })
})

/** A fake deploy key: the shape of one, no real key. */
const KEY =
  '-----BEGIN OPENSSH PRIVATE KEY-----\nZmFrZQ==\n-----END OPENSSH PRIVATE KEY-----\n'

/** git with a fixed author and none of the caller's `GIT_*`. */
function git(cwd: string, ...args: string[]) {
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
    },
  })
}

/** A bare repository standing for filmes-dados' remote, with one commit of
 * two files. */
function aDataRemote() {
  const root = mkdtempSync(join(tmpdir(), 'data-remote-'))
  const remote = join(root, 'filmes-dados.git')
  git(root, 'init', '--quiet', '--bare', '-b', 'master', remote)
  const work = join(root, 'work')
  git(root, 'init', '--quiet', '-b', 'master', work)
  mkdirSync(join(work, 'people'))
  writeFileSync(join(work, 'people', 'ana.md'), 'ana\n')
  writeFileSync(join(work, 'people', 'bia.md'), 'bia\n')
  git(work, 'add', '--all')
  git(work, 'commit', '--quiet', '-m', 'initial')
  git(work, 'push', '--quiet', remote, 'master')
  return remote
}

/** A commit on the remote that the VPS's clone has not fetched. */
function commitElsewhere(remote: string) {
  const work = mkdtempSync(join(tmpdir(), 'data-elsewhere-'))
  git(work, 'clone', '--quiet', remote, '.')
  writeFileSync(join(work, 'people', 'caio.md'), 'caio\n')
  git(work, 'add', '--all')
  git(work, 'commit', '--quiet', '-m', 'caio')
  git(work, 'push', '--quiet', 'origin', 'master')
}

describe.skipIf(NO_BASH)('filmes-dados on the VPS', () => {
  it('writes the key for the container only, clones once and sets app.env', () => {
    const vps = aVps()
    const remote = aDataRemote()
    const { data, folder } = vps.paths

    vps.publish(SHA_1, { remote, key: KEY })

    expect(vps.read(join(data, 'filmes-dados.key'))).toBe(KEY)
    expect(statSync(join(data, 'filmes-dados.key')).mode & 0o777).toBe(0o600)
    expect(vps.read(join(data, 'filmes-dados', '.git', 'HEAD'))).not.toBeNull()
    expect(vps.read(join(folder, 'app.env'))).toBe(
      `FILMES_USERS_DB=/data/users.sqlite\nFILMES_DADOS=/data/filmes-dados\nFILMES_DATA_REMOTE=${remote}\nFILMES_DATA_KEY=/data/filmes-dados.key\nFILMES_BACKUPS=/data/backups\n`,
    )
    expect(vps.calls()).toContain(`chown -R 1000:1000 ${data}/filmes-dados`)
    expect(statSync(join(data, 'backups')).isDirectory()).toBe(true)
  })

  it('keeps the clone and the other lines of app.env on the next deploy', () => {
    const vps = aVps()
    const remote = aDataRemote()
    const { data, folder } = vps.paths
    vps.publish(SHA_1, { remote, key: KEY })
    vps.vps.run(
      `echo pending > ${data}/filmes-dados/unpushed.md\necho OTHER=1 >> app.env\n`,
    )

    vps.publish(SHA_2, { remote, key: KEY })
    vps.publish(SHA_3)

    expect(vps.read(join(data, 'filmes-dados', 'unpushed.md'))).toBe(
      'pending\n',
    )
    expect(vps.read(join(folder, 'app.env'))).toBe(
      `OTHER=1\nFILMES_DADOS=/data/filmes-dados\nFILMES_DATA_REMOTE=${remote}\nFILMES_DATA_KEY=/data/filmes-dados.key\nFILMES_BACKUPS=/data/backups\nFILMES_USERS_DB=/data/users.sqlite\n`,
    )
  })

  it('refuses a remote or a key that would break the script, without showing it', () => {
    const vps = aVps()

    expect(() =>
      vps.publish(SHA_1, { remote: "x'; rm -rf /", key: KEY }),
    ).toThrow('FILMES_DATA_REMOTE is not a git URL.')
    expect(() =>
      vps.publish(SHA_1, {
        remote: 'git@github.com:o/r.git',
        key: 'x\nFILMES_DATA_KEY\n',
      }),
    ).toThrow('FILMES_DATA_DEPLOY_KEY is not a private key.')
  })
})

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
    expect(vps.live().include).toBe(proxyTo(3092))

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
    expect(vps.throwaway()).toEqual(Array(3).fill(`filmes-app:sha-${SHA_1}`))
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

describe.skipIf(NO_BASH)('the one-off of map #1151 (#1152)', () => {
  /** A VPS live on users.sqlite, after the cutover. */
  function onSqlite() {
    const vps = aVps()
    vps.publish(SHA_1, { remote: aDataRemote(), key: KEY })
    for (const step of [
      'maintenance',
      'pull',
      'import',
      'sqlite',
      'open',
    ] as const)
      vps.store(step)
    vps.calls()
    vps.log.length = 0
    return vps
  }
  const ops = (calls: string[]) =>
    calls.filter((c) => c.startsWith('node ')).map((c) => c.slice(5))

  it('a dry run counts in the live image and leaves the app as it is', () => {
    const vps = onSqlite()
    const before = vps.live()

    vps.social('profiles')
    vps.social('keepers', { account: 'bruno' })

    expect(ops(vps.calls())).toEqual([
      '/app/ops/data-store.mjs social profiles',
      '/app/ops/data-store.mjs social keepers bruno',
    ])
    expect(vps.throwaway().slice(-2)).toEqual(
      Array(2).fill(`filmes-app:sha-${SHA_1}`),
    )
    expect(vps.live()).toEqual(before)
    expect(vps.log.join('\n')).toContain(
      'Dry run, nothing written: {"applied":false,"profiles":3,"closed":1}',
    )
    expect(vps.log.join('\n')).not.toContain('bruno')
  })

  it('an apply writes, then swaps the live image for itself so the app reloads', () => {
    const vps = onSqlite()
    const before = vps.live()

    vps.social('follows', { apply: true })

    expect(ops(vps.calls())).toEqual([
      '/app/ops/data-store.mjs social follows --apply',
    ])
    expect(vps.log.join('\n')).toContain('Applied: {"applied":true')
    expect(vps.live().app?.image).toBe(`filmes-app:sha-${SHA_1}`)
    expect(vps.live().include).not.toBe(before.include)
  })

  it('a refusal stops before the reload', () => {
    const vps = onSqlite()
    const before = vps.live()
    vps.vps.run('touch "$STATE/social-refuses"\n')

    expect(() =>
      vps.social('keepers', { account: 'rosa', apply: true }),
    ).toThrow(
      'The keepers part was refused: {"error":{"code":"invalid_usage"}}',
    )
    expect(vps.live()).toEqual(before)
  })

  it('an app on the git store is left alone', () => {
    const vps = aVps()
    vps.publish(SHA_1, { remote: aDataRemote(), key: KEY })
    vps.calls()

    expect(() => vps.social('profiles', { apply: true })).toThrow(
      'The app is not on users.sqlite',
    )
    expect(ops(vps.calls())).toEqual([])
  })

  it('a part that is not one, or a slug that is not one, stops before the VPS', () => {
    const vps = onSqlite()

    expect(() => vps.social('everything' as SocialPart)).toThrow(
      '"everything" is not a part: profiles, follows, keepers.',
    )
    expect(() => vps.social('keepers')).toThrow('needs --account <slug>')
    expect(() => vps.social('keepers', { account: 'x; rm -rf /' })).toThrow(
      'needs --account <slug>',
    )
    expect(() => vps.social('follows', { account: 'bruno' })).toThrow(
      'The follows part takes no --account.',
    )
    expect(vps.calls()).toEqual([])
  })

  it('reads --apply and --account from the command line', () => {
    expect(socialArgs([])).toEqual({ apply: false })
    expect(socialArgs(['--account', 'bruno', '--apply'])).toEqual({
      apply: true,
      account: 'bruno',
    })
    expect(socialArgs(['--account'])).toBeNull()
    expect(socialArgs(['--force'])).toBeNull()
  })

  it('with no app live, a part stops', () => {
    const vps = aVps()

    expect(() => vps.social('profiles')).toThrow('No app is live on the VPS')
    expect(vps.throwaway()).toEqual([])
  })
})

describe('filmes-dados from the environment', () => {
  it('both or neither, and the message names the variable only', () => {
    expect(dataRepoFrom({})).toBeUndefined()
    expect(
      dataRepoFrom({ FILMES_DATA_REMOTE: '', FILMES_DATA_DEPLOY_KEY: '' }),
    ).toBeUndefined()
    expect(dataRepoFrom({ FILMES_DATA_DEPLOY_KEY: KEY })).toBe(
      'FILMES_DATA_REMOTE is missing (FILMES_DATA_DEPLOY_KEY is set).',
    )
    expect(dataRepoFrom({ FILMES_DATA_REMOTE: 'r' })).toBe(
      'FILMES_DATA_DEPLOY_KEY is missing (FILMES_DATA_REMOTE is set).',
    )
    expect(
      dataRepoFrom({
        FILMES_DATA_REMOTE: 'git@github.com:o/r.git',
        FILMES_DATA_DEPLOY_KEY: KEY.replaceAll('\n', '\r\n'),
      }),
    ).toEqual({ remote: 'git@github.com:o/r.git', key: KEY })
  })
})

describe('the VPS from the environment', () => {
  it('defaults to root on port 22', () => {
    expect(targetFrom({ VPS_HOST: '203.0.113.7' })).toEqual({
      host: '203.0.113.7',
      user: 'root',
      port: '22',
      key: undefined,
    })
  })

  it('an empty user or port, as an unset GitHub secret arrives, also defaults', () => {
    expect(
      targetFrom({ VPS_HOST: '203.0.113.7', VPS_USER: '', VPS_PORT: '' }),
    ).toEqual({ host: '203.0.113.7', user: 'root', port: '22', key: undefined })
  })

  it('names the variable that is wrong, never its value', () => {
    expect(targetFrom({})).toBe('VPS_HOST is missing.')
    expect(targetFrom({ VPS_HOST: 'a b' })).toBe('VPS_HOST is not a host name.')
    expect(targetFrom({ VPS_HOST: 'h', VPS_USER: 'r;t' })).toBe(
      'VPS_USER is not a user name.',
    )
    expect(targetFrom({ VPS_HOST: 'h', VPS_PORT: '2x' })).toBe(
      'VPS_PORT is not a port.',
    )
  })
})
