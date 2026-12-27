// The issue of the weekly update of the Catálogo (#4081, spec #4075): a run
// that did not publish opens one with the label `weekly-catalog`, or comments
// on the open one, with the reason and the run's link; the next one that
// publishes closes it. A dry run never gets here.
//
// The reason is what each job left in its `stopped` output, a JSON list of the
// sentences it also put in the public log (`frontend/scripts/weekly-catalog.ts`
// and `weekly-publish.ts`): the step, the kind of failure and the numbers of a
// check. Nothing else of a run is quoted. A run that was cancelled is red here,
// unlike a cancelled night: the week went by with nothing published. A
// publication that lost its turn to a deploy and then went through is not:
// only the last of its three tries counts.
//
// The workflow calls it last, with `issues: write` on that job only:
//   GH_TOKEN=... REPO=owner/name RUN_URL=... JOBS=<the needs, as JSON> \
//     node .github/scripts/weekly-issue.ts
// `DRY_RUN=1` prints what it would do and writes nothing.
import {
  carryOut,
  decide,
  gh,
  type Kind,
  type Night,
  openIssue,
} from './issue.ts'

export const WEEKLY: Kind = {
  label: 'weekly-catalog',
  title: 'The weekly update of the Catálogo did not publish',
  subject: 'The weekly update of the Catálogo',
}

/** A job the issue waited for, as `needs` has it. */
type Job = {
  result: string
  /** `stopped` is empty when it died before its end. */
  outputs?: { stopped?: string }
}

/** The tries of the publication, in order. */
const TRIES = ['publish', 'publish-2', 'publish-3'] as const

type Jobs = { build: Job } & Partial<Record<string, Job>>

/** The sentences a job left. */
function reasonsOf({ result, outputs }: Job): string[] {
  if (result === 'cancelled') return ['it was cancelled before it ended.']
  try {
    const reasons: unknown = JSON.parse(outputs?.stopped ?? '')
    if (
      Array.isArray(reasons) &&
      reasons.length > 0 &&
      reasons.every((reason) => typeof reason === 'string')
    )
      return reasons
  } catch {
    // Empty, or not what the scripts write: the job's result says the rest.
  }
  return ['it failed without a reason: the log has the step.']
}

/** Why the publication, whose tries that began are `tries`, is not live. */
function publicationReasons(jobs: Jobs, tries: readonly Job[]): string[] {
  const last = tries.at(-1)
  if (last === undefined)
    return [
      jobs['turn']?.result === 'skipped'
        ? 'it did not run, though the build passed: its plan was lost.'
        : 'it did not run: the wait for the deploys did not end.',
    ]
  if (tries.length === TRIES.length && last.result === 'cancelled')
    return [
      `it lost its turn to a deploy ${TRIES.length} times, and nothing changed: run the failed jobs again.`,
    ]
  return reasonsOf(last)
}

/** What the run was: green when the build and the last try of the publication
 * passed, and red otherwise. */
export function readWeekly({
  jobs,
  runUrl,
}: {
  jobs: Jobs
  runUrl: string
}): Night {
  const red = (job: string, reasons: readonly string[]): Night => ({
    state: 'red',
    body: [
      `${WEEKLY.subject} did not publish: ${runUrl}`,
      '',
      ...reasons.map((reason) => `- \`${job}\`: ${reason}`),
    ].join('\n'),
  })
  if (jobs.build.result !== 'success')
    return red('build', reasonsOf(jobs.build))
  const tries = TRIES.flatMap((name) => jobs[name] ?? []).filter(
    ({ result }) => result !== 'skipped',
  )
  if (tries.at(-1)?.result !== 'success')
    return red('publish', publicationReasons(jobs, tries))
  return { state: 'green', body: `${WEEKLY.subject} is published: ${runUrl}` }
}

if (import.meta.main) {
  const { REPO, RUN_URL, DRY_RUN, JOBS } = process.env
  if (!REPO || !RUN_URL || !JOBS)
    throw new Error('weekly-issue: REPO, RUN_URL and JOBS are required')
  const run = readWeekly({ jobs: JSON.parse(JOBS) as Jobs, runUrl: RUN_URL })
  const action = decide(run, openIssue(REPO, WEEKLY))
  // `gh issue create` fails on a label the repository does not have.
  if (action.kind === 'create' && !DRY_RUN)
    gh([
      'label',
      'create',
      WEEKLY.label,
      '-R',
      REPO,
      '--force',
      '--color',
      'B60205',
      '--description',
      'The weekly update of the Catálogo did not publish (weekly-catalog.yml)',
    ])
  carryOut('weekly-issue', action, REPO, WEEKLY, Boolean(DRY_RUN))
}
