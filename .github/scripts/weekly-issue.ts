// The issue of the weekly update of the Catálogo (#4081, spec #4075): a run
// that did not publish opens one with the label `weekly-catalog`, or comments
// on the open one, with the reason and the run's link; the next one that
// publishes closes it. A dry run never gets here.
//
// The reason is what each job left in its `stopped` output, a JSON list of the
// sentences it also put in the public log (`frontend/scripts/weekly-catalog.ts`
// and `weekly-publish.ts`): the step, the kind of failure and the numbers of a
// check. Nothing else of a run is quoted. A run that was cancelled is red here,
// unlike a cancelled night: the week went by with nothing published.
//
// The workflow calls it last, with `issues: write` on that job only:
//   GH_TOKEN=... REPO=owner/name RUN_URL=... BUILD=<result> \
//     BUILD_STOPPED=<output> PUBLISH=<result> PUBLISH_STOPPED=<output> \
//     node .github/scripts/weekly-issue.ts
// `DRY_RUN=1` prints what it would do and writes nothing.
import {
  carryOut,
  decide,
  gh,
  type Kind,
  type Night,
  openIssue,
} from './nightly-issue.ts'

export const WEEKLY: Kind = {
  label: 'weekly-catalog',
  title: 'The weekly update of the Catálogo did not publish',
  subject: 'The weekly update of the Catálogo',
}

type Job = {
  /** `needs.<job>.result`. */
  result: string
  /** `needs.<job>.outputs.stopped`, empty when it died before its end. */
  stopped: string
}

/** The sentences a job left. */
function reasonsOf({ result, stopped }: Job): string[] {
  if (result === 'cancelled') return ['it was cancelled before it ended.']
  try {
    const reasons: unknown = JSON.parse(stopped)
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

/** What the run was: green when both jobs passed, and red otherwise. */
export function readWeekly({
  jobs: { build, publish },
  runUrl,
}: {
  jobs: Record<'build' | 'publish', Job>
  runUrl: string
}): Night {
  const lines = (job: string, reasons: readonly string[]) =>
    reasons.map((reason) => `- \`${job}\`: ${reason}`)
  const red = (found: readonly string[]): Night => ({
    state: 'red',
    body: [`${WEEKLY.subject} did not publish: ${runUrl}`, '', ...found].join(
      '\n',
    ),
  })
  if (build.result !== 'success') return red(lines('build', reasonsOf(build)))
  if (publish.result === 'skipped')
    return red(
      lines('publish', [
        'it did not run, though the build passed: its plan was lost.',
      ]),
    )
  if (publish.result !== 'success')
    return red(lines('publish', reasonsOf(publish)))
  return { state: 'green', body: `${WEEKLY.subject} is published: ${runUrl}` }
}

if (import.meta.main) {
  const { REPO, RUN_URL, DRY_RUN, ...env } = process.env
  if (!REPO || !RUN_URL || !env.BUILD || !env.PUBLISH)
    throw new Error(
      'weekly-issue: REPO, RUN_URL, BUILD and PUBLISH are required',
    )
  const run = readWeekly({
    jobs: {
      build: { result: env.BUILD, stopped: env.BUILD_STOPPED ?? '' },
      publish: { result: env.PUBLISH, stopped: env.PUBLISH_STOPPED ?? '' },
    },
    runUrl: RUN_URL,
  })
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
