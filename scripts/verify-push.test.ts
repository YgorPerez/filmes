// Each test in a pair of temporary repositories, a remote (`--bare`) and a
// clone: the hook fetches from the remote as it would here. The commands it
// runs (the suppressions audit) go through a fake `run`, which records each one.
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { envWithoutHookGit } from './git-env.ts'
import { chooseTarget, verifyPush } from './verify-push.ts'
import { tempFolder } from '../packages/engine/test/temp-folder.ts'

function git(cwd: string, ...args: string[]) {
  const r = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: envWithoutHookGit(),
  })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
  return r.stdout.trim()
}

const ZERO = '0'.repeat(40)

/** A remote with `master` and `spec/9-x`, and a clone of it on branch
 * `ticket/10-y`, taken from the spec. */
function repositories() {
  const folder = tempFolder('verify-push')
  const remote = join(folder, 'remote.git')
  const clone = join(folder, 'clone')
  git(folder, 'init', '-q', '--bare', '-b', 'master', remote)
  git(folder, 'clone', '-q', remote, clone)
  git(clone, 'config', 'user.email', 'test@local')
  git(clone, 'config', 'user.name', 'Test')
  const commit = (file: string, text = file) => {
    mkdirSync(join(clone, dirname(file)), { recursive: true })
    writeFileSync(join(clone, file), text)
    git(clone, 'add', '.')
    git(clone, 'commit', '-qm', file)
    return git(clone, 'rev-parse', 'HEAD')
  }
  const main = commit('README.md')
  git(clone, 'push', '-q', 'origin', 'HEAD:master')
  git(clone, 'switch', '-qc', 'spec/9-x')
  const spec = commit('scripts/from-spec.ts')
  git(clone, 'push', '-q', 'origin', 'HEAD:spec/9-x')
  git(clone, 'switch', '-qc', 'ticket/10-y')
  return { clone, main, spec, commit }
}

function fakeRun(status = 0) {
  const runs: string[][] = []
  return {
    runs,
    run: (command: string[]) => {
      runs.push(command)
      return status
    },
  }
}

const line = (ref: string, sha: string, remote = ZERO) =>
  `refs/heads/x ${sha} ${ref} ${remote}\n`

describe('chooseTarget', () => {
  it('is the remote branch the commit is closest to', () => {
    expect(
      chooseTarget([
        { ref: 'origin/master', ahead: 12 },
        { ref: 'origin/spec/23-mvp', ahead: 2 },
        { ref: 'origin/spec/8-old', ahead: 40 },
      ]),
    ).toBe('origin/spec/23-mvp')
    expect(chooseTarget([])).toBeNull()
  })
})

describe('verifyPush', () => {
  it('runs only the audit on first and subsequent ticket pushes, spec and master', () => {
    const { clone, main, spec, commit } = repositories()
    const first = commit('frontend/src/ui/profile.tsx')
    const next = commit('pnpm-lock.yaml')
    const { run, runs } = fakeRun()
    const { refused } = verifyPush({
      root: clone,
      remote: 'origin',
      input: [
        line('refs/heads/ticket/10-y', first),
        line('refs/heads/ticket/10-y', next, first),
        line('refs/heads/spec/9-x', next, spec),
        line('refs/heads/master', next, main),
      ].join(''),
      run,
      say: () => {},
    })
    expect(refused).toBe(false)
    const audit = (base: string, target: string) => [
      'node',
      '.github/scripts/suppressions.ts',
      '--base',
      base,
      '--target',
      target,
    ]
    expect(runs).toEqual([
      audit(spec, first),
      audit(spec, next),
      audit(main, next),
      audit(main, next),
    ])
  })

  it('refuses a push when the audit fails', () => {
    const { clone, commit } = repositories()
    const { refused } = verifyPush({
      root: clone,
      remote: 'origin',
      input: line('refs/heads/ticket/10-y', commit('scripts/a.ts')),
      run: fakeRun(1).run,
      say: () => {},
    })
    expect(refused).toBe(true)
  })

  it('deleting a branch passes with nothing; deleting master does not', () => {
    const { clone, main } = repositories()
    const { run, runs } = fakeRun()
    const remove = (ref: string) =>
      verifyPush({
        root: clone,
        remote: 'origin',
        input: `(delete) ${ZERO} ${ref} ${main}\n`,
        run,
        say: () => {},
      }).refused
    expect(remove('refs/heads/ticket/10-y')).toBe(false)
    expect(remove('refs/heads/master')).toBe(true)
    expect(runs).toEqual([])
  })

  it('master only moves forward', () => {
    const { clone, main, commit } = repositories()
    git(clone, 'switch', '-qc', 'other', main)
    git(clone, 'reset', '-q', '--hard', `${main}`)
    // A commit that does not descend from the remote's master.
    git(clone, 'checkout', '-q', '--orphan', 'loose')
    const loose = commit('scripts/loose.ts')
    const { run } = fakeRun()
    const said: string[] = []
    expect(
      verifyPush({
        root: clone,
        remote: 'origin',
        input: line('refs/heads/master', loose, main),
        run,
        say: (t) => said.push(t),
      }).refused,
    ).toBe(true)
    expect(said.join('\n')).toMatch(/is not an ancestor/)
  })

  /** Pushes `sha` to `ref` through the check, and what it said. */
  const push = (
    clone: string,
    sha: string,
    { ref = 'refs/heads/ticket/10-y', remote = 'origin' } = {},
  ) => {
    const said: string[] = []
    const { refused } = verifyPush({
      root: clone,
      remote,
      input: line(ref, sha),
      run: fakeRun().run,
      say: (t) => said.push(t),
    })
    return { refused, said: said.join('\n') }
  }

  it('refuses a new commit with an e-mail at a refused domain; one the remote already has passes', () => {
    const { clone, commit } = repositories()
    const refuse = (domain: string) =>
      git(clone, 'config', '--add', 'filmes.refusedEmailDomain', domain)
    refuse('one.example')
    refuse('two.example')
    git(clone, 'config', 'user.email', 'someone@Two.Example')
    const sha = commit('docs/note.md')
    const { refused, said } = push(clone, sha)
    expect(refused).toBe(true)
    expect(said).toContain(git(clone, 'rev-parse', '--short', sha))
    expect(said).toMatch(/filmes\.refusedEmailDomain/)

    git(clone, 'push', '-q', '--no-verify', 'origin', 'HEAD:ticket/10-y')
    git(clone, 'config', 'user.email', 'someone@not-two.example')
    expect(push(clone, commit('docs/other.md')).refused).toBe(false)
  })

  it('refuses a commit whose committer alone is at a refused domain', () => {
    const { clone, commit } = repositories()
    git(clone, 'config', 'filmes.refusedEmailDomain', 'one.example')
    git(clone, 'config', 'committer.email', 'someone@one.example')
    expect(push(clone, commit('docs/note.md')).refused).toBe(true)
  })

  it('refuses no e-mail with no refused domain set', () => {
    const { clone, commit } = repositories()
    git(clone, 'config', 'user.email', 'someone@one.example')
    expect(push(clone, commit('docs/note.md')).refused).toBe(false)
  })

  /** A commit with no history in common with `master`, and the refused root. */
  const refusedRoot = (
    clone: string,
    commit: (file: string, text?: string) => string,
  ) => {
    git(clone, 'checkout', '-q', '--orphan', 'loose')
    const root = commit('loose.md')
    git(clone, 'config', '--add', 'filmes.refusedRoot', root)
    return root
  }

  it('refuses a push of a refused root, or of a commit that descends from it', () => {
    const { clone, commit } = repositories()
    // A second root, one this clone does not have.
    git(clone, 'config', 'filmes.refusedRoot', 'a'.repeat(40))
    const root = refusedRoot(clone, commit)
    const next = commit('later.md')
    git(clone, 'switch', '-q', 'ticket/10-y')
    for (const sha of [root, next]) {
      const { refused, said } = push(clone, sha)
      expect(refused).toBe(true)
      expect(said).toContain(root.slice(0, 7))
      expect(said).toMatch(/filmes\.refusedRoot/)
    }
  })

  it('refuses a branch that merges a refused root in, and a tag on it', () => {
    const { clone, commit } = repositories()
    const root = refusedRoot(clone, commit)
    git(clone, 'tag', 'light', root)
    git(clone, 'switch', '-q', 'ticket/10-y')
    git(clone, 'tag', '-am', 'v1', 'annotated', root)
    git(clone, 'merge', '-q', '--allow-unrelated-histories', '-m', 'm', root)
    const merged = git(clone, 'rev-parse', 'HEAD')
    git(clone, 'reset', '-q', '--hard', 'HEAD~1')
    expect(push(clone, merged).said).toMatch(/filmes\.refusedRoot/)
    for (const tag of ['light', 'annotated']) {
      const { refused, said } = push(clone, git(clone, 'rev-parse', tag), {
        ref: `refs/tags/${tag}`,
      })
      expect(refused).toBe(true)
      expect(said).toMatch(/filmes\.refusedRoot/)
    }
  })

  it('lets through a commit that does not descend from a refused root, and any with none set', () => {
    const { clone, commit } = repositories()
    const root = refusedRoot(clone, commit)
    git(clone, 'switch', '-q', 'ticket/10-y')
    expect(push(clone, commit('a.md')).refused).toBe(false)

    git(clone, 'merge', '-q', '--allow-unrelated-histories', '-m', 'm', root)
    git(clone, 'config', '--unset-all', 'filmes.refusedRoot')
    expect(push(clone, git(clone, 'rev-parse', 'HEAD')).refused).toBe(false)
  })

  it('checks refused roots only on a push to origin', () => {
    const { clone, commit } = repositories()
    const root = refusedRoot(clone, commit)
    git(
      clone,
      'remote',
      'add',
      'other',
      git(clone, 'remote', 'get-url', 'origin'),
    )
    expect(push(clone, root, { remote: 'other' }).said).not.toMatch(
      /filmes\.refusedRoot/,
    )
  })

  it('refuses the push when a refused root is not a full commit hash', () => {
    const { clone, commit } = repositories()
    git(clone, 'config', 'filmes.refusedRoot', 'abc123')
    const { refused, said } = push(clone, commit('a.md'))
    expect(refused).toBe(true)
    expect(said).toMatch(/abc123.*full commit hash/)
  })
})
