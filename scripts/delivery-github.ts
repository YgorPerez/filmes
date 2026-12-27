import { execFileSync } from 'node:child_process'
import type { History } from './delivery-time.ts'

type Run = { id: number; sha: string; prs: number[]; ticket: number | null }
type Job = {
  id: number
  name: string
  conclusion: string | null
  start: string | null
  end: string | null
  verifiedAt: string | null
}

// Project inside gh so that free text and runner details never enter the report.
function pages<T>(
  path: string,
  projection: string,
  stop?: (row: T) => boolean,
) {
  const rows: T[] = []
  for (let page = 1; page <= 10; page++) {
    const url = 'repos/YgorPerez/filmes/' + path + '&per_page=100&page=' + page
    const result = execFileSync(
      'gh',
      ['api', '--method', 'GET', url, '--jq', projection],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30000 },
    )
    const entries: T[] = JSON.parse(result)
    for (const row of entries) {
      if (stop?.(row)) return rows
      rows.push(row)
    }
    if (entries.length < 100) return rows
  }
  throw new Error('Metadata limit reached. Select a smaller window.')
}
// gh uses Go regexes. Put multiline mode in the pattern, not the jq scan flags.
export const ticketReference =
  /^(?:ticket|closes?|fix(?:es)?|resolves?) +#([0-9]+)/im
const ticketId =
  '[.head_branch // "" | scan("^ticket/([0-9]+)-") | .[0] | tonumber][0]'
function jobs(id: number) {
  return pages<Job>(
    'actions/runs/' + id + '/jobs?filter=all',
    `[.jobs[] | {
 id,name:(if .name=="publish" or .name=="publish-retry" then .name else "other" end),
 conclusion,start:.started_at,end:.completed_at,
 verifiedAt:([.steps[]? | select(.name=="Verify the live site" and .conclusion=="success") | .completed_at][0])
 }]`,
  )
}
export function collect(from: string, to: string): History {
  const since = Date.parse(from)
  const issues = pages<{ number: number; createdAt: string; pr: boolean }>(
    'issues?state=all&sort=created&direction=desc&since=' + from,
    '[.[] | {number,createdAt:.created_at,pr:(.pull_request!=null)}]',
    (i) => Date.parse(i.createdAt) < since,
  ).filter((i) => !i.pr && Date.parse(i.createdAt) < Date.parse(to))
  const ids = new Set(issues.map((i) => i.number))
  const pulls = pages<History['pulls'][number] & { ticket: number | null }>(
    'pulls?state=all&sort=created&direction=desc',
    `[.[] | {
 number,openedAt:.created_at,mergedAt:.merged_at,sha:.merge_commit_sha,
 target:(if .base.ref=="master" then "master" elif (.base.ref|startswith("spec/")) then "spec" else "other" end),
 ticket:(.head | {head_branch:.ref} | ${ticketId}),
 issues:([(.title,.body//"") | scan("(?${ticketReference.flags})${ticketReference.source}") | .[0] | tonumber]|unique)
 }]`,
    (p) => Date.parse(p.openedAt) < since,
  ).filter((p) => p.issues.some((n) => ids.has(n)))
  const runs = (workflow: string) =>
    pages<Run>(
      'actions/workflows/' +
        workflow +
        '.yml/runs?created=' +
        from.slice(0, 19) +
        'Z..' +
        to.slice(0, 19) +
        'Z',
      `[.workflow_runs[] | {id,sha:.head_sha,prs:[.pull_requests[].number],ticket:${ticketId}}]`,
    )
  const ci: History['ci'] = []
  for (const run of runs('pr')) {
    const matches = pulls.filter((p) =>
      run.prs.length
        ? run.prs.includes(p.number)
        : run.ticket !== null && p.ticket === run.ticket,
    )
    if (matches.length !== 1) continue
    for (const job of jobs(run.id)) {
      if (job.conclusion !== 'skipped')
        ci.push({
          id: job.id,
          pr: matches[0].number,
          start: job.start,
          end: job.end,
        })
    }
  }
  const deploys = runs('deploy').map(({ id, sha }) => ({
    id,
    sha,
    jobs: jobs(id),
  }))
  return { issues, pulls, ci, deploys }
}
