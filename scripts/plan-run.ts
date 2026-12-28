// The plan of a PR's run (`.github/workflows/pr.yml`): what each suite is
// compared with, whether it runs and in how many parts.
//
//   node scripts/plan-run.ts <base ref> [<folder of the last record>]
//
// prints `key=value` lines for `$GITHUB_OUTPUT`: `vitest` (the folders where
// Vitest runs, space-separated), `stories` (`true` or `false`), `skip` (the
// slow engine tests left out), `app-parts` and `engine-parts` (`[1,2]`), and
// `plan`, all of it as JSON, for `compare-with.ts` and `ci-record.ts`. What it
// decided and why goes to the run's summary.
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isText, planForDiff } from './affected.ts'
import {
  changedSince,
  gitIn,
  readRecord,
  SUITES,
  untrusted,
  type CiRecord,
  type Compared,
  type Suite,
  type Tested,
} from './ci-record.ts'
import { partsFor, reachedTests } from './test-parts.ts'

/** The browser projects of the stories, a part each. */
const STORY_PARTS = 4

export type SuitePlan = {
  runs: boolean
  /** Why all of it runs, or `null` when only what is affected does. */
  full: string | null
  /** What an earlier run of the PR tested, or `null` to compare the whole PR. */
  since: Compared | null
  /** What it is compared with, in words. */
  why: string
}
export type RunPlan = {
  pull: number
  into: string
  now: Omit<Tested, 'failed'>
  suites: Record<Suite, SuitePlan>
  /** The earlier results this run may keep. */
  older: CiRecord['suites']
  /** How many parts of each suite run, for the suites the run answers for. */
  asked: Partial<Record<Suite, number>>
  skip: readonly string[]
}

const TEST = /\.test\.tsx?$/
/** What Vitest's import graph follows. */
const IN_GRAPH = /\.([cm]?[jt]sx?|css)$/
/** What a story may import, besides what makes `planForDiff` run them. */
const UNDER_STORIES = /^(frontend\/src|packages\/(finder|engine\/src))\//

/** Whether a test file is of a suite: the root's are those of no folder. */
const isOf = (suite: Suite, file: string) =>
  suite === '.'
    ? !/^(frontend|packages\/(engine|mcp-server|finder))\//.test(file)
    : file.startsWith(`${suite}/`)

const short = (commit: string) => commit.slice(0, 9)

export function planRun({
  root,
  base,
  head,
  pull,
  into,
  record,
}: {
  root: string
  /** The base branch, as git names it here. */
  base: string
  /** The PR's own tip: a `pull_request` run checks out its merge with the base. */
  head: string
  pull: number
  /** The base branch's name. */
  into: string
  /** The last record, or why there is none. */
  record: CiRecord | string
}): RunPlan {
  const git = gitIn(root)
  const ask = (...args: string[]) => {
    const { status, stdout } = git(args)
    if (status !== 0) throw new Error(`git ${args[0]} failed`)
    return stdout.trim()
  }
  const lines = (text: string) => text.split('\n').filter(Boolean)
  const now = {
    commit: ask('rev-parse', 'HEAD'),
    head,
    base: ask('merge-base', base, 'HEAD'),
  }
  const refused =
    typeof record === 'string'
      ? record
      : record.pull !== pull
        ? `the record is of #${record.pull}`
        : record.into !== into
          ? `the PR went into ${record.into} before`
          : null
  const whole = lines(
    ask('diff', '--name-only', '--no-renames', `${base}...HEAD`),
  )
  const files = lines(ask('ls-files'))
  const wholePlan = planForDiff(whole)

  const older: CiRecord['suites'] = {}
  const checked = new Map<string, string | null>()
  const changes = new Map<string, string[]>()
  const changesFrom = (commit: string) => {
    if (!changes.has(commit)) changes.set(commit, changedSince(git, commit))
    return changes.get(commit)!
  }
  const decided = SUITES.map((suite) => {
    const tested = typeof record === 'string' ? undefined : record.suites[suite]
    let problem = refused
    if (!problem && !tested) problem = 'no earlier run finished it'
    if (!problem && tested) {
      const key = `${tested.commit} ${tested.head}`
      if (!checked.has(key)) checked.set(key, untrusted(git, tested, head))
      problem = checked.get(key)!
    }
    const since = problem ? null : tested!
    if (since) older[suite] = since
    const changed = since ? changesFrom(since.commit) : whole
    const plan = planForDiff(changed)
    // A file that is gone has nothing to run.
    const failed = since ? since.failed.filter((f) => files.includes(f)) : []
    const code = changed.filter((file) => !isText(file))
    // A test may read a file the graph does not follow, and the root scripts'
    // tests read the whole repository. So the tests the PR itself changed run
    // again when such a file changes.
    const unseen =
      since &&
      code.some((file) =>
        suite === '.' ? !TEST.test(file) : !IN_GRAPH.test(file),
      )
        ? whole.filter(
            (file) =>
              TEST.test(file) && files.includes(file) && isOf(suite, file),
          )
        : []
    const again = [...new Set([...failed, ...unseen])]
    // The plan picks by path. What the push changed may reach a suite through
    // the imports instead: the PR's stories run for anything under them, and a
    // folder for a test of its own.
    const reached = plan.full === null ? reachedTests(root, files, changed) : []
    const runs =
      again.length > 0 ||
      (suite === 'stories'
        ? plan.stories ||
          (wholePlan.stories &&
            code.some((f) => UNDER_STORIES.test(f) && !TEST.test(f)))
        : plan.vitest.includes(suite) || reached.some((f) => isOf(suite, f)))
    return {
      suite,
      changed,
      reached: [...new Set([...reached, ...again])],
      // Left out only when neither the push nor the PR asks for it.
      skip: plan.skip.filter(
        (file) => wholePlan.skip.includes(file) && !again.includes(file),
      ),
      plan: {
        runs,
        full: plan.full,
        since: since && { commit: since.commit, again },
        why: since
          ? `what this PR's run on ${short(since.head)} tested (${short(since.commit)})${failed.length > 0 ? `, and ${failed.map((f) => `\`${f}\``).join(', ')} failed there` : ''}`
          : `the base branch, the whole PR: ${problem}`,
      } satisfies SuitePlan,
    }
  })
  const of = (suite: Suite) => decided.find((one) => one.suite === suite)!
  const parts = (suite: 'frontend' | 'packages/engine') => {
    const { changed, reached, plan } = of(suite)
    return partsFor(suite, { full: plan.full, changed, reached })
  }
  const asked: RunPlan['asked'] = {}
  for (const { suite, plan } of decided) {
    // A PR into a `spec/*` leaves the stories to the spec's own PR.
    if (suite === 'stories' && into.startsWith('spec/')) continue
    if (!plan.runs) asked[suite] = 0
    else if (suite === 'stories') asked[suite] = STORY_PARTS
    else
      asked[suite] =
        suite === 'frontend' || suite === 'packages/engine' ? parts(suite) : 1
  }
  return {
    pull,
    into,
    now,
    suites: Object.fromEntries(
      decided.map(({ suite, plan }) => [suite, plan]),
    ) as Record<Suite, SuitePlan>,
    older,
    asked,
    skip: of('packages/engine').skip,
  }
}

const list = (parts: number | undefined) =>
  JSON.stringify(
    Array.from({ length: Math.max(1, parts ?? 1) }, (_, i) => i + 1),
  )

/** The plan as `$GITHUB_OUTPUT` lines. */
export const outputs = (plan: RunPlan): string[] => [
  `vitest=${SUITES.filter((suite) => suite !== 'stories' && plan.suites[suite].runs).join(' ')}`,
  `stories=${plan.suites.stories.runs}`,
  `skip=${plan.skip.join(' ')}`,
  `app-parts=${list(plan.asked.frontend)}`,
  `engine-parts=${list(plan.asked['packages/engine'])}`,
  `plan=${JSON.stringify(plan)}`,
]

/** What the run's summary says of the plan. */
export const summary = (plan: RunPlan): string =>
  [
    '### What this run tests',
    '',
    `The commit ${short(plan.now.commit)}: the PR at ${short(plan.now.head)} on the base at ${short(plan.now.base)}.`,
    '',
    '| Suite | Runs | Compared with |',
    '|---|---|---|',
    ...SUITES.filter((suite) => plan.asked[suite] !== undefined).map(
      (suite) => {
        const { runs, full, why } = plan.suites[suite]
        const what = !runs
          ? 'nothing affected'
          : full
            ? `everything: ${full}`
            : 'what is affected'
        return `| ${suite === '.' ? 'root scripts' : suite} | ${what} | ${why} |`
      },
    ),
    '',
  ].join('\n')

if (import.meta.main) {
  const { HEAD_SHA, PULL, INTO, GITHUB_STEP_SUMMARY } = process.env
  const [base, folder] = process.argv.slice(2)
  if (!base || !HEAD_SHA || !PULL || !INTO)
    throw new Error(
      'usage: HEAD_SHA=… PULL=… INTO=… node scripts/plan-run.ts <base ref> [<folder>]',
    )
  const file = folder && join(folder, 'record.json')
  const plan = planRun({
    root: gitIn('.')(['rev-parse', '--show-toplevel']).stdout.trim(),
    base,
    head: HEAD_SHA,
    pull: Number(PULL),
    into: INTO,
    record:
      file && existsSync(file)
        ? (readRecord(readFileSync(file, 'utf8')) ??
          'the record of the last run cannot be read')
        : 'no earlier run of this PR left a record',
  })
  if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, summary(plan))
  console.error(summary(plan))
  console.log(outputs(plan).join('\n'))
}
