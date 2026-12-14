// Each test in a pair of temporary repositories, a remote (`--bare`) and a
// clone: the hook fetches from the remote as it would here. The commands it
// runs (the suppressions audit) go through a fake `run`, which records each one.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { envWithoutHookGit } from './git-env.ts'
import { chooseTarget, corporateCommits, verifyPush } from './verify-push.ts'

const temporaries: string[] = []
afterEach(() => {
  for (const folder of temporaries.splice(0))
    rmSync(folder, { recursive: true, force: true })
})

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
  const folder = mkdtempSync(join(tmpdir(), 'verify-push-'))
  temporaries.push(folder)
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

describe('corporateCommits', () => {
  it('names the commits whose author or committer e-mail is at infotera.com.br', () => {
    expect(
      corporateCommits(
        'a1 me@users.noreply.github.com me@users.noreply.github.com\nb2 ygor@infotera.com.br noreply@github.com\nc3 x@y.z Servidor.Azul@Infotera.com.br\n',
      ),
    ).toEqual(['b2', 'c3'])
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

  it('a new commit with an @infotera.com.br e-mail refuses the push; one the remote already has does not', () => {
    const { clone, commit } = repositories()
    git(clone, 'config', 'user.email', 'someone@infotera.com.br')
    const sha = commit('docs/note.md')
    const { run } = fakeRun()
    const said: string[] = []
    expect(
      verifyPush({
        root: clone,
        remote: 'origin',
        input: line('refs/heads/ticket/10-y', sha),
        run,
        say: (t) => said.push(t),
      }).refused,
    ).toBe(true)
    expect(said.join('\n')).toMatch(/infotera\.com\.br e-mail/)

    git(clone, 'push', '-q', '--no-verify', 'origin', 'HEAD:ticket/10-y')
    git(clone, 'config', 'user.email', 'test@local')
    const next = commit('docs/other.md')
    expect(
      verifyPush({
        root: clone,
        remote: 'origin',
        input: line('refs/heads/ticket/10-y', next, sha),
        run,
        say: () => {},
      }).refused,
    ).toBe(false)
  })
})
