// Each test in a pair of temporary repositories, a remote (`--bare`) and a
// clone: the hook fetches from the remote as it would here. The commands it
// runs (the audit and Vitest) go through a fake `run`, which records each one.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { SLOW_ENGINE_TESTS } from './affected.ts'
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

function fakeRun(fail: (command: string[]) => boolean = () => false) {
  const runs: {
    command: string[]
    folder: string
    env?: NodeJS.ProcessEnv
  }[] = []
  return {
    runs,
    run: (command: string[], folder: string, env?: NodeJS.ProcessEnv) => {
      runs.push(env ? { command, folder, env } : { command, folder })
      return fail(command) ? 1 : 0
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
  it('a ticket branch runs the audit against the spec and only the Vitest of the affected folders', () => {
    const { clone, spec, commit } = repositories()
    const sha = commit('scripts/new.ts')
    const { run, runs } = fakeRun()
    const said: string[] = []

    const { refused } = verifyPush({
      root: clone,
      remote: 'origin',
      input: line('refs/heads/ticket/10-y', sha),
      run,
      say: (t) => said.push(t),
      env: {},
    })

    expect(refused).toBe(false)
    expect(runs.map((r) => r.command.slice(0, 3).join(' '))).toEqual([
      'node .github/scripts/suppressions.ts --base',
      'pnpm exec vp',
    ])
    expect(runs[0]?.command).toContain(spec)
    expect(runs[1]).toMatchObject({
      command: [
        'pnpm',
        'exec',
        'vp',
        'test',
        'run',
        '--changed',
        spec,
        '--passWithNoTests',
      ],
      folder: clone,
    })
    expect(said.join('\n')).toMatch(/origin\/spec\/9-x/)
  })

  it('tells Vitest which slow engine tests the plan leaves out', () => {
    const { clone, commit } = repositories()
    const pushed = (file: string) => {
      const { run, runs } = fakeRun()
      verifyPush({
        root: clone,
        remote: 'origin',
        input: line('refs/heads/ticket/10-y', commit(file)),
        run,
        say: () => {},
        env: {},
      })
      return runs
        .filter((r) => r.command.includes('vp'))
        .map((r) => r.env?.FILMES_TEST_SKIP)
    }

    expect(pushed('packages/mcp-server/src/tools/x.ts')).toEqual([
      SLOW_ENGINE_TESTS.join(' '),
    ])
    // The same push now carries a change to the load.
    expect(pushed('packages/engine/src/rebuild/x.ts')).toEqual(['', '', ''])
  })

  it("the branch's second push tests only what came after the first", () => {
    const { clone, commit } = repositories()
    const first = commit('scripts/a.ts')
    const second = commit('frontend/src/ui/profile.tsx')
    const { run, runs } = fakeRun()

    verifyPush({
      root: clone,
      remote: 'origin',
      input: line('refs/heads/ticket/10-y', second, first),
      run,
      say: () => {},
      env: {},
    })

    const vitest = runs.filter((r) => r.command.includes('test'))
    expect(vitest.map((r) => r.folder)).toEqual([join(clone, 'frontend')])
    expect(vitest[0]?.command).toContain(first)
  })

  it("a change to the engine's fixture runs the engine's and the MCP server's tests", () => {
    const { clone, commit } = repositories()
    const sha = commit('tests/fixture/catalogo/filmes.csv')
    const { run, runs } = fakeRun()
    verifyPush({
      root: clone,
      remote: 'origin',
      input: line('refs/heads/ticket/10-y', sha),
      run,
      say: () => {},
      env: {},
    })
    expect(runs.slice(1).map((r) => r.folder)).toEqual([
      join(clone, 'packages/engine'),
      join(clone, 'packages/mcp-server'),
    ])
  })

  it('a full-plan change defers the full suite to CI on a ticket branch, and runs it on master', () => {
    const { clone, main, commit } = repositories()
    const sha = commit('pnpm-lock.yaml')
    const ticket = fakeRun()
    const said: string[] = []
    verifyPush({
      root: clone,
      remote: 'origin',
      input: line('refs/heads/ticket/10-y', sha),
      run: ticket.run,
      say: (t) => said.push(t),
      env: {},
    })
    expect(ticket.runs.filter((r) => r.command.includes('vp'))).toEqual([])
    expect(said.join('\n')).toMatch(/full suite deferred to CI/)

    // A ticket push that touches both a full-plan file and a package file
    // still runs `--changed` in that package only.
    const withScript = commit('scripts/helper.ts')
    const mixed = fakeRun()
    verifyPush({
      root: clone,
      remote: 'origin',
      input: line('refs/heads/ticket/10-y', withScript),
      run: mixed.run,
      say: () => {},
      env: {},
    })
    const mixedVitest = mixed.runs.filter((r) => r.command.includes('vp'))
    expect(mixedVitest.map((r) => r.folder)).toEqual([clone])
    expect(mixedVitest[0]?.command).toContain('--changed')

    // A direct push to master still runs the full suite locally.
    git(clone, 'switch', '-q', 'master')
    const masterSha = commit('pnpm-lock.yaml', 'master-lock')
    const onMaster = fakeRun()
    verifyPush({
      root: clone,
      remote: 'origin',
      input: line('refs/heads/master', masterSha, main),
      run: onMaster.run,
      say: () => {},
      env: {},
    })
    const vitest = onMaster.runs.filter((r) => r.command.includes('vp'))
    expect(vitest.map((r) => r.folder)).toEqual([
      join(clone, 'frontend'),
      join(clone, 'packages/engine'),
      join(clone, 'packages/mcp-server'),
      clone,
    ])
    for (const { command } of vitest)
      expect(command).toEqual([
        'pnpm',
        'exec',
        'vp',
        'test',
        'run',
        '--passWithNoTests',
      ])
  })

  it('docs only runs no tests at all', () => {
    const { clone, commit } = repositories()
    const sha = commit('docs/x.md')
    const { run, runs } = fakeRun()
    verifyPush({
      root: clone,
      remote: 'origin',
      input: line('refs/heads/ticket/10-y', sha),
      run,
      say: () => {},
      env: {},
    })
    expect(runs).toHaveLength(1)
  })

  it('the audit or a red test refuses the push', () => {
    const { clone, commit } = repositories()
    const sha = commit('scripts/a.ts')
    for (const part of ['suppressions', 'test']) {
      const { run } = fakeRun((c) => c.join(' ').includes(part))
      const { refused } = verifyPush({
        root: clone,
        remote: 'origin',
        input: line('refs/heads/ticket/10-y', sha),
        run,
        say: () => {},
        env: {},
      })
      expect({ part, refused }).toEqual({ part, refused: true })
    }
  })

  it('SKIP_TESTS with a reason skips the tests, not the audit; without a reason, refuses', () => {
    const { clone, commit } = repositories()
    const sha = commit('scripts/a.ts')
    const withReason = fakeRun()
    expect(
      verifyPush({
        root: clone,
        remote: 'origin',
        input: line('refs/heads/ticket/10-y', sha),
        run: withReason.run,
        say: () => {},
        env: { SKIP_TESTS: 'the user asked for the push now' },
      }).refused,
    ).toBe(false)
    expect(withReason.runs).toHaveLength(1)

    expect(
      verifyPush({
        root: clone,
        remote: 'origin',
        input: line('refs/heads/ticket/10-y', sha),
        run: fakeRun().run,
        say: () => {},
        env: { SKIP_TESTS: '  ' },
      }).refused,
    ).toBe(true)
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
        env: {},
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
        env: {},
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
        env: {},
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
        env: {},
      }).refused,
    ).toBe(false)
  })
})
