// The night run's issue (map #1189, ticket #1192). A red night opens one
// issue with the label `nightly`, or comments on the open one, with each
// branch, its failing jobs and the run's link; the first green night closes
// it. A night that was cancelled, with no failing job, changes nothing.
//
// `nightly.yml` calls it last, with `issues: write` on that job only:
//   GH_TOKEN=... REPO=owner/name RUN_ID=... RUN_URL=... SUITE=<result> \
//     node .github/scripts/nightly-issue.ts
// `DRY_RUN=1` prints what it would do and writes nothing.
import { execFileSync } from 'node:child_process'

export const LABEL = 'nightly'
export const TITLE = 'The nightly run is red'

/** A job of the run, as the API lists it. */
export type Job = { name: string; conclusion: string | null }

export type Night =
  | { state: 'red'; body: string }
  | { state: 'green'; body: string }
  | { state: 'unknown' }

export type Action =
  | { kind: 'create'; body: string }
  | { kind: 'comment'; issue: number; body: string }
  | { kind: 'close'; issue: number; body: string }
  | { kind: 'none' }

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
}: {
  jobs: Job[]
  suite: string
  runUrl: string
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
        `The nightly run failed: ${runUrl}`,
        '',
        ...[...failing].map(
          ([branch, names]) =>
            `- \`${branch}\`: ${names.map((n) => `\`${n}\``).join(', ')}`,
        ),
      ].join('\n'),
    }
  if (suite === 'success')
    return { state: 'green', body: `The nightly run is green: ${runUrl}` }
  return { state: 'unknown' }
}

/** What to do with the night, given the open issue (or none). */
export function decide(night: Night, open: number | null): Action {
  if (night.state === 'red')
    return open === null
      ? { kind: 'create', body: night.body }
      : { kind: 'comment', issue: open, body: night.body }
  if (night.state === 'green' && open !== null)
    return { kind: 'close', issue: open, body: night.body }
  return { kind: 'none' }
}

/** The `gh` arguments of an action; none for `none`. */
export function ghArgs(action: Action, repo: string): string[] {
  switch (action.kind) {
    case 'create':
      return [
        'issue',
        'create',
        '-R',
        repo,
        '--label',
        LABEL,
        '--title',
        TITLE,
        '--body',
        action.body,
      ]
    case 'comment':
      return [
        'issue',
        'comment',
        String(action.issue),
        '-R',
        repo,
        '--body',
        action.body,
      ]
    case 'close':
      return [
        'issue',
        'close',
        String(action.issue),
        '-R',
        repo,
        '--comment',
        action.body,
      ]
    case 'none':
      return []
  }
}

const gh = (args: string[]) => execFileSync('gh', args, { encoding: 'utf8' })

if (import.meta.main) {
  const { REPO, RUN_ID, RUN_URL, SUITE, DRY_RUN } = process.env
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
  const open = gh([
    'issue',
    'list',
    '-R',
    REPO,
    '--label',
    LABEL,
    '--state',
    'open',
    '--json',
    'number',
    '--jq',
    '.[0].number // empty',
  ]).trim()
  const action = decide(
    readNight({ jobs, suite: SUITE ?? '', runUrl: RUN_URL }),
    open === '' ? null : Number(open),
  )
  const args = ghArgs(action, REPO)
  console.log(`nightly-issue: ${action.kind}`)
  if (args.length > 0 && !DRY_RUN) console.log(gh(args).trim())
  else if (args.length > 0) console.log(`gh ${args.join(' ')}`)
}
