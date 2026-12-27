// The issue of a run that watches a branch and no PR: the nightly (map #1189,
// ticket #1192), and the suite and the Android app after a merge to `master`
// (#3001). A red run opens one issue with the kind's label, or comments on
// the open one, with each branch, its failing jobs, the run's link and, after
// a merge, the suspect PRs: the ones merged since the last green run. The
// first green run closes it. One that was cancelled, with no failing job,
// changes nothing.
//
// The workflow calls it last, with `issues: write` on that job only:
//   GH_TOKEN=... REPO=owner/name RUN_ID=... RUN_URL=... SUITE=<result> \
//     KIND=<nightly|master|android> node .github/scripts/nightly-issue.ts
// `DRY_RUN=1` prints what it would do and writes nothing.
import {
  carryOut,
  decide,
  gh,
  type Kind,
  type Night,
  openIssue,
} from './issue.ts'

export const KINDS = {
  nightly: {
    label: 'nightly',
    title: 'The nightly run is red',
    subject: 'The nightly run',
  },
  master: {
    label: 'master-red',
    title: 'The suite is red on master',
    subject: 'The suite after a merge',
    workflow: 'master.yml',
  },
  android: {
    label: 'master-red',
    title: 'The Android app is red on master',
    subject: 'The Android app after a merge',
    workflow: 'finder.yml',
  },
} satisfies Record<string, Kind>

/** A job of the run, as the API lists it. */
export type Job = { name: string; conclusion: string | null }

const FAILED = new Set(['failure', 'timed_out', 'startup_failure'])

/** A job of the suite is `suite (<branch>) / <job>`; any other job (the one
 * that lists the branches) belongs to the run itself. */
function branchAndJob(name: string) {
  const match = /^[^(]*\((.+?)\) \/ (.+)$/.exec(name)
  return match
    ? { branch: match[1]!, job: match[2]! }
    : { branch: 'the run', job: name }
}

/** What the night was: red with any failing job, green when the suite
 * passed on every branch, and unknown otherwise (a cancelled run). */
export function readNight({
  jobs,
  suite,
  runUrl,
  kind = KINDS.nightly,
  suspects = [],
}: {
  jobs: Job[]
  suite: string
  runUrl: string
  kind?: Kind
  /** The PRs merged since the last green run. */
  suspects?: readonly number[]
}): Night {
  const failing = new Map<string, string[]>()
  for (const { name, conclusion } of jobs) {
    if (!FAILED.has(conclusion ?? '')) continue
    const { branch, job } = branchAndJob(name)
    failing.set(branch, [...(failing.get(branch) ?? []), job])
  }
  if (failing.size > 0)
    return {
      state: 'red',
      body: [
        `${kind.subject} failed: ${runUrl}`,
        '',
        ...[...failing].map(
          ([branch, names]) =>
            `- \`${branch}\`: ${names.map((n) => `\`${n}\``).join(', ')}`,
        ),
        ...(suspects.length > 0
          ? [
              '',
              `Merged since the last green run: ${suspects.map((n) => `#${n}`).join(', ')}.`,
            ]
          : []),
      ].join('\n'),
    }
  if (suite === 'success')
    return { state: 'green', body: `${kind.subject} is green: ${runUrl}` }
  return { state: 'unknown' }
}

/** The PRs a list of commit messages merged, newest first. */
export const mergedIn = (messages: readonly string[]) =>
  [
    ...new Set(
      messages.flatMap((message) => {
        const number = /^Merge pull request #(\d+)/.exec(message)?.[1]
        return number ? [Number(number)] : []
      }),
    ),
  ].reverse()

if (import.meta.main) {
  const { REPO, RUN_ID, RUN_URL, SUITE, DRY_RUN, SHA } = process.env
  const kind: Kind =
    KINDS[(process.env.KIND ?? 'nightly') as keyof typeof KINDS]
  if (!REPO || !RUN_ID || !RUN_URL)
    throw new Error('nightly-issue: REPO, RUN_ID and RUN_URL are required')
  const jobs: Job[] = gh([
    'api',
    '--paginate',
    `repos/${REPO}/actions/runs/${RUN_ID}/jobs`,
    '--jq',
    '.jobs[] | {name, conclusion}',
  ])
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
  const suspects = () => {
    if (!kind.workflow || !SHA) return []
    const green = gh([
      'api',
      `repos/${REPO}/actions/workflows/${kind.workflow}/runs?branch=master&event=push&status=success&per_page=1`,
      '--jq',
      '.workflow_runs[0].head_sha // empty',
    ]).trim()
    // Before the first green run, only this merge.
    const path = green ? `compare/${green}...${SHA}` : `commits/${SHA}`
    const messages = green
      ? '.commits[].commit.message | split("\\n")[0]'
      : '.commit.message | split("\\n")[0]'
    return mergedIn(
      gh(['api', `repos/${REPO}/${path}`, '--jq', messages]).split('\n'),
    )
  }
  const action = decide(
    readNight({
      jobs,
      suite: SUITE ?? '',
      runUrl: RUN_URL,
      kind,
      suspects: suspects(),
    }),
    openIssue(REPO, kind),
  )
  carryOut('nightly-issue', action, REPO, kind, Boolean(DRY_RUN))
}
