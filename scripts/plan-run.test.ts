// Each case is a PR in a temporary repository: the commits it has, what its
// last run left, and what the next one tests.
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { tempFolder } from '../packages/engine/test/temp-folder.ts'
import {
  gitIn,
  newestRun,
  nextRecord,
  pointToCompare,
  readRecord,
  type Artifact,
  type CiRecord,
  type Ran,
  type Suite,
} from './ci-record.ts'
import { outputs, planRun, summary, type RunPlan } from './plan-run.ts'

const SITE = 'frontend/src/ui/a.test.ts'
const OTHER = 'frontend/src/ui/b.test.ts'
const ENGINE = 'packages/engine/test/a.test.ts'
const FILES = {
  'package.json': '{}',
  'frontend/src/platform/base.ts': '1',
  'packages/engine/package.json': '{}',
  'packages/engine/src/a.ts': '1',
}

/** A repository on `master`, with a clone of it where the PR's work happens. */
function pullRequest() {
  const origin = tempFolder('ci-record-origin')
  const root = tempFolder('ci-record')
  const git = (...args: string[]) =>
    execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_AUTHOR_NAME: 't',
        GIT_AUTHOR_EMAIL: 't@localhost',
        GIT_COMMITTER_NAME: 't',
        GIT_COMMITTER_EMAIL: 't@localhost',
      },
    }).trim()
  const commit = (files: Record<string, string | null>) => {
    for (const [path, text] of Object.entries(files)) {
      const file = join(root, path)
      if (text === null) rmSync(file)
      else {
        mkdirSync(dirname(file), { recursive: true })
        writeFileSync(file, text)
      }
    }
    git('add', '-A')
    git('commit', '-qm', 'c')
    return git('rev-parse', 'HEAD')
  }
  execFileSync('git', ['init', '-q', '--bare', origin])
  // As GitHub does: a commit no branch holds can still be fetched.
  gitIn(origin)(['config', 'uploadpack.allowAnySHA1InWant', 'true'])
  git('init', '-q', '-b', 'master')
  git('remote', 'add', 'origin', origin)
  commit(FILES)
  git('push', '-q', 'origin', 'master')
  git('checkout', '-qb', 'pr')

  let record: CiRecord | string = 'none yet'
  /** Checks out the PR merged with its base, as a `pull_request` run. */
  const plan = (over: { into?: string } = {}): RunPlan => {
    git('checkout', '-q', 'pr')
    const head = git('rev-parse', 'HEAD')
    git('checkout', '-q', '--detach', 'origin/master')
    git('merge', '-q', '--no-ff', '-m', 'test merge', head)
    git('push', '-q', '--force', 'origin', 'HEAD:refs/pull/1/merge')
    return planRun({
      root,
      base: 'origin/master',
      head,
      pull: 1,
      into: over.into ?? 'master',
      record,
    })
  }
  return {
    root,
    git,
    /** A commit on the PR. */
    push(files: Record<string, string | null>) {
      git('checkout', '-q', 'pr')
      return commit(files)
    },
    /** A commit on the base branch. */
    land(files: Record<string, string | null>) {
      git('checkout', '-q', 'master')
      commit(files)
      git('push', '-q', 'origin', 'master')
      git('checkout', '-q', 'pr')
    },
    plan,
    /** The run of a plan: each part passes, unless `failed` names a file of its
     * suite or `cut` the suite. */
    run(
      planned: RunPlan,
      { failed = {}, cut = [] }: Outcomes = {},
    ): CiRecord['suites'] {
      const ran: Ran[] = Object.entries(planned.asked).flatMap(
        ([suite, parts]) =>
          Array.from({ length: parts }, (_, i) => ({
            suite,
            finished: !(cut.includes(suite) && i === 0),
            failed: i === 0 ? (failed[suite] ?? []) : [],
          })),
      )
      const { pull, into, older, asked, now } = planned
      const suites = nextRecord({ older, asked, ran, now })
      record = readRecord(JSON.stringify({ version: 1, pull, into, suites }))!
      return suites
    },
    leave(other: CiRecord | string) {
      record = other
    },
    /** The files Vitest's `--changed` lists for a suite. */
    changed(planned: RunPlan, suite: Suite) {
      const { since } = planned.suites[suite]
      const from = since
        ? pointToCompare(root, since, planned.now.commit)
        : 'origin/master'
      return git('diff', '--name-only', `${from}...HEAD`)
        .split('\n')
        .filter(Boolean)
    },
  }
}
type Outcomes = { failed?: Record<string, string[]>; cut?: string[] }

const running = ({ suites }: RunPlan) =>
  Object.entries(suites).flatMap(([suite, { runs }]) => (runs ? [suite] : []))

describe('a push to a PR that already ran', () => {
  it('that changes one test file runs that file, and not the other tests of the PR', () => {
    const pr = pullRequest()
    pr.push({ [SITE]: '1', [OTHER]: '1', [ENGINE]: '1' })
    const first = pr.plan()
    expect(running(first)).toEqual([
      'frontend',
      'packages/engine',
      'packages/mcp-server',
    ])
    expect(pr.changed(first, 'frontend')).toEqual([SITE, OTHER, ENGINE])
    pr.run(first)

    pr.push({ [SITE]: '2' })
    const second = pr.plan()
    expect(running(second)).toEqual(['frontend'])
    expect(pr.changed(second, 'frontend')).toEqual([SITE])
    expect(summary(second)).toContain(
      `what this PR's run on ${first.now.head.slice(0, 9)} tested`,
    )
  })

  it('that changes one test of the root scripts runs no other of theirs', () => {
    const pr = pullRequest()
    pr.push({ 'scripts/a.test.ts': '1', 'scripts/b.test.ts': '1' })
    pr.run(pr.plan())
    pr.push({ 'scripts/a.test.ts': '2' })
    const plan = pr.plan()
    expect(running(plan)).toEqual(['.'])
    expect(pr.changed(plan, '.')).toEqual(['scripts/a.test.ts'])
  })

  it('runs again a file that failed, until it passes', () => {
    const pr = pullRequest()
    pr.push({ [SITE]: '1', [OTHER]: '1' })
    pr.run(pr.plan(), { failed: { frontend: [OTHER] } })

    // Touches neither the file nor its suite.
    pr.push({ [ENGINE]: '1' })
    const second = pr.plan()
    expect(second.suites.frontend.runs).toBe(true)
    expect(pr.changed(second, 'frontend')).toEqual([OTHER, ENGINE])
    pr.run(second, { failed: { frontend: [OTHER] } })

    pr.push({ 'README.md': '1' })
    const third = pr.plan()
    expect(running(third)).toEqual(['frontend'])
    expect(pr.changed(third, 'frontend')).toEqual(['README.md', OTHER])
    pr.run(third)

    pr.push({ 'README.md': '2' })
    expect(running(pr.plan())).toEqual([])
  })

  it('does not ask for a failed file that the push removed', () => {
    const pr = pullRequest()
    pr.push({ [SITE]: '1' })
    pr.run(pr.plan(), { failed: { frontend: [SITE] } })
    pr.push({ [SITE]: null, 'README.md': 'text' })
    const next = pr.plan()
    expect(next.suites.frontend.since?.again).toEqual([])
    expect(pr.changed(next, 'frontend')).toEqual(['README.md', SITE])
  })

  it('runs again what a suite cut short did not test, and no other suite', () => {
    const pr = pullRequest()
    pr.push({ [SITE]: '1', 'packages/engine/src/a.ts': '2' })
    pr.run(pr.plan())
    pr.push({ [OTHER]: '1', 'packages/engine/src/a.ts': '3' })
    pr.run(pr.plan(), { cut: ['frontend'] })

    pr.push({ 'README.md': '1' })
    const third = pr.plan()
    expect(running(third)).toEqual(['frontend'])
    expect(pr.changed(third, 'frontend')).toEqual([
      'README.md',
      OTHER,
      'packages/engine/src/a.ts',
    ])
  })

  it('keeps the failures that a suite cut short did find', () => {
    const pr = pullRequest()
    pr.push({ [SITE]: '1' })
    pr.run(pr.plan())
    pr.push({ [OTHER]: '1' })
    const before = pr.plan().older.frontend!
    expect(
      pr.run(pr.plan(), { cut: ['frontend'], failed: { frontend: [OTHER] } })
        .frontend,
    ).toEqual({ ...before, failed: [OTHER] })
  })

  it('counts what came in from the base branch, by the test merge or by a merge', () => {
    const pr = pullRequest()
    pr.push({ [SITE]: '1' })
    pr.run(pr.plan())

    pr.land({ 'frontend/src/platform/base.ts': '2' })
    const landed = pr.plan()
    expect(running(landed)).toEqual(['frontend'])
    expect(pr.changed(landed, 'frontend')).toEqual([
      'frontend/src/platform/base.ts',
    ])
    pr.run(landed)

    pr.land({ [ENGINE]: '1' })
    pr.git('merge', '-q', '-m', 'merge', 'master')
    const merged = pr.plan()
    expect(pr.changed(merged, 'packages/engine')).toEqual([ENGINE])
  })

  it('that changes the lockfile, a config or the CI runs everything', () => {
    const pr = pullRequest()
    pr.push({ [SITE]: '1' })
    pr.run(pr.plan())
    pr.push({ '.github/workflows/pr.yml': '1' })
    const plan = pr.plan()
    expect(running(plan)).toEqual([
      'frontend',
      'packages/engine',
      'packages/mcp-server',
      '.',
      'stories',
    ])
    expect(plan.suites.frontend.full).toContain('the CI changed')
    expect(outputs(plan)).toContain('app-parts=[1,2,3,4]')
    // A record is trusted by its commits, so the next push is narrow again.
    pr.run(plan)
    pr.push({ [SITE]: '2' })
    expect(running(pr.plan())).toEqual(['frontend'])
  })
})

describe('what the plan by path does not see', () => {
  const PAGE = 'frontend/src/ui/page.tsx'

  it('the stories of the PR run again when the push changes what they may import', () => {
    const pr = pullRequest()
    pr.push({ [PAGE]: "import '../platform/base'" })
    pr.run(pr.plan())
    pr.push({ [SITE]: 'a test' })
    expect(pr.plan().suites.stories.runs).toBe(false)
    pr.push({ 'frontend/src/platform/base.ts': '2' })
    expect(pr.plan().asked.stories).toBe(4)
  })

  it('a folder runs for a test of its own that imports what the push changed', () => {
    const pr = pullRequest()
    pr.push({
      'scripts/a.test.ts': "import '../frontend/src/platform/base.ts'",
    })
    pr.run(pr.plan())
    pr.push({ 'frontend/src/platform/base.ts': '2' })
    expect(pr.plan().suites['.'].runs).toBe(true)
  })

  it('a test of the PR runs again when a file outside the imports changes', () => {
    const NGINX = 'frontend/nginx/nginx.test.ts'
    const pr = pullRequest()
    pr.push({ [NGINX]: 'reads it', 'frontend/nginx/filmes.conf': '1' })
    pr.run(pr.plan())
    pr.push({ 'frontend/nginx/filmes.conf': '2' })
    expect(pr.changed(pr.plan(), 'frontend')).toEqual([
      'frontend/nginx/filmes.conf',
      NGINX,
    ])
  })

  it('a root test of the PR, which may read the whole repository, runs for any code', () => {
    const pr = pullRequest()
    pr.push({ 'scripts/shape.test.ts': 'scans' })
    pr.run(pr.plan())
    pr.push({ 'README.md': 'text' })
    expect(running(pr.plan())).toEqual([])
    pr.push({ 'frontend/src/platform/base.ts': '2' })
    expect(pr.plan().suites['.'].since?.again).toEqual([
      'scripts/shape.test.ts',
    ])
  })

  it('a failed file with an accent in its name runs again', () => {
    const accent = 'frontend/src/ui/ação.test.ts'
    const pr = pullRequest()
    pr.push({ [accent]: '1' })
    pr.run(pr.plan(), { failed: { frontend: [accent] } })
    pr.push({ 'README.md': 'text' })
    expect(pr.plan().suites.frontend.since?.again).toEqual([accent])
  })
})

describe('without a record to trust, the whole PR is compared, and it says why', () => {
  const ran = () => {
    const pr = pullRequest()
    pr.push({ [SITE]: '1' })
    pr.run(pr.plan())
    return pr
  }
  const why = (plan: RunPlan) => {
    expect(plan.suites.frontend.since).toBeNull()
    expect(plan.older).toEqual({})
    return plan.suites.frontend.why
  }

  it('after a rebase or a force push', () => {
    const pr = ran()
    pr.git('checkout', '-q', 'pr')
    pr.git('commit', '-q', '--amend', '-m', 'rewritten')
    expect(why(pr.plan())).toContain('a rebase or a force push')
  })

  it('with none, one that cannot be read, or one of another PR or base', () => {
    const pr = ran()
    const { pull, into, older } = pr.plan()
    expect(older).not.toEqual({})
    pr.leave({ version: 1, pull: 2, into, suites: older })
    expect(why(pr.plan())).toContain('of #2')
    pr.leave({ version: 1, pull, into: 'spec/1-x', suites: older })
    expect(why(pr.plan())).toContain('spec/1-x')
    pr.leave('no earlier run of this PR left a record')
    expect(why(pr.plan())).toContain('no earlier run')
  })

  it('for the one suite that no run finished yet, and not for the others', () => {
    const pr = pullRequest()
    pr.push({ [SITE]: '1', [ENGINE]: '1' })
    pr.run(pr.plan(), { cut: ['packages/engine'] })
    pr.push({ 'README.md': 'text' })
    const { suites } = pr.plan()
    expect(suites['packages/engine']).toMatchObject({ runs: true, since: null })
    expect(suites['packages/engine'].why).toContain('no earlier run finished')
    expect(suites.frontend.runs).toBe(false)
  })

  it('when the commit tested before cannot be fetched', () => {
    const pr = ran()
    const { pull, into, older } = pr.plan()
    pr.leave({
      version: 1,
      pull,
      into,
      suites: { frontend: { ...older.frontend!, commit: 'a'.repeat(40) } },
    })
    expect(why(pr.plan())).toContain('cannot be fetched')
  })

  it('a text that is no record, or that names a file outside the repository', () => {
    const tested = {
      commit: 'a'.repeat(40),
      head: 'b'.repeat(40),
      base: 'c'.repeat(40),
      failed: [SITE],
    }
    const text = (over: object) =>
      JSON.stringify({
        version: 1,
        pull: 1,
        into: 'master',
        suites: { frontend: { ...tested, ...over } },
      })
    expect(readRecord(text({}))?.suites.frontend).toEqual(tested)
    for (const broken of [
      '',
      '{}',
      text({ commit: '--upload-pack=x' }),
      text({ failed: ['../x'] }),
      text({ failed: ['/etc/x'] }),
      text({ failed: 'x' }),
    ])
      expect(readRecord(broken)).toBeNull()
  })
})

describe('the record', () => {
  it('of a PR into a spec says nothing of the stories, which did not run', () => {
    const pr = pullRequest()
    pr.push({ 'frontend/src/ui/page.tsx': '1' })
    const plan = pr.plan({ into: 'spec/1-x' })
    expect(plan.asked.stories).toBeUndefined()
    expect(pr.run(plan).stories).toBeUndefined()
  })

  it('keeps in the plan the slow engine tests the PR asked for before', () => {
    const slow = 'packages/engine/test/rebuild-real.test.ts'
    const pr = pullRequest()
    pr.push({ [slow]: '1' })
    pr.run(pr.plan(), { failed: { 'packages/engine': [slow] } })
    pr.push({ [SITE]: '1' })
    expect(pr.plan().skip).toEqual([])
  })

  it('comes from the newest run of the same branch here, never from a fork', () => {
    const artifact = (
      id: number,
      over: Partial<Artifact> = {},
      run: Partial<NonNullable<Artifact['workflow_run']>> = {},
    ): Artifact => ({
      created_at: `2026-12-27T0${id}:00:00Z`,
      expired: false,
      ...over,
      workflow_run: {
        id,
        repository_id: 7,
        head_repository_id: 7,
        head_branch: 'pr',
        ...run,
      },
    })
    expect(
      newestRun(
        [
          artifact(1),
          artifact(3),
          artifact(2),
          artifact(4, {}, { head_repository_id: 8 }),
          artifact(5, {}, { head_branch: 'other' }),
          artifact(6, { expired: true }),
        ],
        'pr',
      ),
    ).toBe(3)
    expect(newestRun([], 'pr')).toBeNull()
  })
})
