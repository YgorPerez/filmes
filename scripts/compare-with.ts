// Vitest's `--changed` for one suite of a PR's run, one argument a line, from
// the plan in `PLAN` (`plan-run.ts`): the base branch, or what an earlier run
// of the PR tested (`ci-record.ts`). It prints nothing when everything runs.
//
//   PLAN=… TEST_BASE=origin/master node scripts/compare-with.ts <suite>
import { gitIn, hasCommit, pointToCompare, type Suite } from './ci-record.ts'
import type { RunPlan } from './plan-run.ts'

if (import.meta.main) {
  const { PLAN, TEST_BASE } = process.env
  const suite = process.argv[2] as Suite
  if (!PLAN || !TEST_BASE || !suite)
    throw new Error('usage: PLAN=… TEST_BASE=… compare-with.ts <suite>')
  const plan = JSON.parse(PLAN) as RunPlan
  const { full, since, why } = plan.suites[suite]
  if (full) console.error(`${suite}: everything, since ${full}.`)
  else {
    console.error(`${suite}: compared with ${why}.`)
    const root = gitIn('.')(['rev-parse', '--show-toplevel']).stdout.trim()
    if (since && !hasCommit(gitIn(root), since.commit))
      throw new Error(`${since.commit} cannot be fetched`)
    console.log('--changed')
    console.log(
      since ? pointToCompare(root, since, plan.now.commit) : TEST_BASE,
    )
  }
}
