// What the VPS tests share: the fake VPS with the deploy's steps on it, and
// a bare repository standing for filmes-dados' remote.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fakeFrontend, fakeVps } from './fake-vps.ts'
import type {
  DataRepo,
  MediaFusionStores,
  SocialPart,
  StoreStep,
} from './deploy-plan.ts'
import { publish, rollback, social, store } from './vps.ts'

export const SHA_1 = 'aaaaaaa'
export const SHA_2 = 'bbbbbbb'
export const SHA_3 = 'ccccccc'

/** The include that tells Nginx the app's port. */
export const proxyTo = (port: number) =>
  `# 127.0.0.1:${port}\nproxy_pass http://filmes_${port};\n`

export function aVps() {
  const vps = fakeVps()
  const log: string[] = []
  const say = (line: string) => log.push(line)
  const neighbourBefore = vps.neighbour()
  return {
    ...vps,
    log,
    neighbourBefore,
    /** Publishes the SHA's image, which `deploy.yml` pushed to the
     * registry first, unless `pushed` is false. */
    publish: (
      sha: string,
      dataRepo?: DataRepo,
      {
        pushed = true,
        mediafusion,
      }: { pushed?: boolean; mediafusion?: MediaFusionStores } = {},
    ) => {
      const frontend = fakeFrontend(sha)
      if (pushed) vps.push(sha, frontend)
      publish({
        frontend,
        sha,
        dataRepo,
        mediafusion,
        vps: vps.vps,
        paths: vps.paths,
        say,
      })
    },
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
export const NO_BASH = process.platform === 'win32'

/** A fake deploy key: the shape of one, no real key. */
export const KEY =
  '-----BEGIN OPENSSH PRIVATE KEY-----\nZmFrZQ==\n-----END OPENSSH PRIVATE KEY-----\n'

/** git with a fixed author and none of the caller's `GIT_*`. */
export function git(cwd: string, ...args: string[]) {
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
export function aDataRemote() {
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
export function commitElsewhere(remote: string) {
  const work = mkdtempSync(join(tmpdir(), 'data-elsewhere-'))
  git(work, 'clone', '--quiet', remote, '.')
  writeFileSync(join(work, 'people', 'caio.md'), 'caio\n')
  git(work, 'add', '--all')
  git(work, 'commit', '--quiet', '-m', 'caio')
  git(work, 'push', '--quiet', 'origin', 'master')
}
