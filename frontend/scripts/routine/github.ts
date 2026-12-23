// What the routine asks of GitHub (#2933), as the owner's account whatever account `gh` is on: another session may
// switch it at any moment.

import type { Check, PullRequest } from './gate.ts'
import { run, type Execute } from './workspace.ts'

export const OWNER = 'YgorPerez'
const REPO = `${OWNER}/filmes`

type Rollup = {
  number: number
  state: PullRequest['state']
  author: { login: string }
  baseRefName: string
  headRefName: string
  headRefOid: string
  isCrossRepository: boolean
  isDraft: boolean
  mergeable: string
  mergeCommit: { oid: string } | null
}

export type Published = PullRequest & { merge: string | null }

export class GitHub {
  private readonly execute: Execute
  constructor(execute: Execute = run) {
    this.execute = execute
  }

  /** The owner's token; it is never written to a file or to a log. */
  token = async () => {
    const { stdout } = await this.execute('gh', [
      ...['auth', 'token', '--user', OWNER],
    ])
    return stdout.trim()
  }

  private async gh(...args: string[]) {
    const { stdout } = await this.execute('gh', args, {
      env: { ...process.env, GH_TOKEN: await this.token(), NO_COLOR: '1' },
    })
    return stdout.trim()
  }

  private api = async <A>(path: string): Promise<A> =>
    JSON.parse(await this.gh('api', `repos/${REPO}/${path}`)) as A

  /** Opens the PR of `branch`, or finds the one a run that died opened. */
  async open(branch: string, title: string, body: string): Promise<number> {
    const known = JSON.parse(
      await this.gh(
        ...['pr', 'list', '-R', REPO, '--head', branch, '--state', 'all'],
        ...['--json', 'number'],
      ),
    ) as { number: number }[]
    if (known[0]) return known[0].number
    const url = await this.gh(
      ...['pr', 'create', '-R', REPO, '--base', 'master', '--head', branch],
      ...['--title', title, '--body', body],
    )
    return Number(/\/pull\/(\d+)$/.exec(url)?.[1])
  }

  async read(number: number): Promise<Published> {
    const pr = JSON.parse(
      await this.gh(
        ...['pr', 'view', String(number), '-R', REPO, '--json'],
        'number,state,author,baseRefName,headRefName,headRefOid,isCrossRepository,isDraft,mergeable,mergeCommit',
      ),
    ) as Rollup
    return {
      number: pr.number,
      state: pr.state,
      author: pr.author.login,
      base: pr.baseRefName,
      branch: pr.headRefName,
      head: pr.headRefOid,
      fork: pr.isCrossRepository,
      draft: pr.isDraft,
      mergeable: pr.mergeable,
      merge: pr.mergeCommit?.oid ?? null,
    }
  }

  /** The checks of one commit, the newest run of each. */
  async checks(commit: string): Promise<Check[]> {
    const { check_runs: runs } = await this.api<{
      check_runs: {
        name: string
        app: { slug: string }
        status: string
        conclusion: string | null
      }[]
    }>(`commits/${commit}/check-runs?filter=latest&per_page=100`)
    const { statuses } = await this.api<{
      statuses: { context: string; state: string }[]
    }>(`commits/${commit}/status`)
    return [
      ...runs.map(({ name, app, status, conclusion }) => ({
        name,
        app: app.slug,
        status,
        conclusion,
      })),
      ...statuses.map(({ context, state }) => ({
        name: context,
        app: 'status',
        status: state === 'pending' ? 'in_progress' : 'completed',
        conclusion: state === 'pending' ? null : state,
      })),
    ]
  }

  /** The end of what the failed jobs of a commit said. */
  async failedLogs(commit: string) {
    const { workflow_runs: runs } = await this.api<{
      workflow_runs: { id: number; conclusion: string | null }[]
    }>(`actions/runs?head_sha=${commit}&per_page=20`)
    const logs: string[] = []
    for (const { id, conclusion } of runs)
      if (conclusion === 'failure')
        logs.push(
          (
            await this.gh('run', 'view', String(id), '-R', REPO, '--log-failed')
          ).slice(-6000),
        )
    return logs.join('\n')
  }

  /** Merges that commit, or nothing when the PR has moved on. */
  merge = (number: number, commit: string) =>
    this.gh(
      ...['pr', 'merge', String(number), '-R', REPO, '--merge'],
      ...['--match-head-commit', commit],
    )

  /** Whether the app's JavaScript of a deploy that has `commit` went out:
   * the update runs once that deploy ended. */
  async appUpdated(contains: (deployed: string) => Promise<boolean>) {
    const done = async (workflow: string) => {
      const { workflow_runs: runs } = await this.api<{
        workflow_runs: {
          head_sha: string
          created_at: string
          updated_at: string
        }[]
      }>(`actions/workflows/${workflow}/runs?status=success&per_page=10`)
      return runs
    }
    const updates = await done('app-update.yml')
    for (const { head_sha: deployed, updated_at: ended } of await done(
      'deploy.yml',
    ))
      if (await contains(deployed))
        return updates.some(
          // Both clocks are GitHub's, to the second.
          ({ created_at: at }) => Date.parse(at) >= Date.parse(ended) - 5000,
        )
    return false
  }
}
