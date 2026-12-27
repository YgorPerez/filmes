// What a PR's run tested, and what its next run may leave out (#4261, the
// owner's decision of 2026-12-27).
//
// Each run leaves a record: for each suite, the commit whose tests passed or
// failed, and the test files that failed. The next run of the same PR compares
// each suite with that commit instead of the base branch, so a push tests only
// what changed since. Three rules keep a broken test from turning green:
//
// - A test file that failed runs again, whatever the push changed.
// - A suite that did not finish keeps its older record.
// - The comparison is between two whole trees, the one tested and the one of
//   now. So what came in from the base branch counts as a change, by a merge
//   or because a `pull_request` run checks out the PR merged with its base.
//
// With no record to trust, a suite compares the whole PR, and the log says why.
//
//   REPO=… PULL=… BRANCH=… GH_TOKEN=… node scripts/ci-record.ts find <folder>
//   PLAN=… node scripts/ci-record.ts write <folder of --ran files> <file>
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { RunPlan } from './plan-run.ts'

/** What each suite of `pr.yml` is called in a record: a folder of Vitest, or
 * the stories. */
export const SUITES = [
  'frontend',
  'packages/engine',
  'packages/mcp-server',
  '.',
  'stories',
] as const
export type Suite = (typeof SUITES)[number]

/** The last time a suite ran to its end. */
export type Tested = {
  /** The commit checked out: on a `pull_request`, the PR merged with its base. */
  commit: string
  /** The PR's own tip in it. */
  head: string
  /** The base branch's commit under it. */
  base: string
  /** The test files that failed, from the repository's root. */
  failed: string[]
}

export type CiRecord = {
  version: 1
  pull: number
  /** The branch the PR goes into. */
  into: string
  suites: Partial<Record<Suite, Tested>>
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isCommit = (value: unknown): value is string =>
  typeof value === 'string' && /^[\da-f]{40}$/.test(value)
/** A path inside the repository: it goes into git's arguments. */
const isPath = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[^\0\n]+$/.test(value) &&
  !value.startsWith('/') &&
  !value.split('/').includes('..')

/** The record of a file, or `null` for one that is not a record. */
export function readRecord(text: string): CiRecord | null {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    // The caller says that the record cannot be read.
    return null
  }
  if (!isObject(value) || value['version'] !== 1) return null
  const { pull, into, suites } = value
  if (typeof pull !== 'number' || typeof into !== 'string') return null
  if (!isObject(suites)) return null
  const read: CiRecord['suites'] = {}
  for (const suite of SUITES) {
    const tested = suites[suite]
    if (tested === undefined) continue
    if (!isObject(tested)) return null
    const { commit, head, base, failed } = tested
    if (!isCommit(commit) || !isCommit(head) || !isCommit(base)) return null
    if (!Array.isArray(failed) || !failed.every(isPath)) return null
    read[suite] = { commit, head, base, failed }
  }
  return { version: 1, pull, into, suites: read }
}

type Git = (
  args: readonly string[],
  env?: Record<string, string>,
) => { status: number | null; stdout: string }

export const gitIn =
  (root: string): Git =>
  (args, env = {}) =>
    // A name with an accent comes as it is, and not quoted.
    spawnSync('git', ['-c', 'core.quotePath=false', ...args], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, ...env },
      maxBuffer: 64 * 1024 * 1024,
    })

const said = (git: Git, ...args: string[]) => {
  const { status, stdout } = git(args)
  if (status !== 0) throw new Error(`git ${args[0]} failed`)
  return stdout.trim()
}

/** Whether the tree of a commit is here, after fetching it: no branch may hold
 * the test merge of an earlier run any more. */
export function hasCommit(git: Git, commit: string): boolean {
  const here = () => git(['cat-file', '-e', `${commit}^{tree}`]).status === 0
  return (
    here() ||
    (git(['fetch', '--quiet', '--no-tags', 'origin', commit]).status === 0 &&
      here())
  )
}

/** Why a suite cannot start from what an earlier run tested, or `null` when it
 * can. */
export function untrusted(
  git: Git,
  tested: Tested,
  head: string,
): string | null {
  if (git(['merge-base', '--is-ancestor', tested.head, head]).status !== 0)
    return `the PR no longer has ${tested.head.slice(0, 9)}, the commit tested before: a rebase or a force push`
  if (!hasCommit(git, tested.commit))
    return `${tested.commit.slice(0, 9)}, the commit tested before, cannot be fetched`
  return null
}

/** The files that differ between two whole trees. */
export const changedSince = (git: Git, commit: string): string[] =>
  said(git, 'diff', '--name-only', '--no-renames', commit, 'HEAD')
    .split('\n')
    .filter(Boolean)

/** What a suite is compared with: a commit an earlier run tested, and the test
 * files that run whatever changed since. */
export type Compared = { commit: string; again: string[] }

/** What Vitest's `--changed` compares with, for a suite that starts from an
 * earlier run.
 *
 * `--changed <commit>` lists `<commit>...HEAD`: what HEAD has since the two
 * parted. Two test merges of a PR parted at its base, so that would be the
 * whole PR again. This makes HEAD a commit of the same tree that descends from
 * the one compared with, which is the tree tested before without the files to
 * run again. So they come out as new, and run. The files on disk stay. */
export function pointToCompare(
  root: string,
  { commit, again }: Compared,
  head: string,
): string {
  const git = gitIn(root)
  const as = {
    GIT_AUTHOR_NAME: 'ci',
    GIT_AUTHOR_EMAIL: 'ci@localhost',
    GIT_COMMITTER_NAME: 'ci',
    GIT_COMMITTER_EMAIL: 'ci@localhost',
  }
  const run = (args: string[], env: Record<string, string> = {}) => {
    const { status, stdout } = git(args, { ...as, ...env })
    if (status !== 0) throw new Error(`git ${args[0]} failed`)
    return stdout.trim()
  }
  // An index of its own: the checkout's stays as it is.
  const index = {
    GIT_INDEX_FILE: `${run(['rev-parse', '--absolute-git-dir'])}/ci-compare-index`,
  }
  run(['read-tree', commit], index)
  if (again.length > 0)
    run(['update-index', '--force-remove', '--', ...again], index)
  const before = run([
    'commit-tree',
    run(['write-tree'], index),
    '-m',
    'tested before',
  ])
  const now = run([
    'commit-tree',
    `${head}^{tree}`,
    '-p',
    before,
    '-p',
    head,
    '-m',
    'now',
  ])
  run(['update-ref', '--no-deref', 'HEAD', now])
  return before
}

/** What one part of a suite left (`run-tests.ts --ran`). */
export type Ran = {
  suite: string
  /** Whether the whole part ran, with nothing broken besides the tests it
   * names. */
  finished: boolean
  failed: string[]
}

/** The record a run leaves. `asked` is what its plan decided for each suite it
 * answers for: how many parts ran, none when nothing of it was affected. */
export function nextRecord({
  older,
  asked,
  ran,
  now,
}: {
  older: CiRecord['suites']
  asked: Partial<Record<Suite, number>>
  ran: readonly Ran[]
  now: Omit<Tested, 'failed'>
}): CiRecord['suites'] {
  const next: CiRecord['suites'] = {}
  for (const suite of SUITES) {
    const before = older[suite]
    const parts = asked[suite]
    const mine = ran.filter((part) => part.suite === suite)
    const failed = [...new Set(mine.flatMap((part) => part.failed))].toSorted()
    if (
      parts !== undefined &&
      mine.filter((part) => part.finished).length === parts
    )
      next[suite] = { ...now, failed }
    else if (before)
      next[suite] = {
        ...before,
        failed: [...new Set([...before.failed, ...failed])].toSorted(),
      }
  }
  return next
}

/** An artifact as GitHub's API lists it. */
export type Artifact = {
  created_at: string
  expired: boolean
  workflow_run: {
    id: number
    repository_id: number
    head_repository_id: number
    head_branch: string
  } | null
}

export const recordName = (pull: number | string) => `ci-record-${pull}`

/** The run with the newest record of a PR, from the artifacts of its name. Only
 * one of this repository's branch counts: a fork's PR runs its own code, and
 * could leave an artifact with another PR's name. */
export function newestRun(
  artifacts: readonly Artifact[],
  branch: string,
): number | null {
  const ours = artifacts.filter(
    ({ expired, workflow_run: run }) =>
      !expired &&
      run !== null &&
      run.repository_id === run.head_repository_id &&
      run.head_branch === branch,
  )
  const newest = ours.toSorted((a, b) =>
    b.created_at.localeCompare(a.created_at),
  )[0]
  return newest?.workflow_run?.id ?? null
}

if (import.meta.main) {
  const [mode, folder, out] = process.argv.slice(2)
  const { REPO, PULL, BRANCH, PLAN } = process.env
  const gh = (...args: string[]) => {
    const { status, stdout, stderr } = spawnSync('gh', args, {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
    // The run then compares the whole PR, which is always right.
    if (status !== 0) console.log(`gh ${args[0]} failed: ${stderr.trim()}`)
    return status === 0 ? stdout : null
  }
  if (mode === 'find' && folder && REPO && PULL && BRANCH) {
    const listed = gh(
      'api',
      `repos/${REPO}/actions/artifacts?name=${recordName(PULL)}&per_page=100`,
    )
    const run =
      listed && newestRun(JSON.parse(listed).artifacts as Artifact[], BRANCH)
    if (run) {
      console.log(`The last record of #${PULL} is of the run ${run}.`)
      gh(
        'run',
        'download',
        String(run),
        '-R',
        REPO,
        '-n',
        recordName(PULL),
        '-D',
        folder,
      )
    } else console.log(`#${PULL} has no record.`)
  } else if (mode === 'write' && folder && out && PLAN) {
    const { pull, into, now, older, asked } = JSON.parse(PLAN) as RunPlan
    const ran = existsSync(folder)
      ? readdirSync(folder, { recursive: true, encoding: 'utf8' })
          .filter((name) => name.endsWith('.json'))
          .map(
            (name) =>
              JSON.parse(readFileSync(join(folder, name), 'utf8')) as Ran,
          )
      : []
    const record: CiRecord = {
      version: 1,
      pull,
      into,
      suites: nextRecord({ older, asked, ran, now }),
    }
    writeFileSync(out, JSON.stringify(record, null, 2))
    console.log(JSON.stringify(record, null, 2))
  } else
    throw new Error('usage: ci-record.ts find <folder> | write <folder> <file>')
}
