// What the routine asks of GitHub (#2933), as the owner's account whatever account `gh` is on: another session may
// switch it at any moment.

import type { Check, PullRequest } from './gate.ts'
import { inTurn, run, type Execute } from './workspace.ts'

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

/** The owner's token; it is never written to a file or to a log. */
export const tokenOf = async (execute: Execute) =>
  (await execute('gh', ['auth', 'token', '--user', OWNER])).stdout.trim()

type Run = {
  id: number
  head_sha: string
  conclusion: string | null
  created_at: string
  updated_at: string
}

type Api = <A>(path: string) => Promise<A>
type Runs = (path: string) => Promise<Run[]>

/** The checks of one commit, the newest run of each. */
const checksOf =
  (api: Api) =>
  async (commit: string): Promise<Check[]> => {
    const [{ check_runs: checks }, { statuses }] = await Promise.all([
      api<{
        check_runs: {
          name: string
          app: { slug: string }
          status: string
          conclusion: string | null
        }[]
      }>(`commits/${commit}/check-runs?filter=latest&per_page=100`),
      api<{ statuses: { context: string; state: string }[] }>(
        `commits/${commit}/status`,
      ),
    ])
    return [
      ...checks.map(({ name, app, status, conclusion }) => ({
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

/** What the suite of `master` said of a commit that has the merge. A
 * newer merge cancels the older run, and its own tests both. */
const suiteAfterMerge =
  (runs: Runs) =>
  async (
    workflow: 'master.yml' | 'finder.yml',
    contains: (commit: string) => Promise<boolean>,
  ): Promise<'green' | 'red' | 'waiting'> => {
    const ran = (
      await runs(
        `workflows/${workflow}/runs?branch=master&event=push&status=completed&per_page=20`,
      )
    ).filter(({ conclusion }) => conclusion !== 'cancelled')
    const has = await inTurn(ran, ({ head_sha: sha }) => contains(sha))
    const ours = ran.filter((_, i) => has[i])
    if (ours.some(({ conclusion }) => conclusion === 'success')) return 'green'
    return ours.length > 0 ? 'red' : 'waiting'
  }

/** Whether the app's JavaScript of a deploy that has `commit` went out:
 * the update runs once that deploy ended. */
const appUpdated =
  (runs: Runs) => async (contains: (deployed: string) => Promise<boolean>) => {
    const [updates, deploys] = await Promise.all(
      ['app-update.yml', 'deploy.yml'].map((workflow) =>
        runs(`workflows/${workflow}/runs?status=success&per_page=10`),
      ),
    )
    const has = await inTurn(deploys!, ({ head_sha: sha }) => contains(sha))
    const deploy = deploys!.find((_, i) => has[i])
    return (
      deploy !== undefined &&
      updates!.some(
        // Both clocks are GitHub's, to the second.
        ({ created_at: at }) =>
          Date.parse(at) >= Date.parse(deploy.updated_at) - 5000,
      )
    )
  }

type Gh = (...args: string[]) => Promise<string>

/** Opens the PR of `branch`, or finds the one a run that died opened. */
const openPr =
  (gh: Gh) => async (branch: string, title: string, body: string) => {
    const known = JSON.parse(
      await gh(
        'pr',
        'list',
        '-R',
        REPO,
        '--head',
        branch,
        '--state',
        'all',
        '--json',
        'number',
      ),
    ) as { number: number }[]
    if (known[0]) return known[0].number
    const url = await gh(
      'pr',
      'create',
      '-R',
      REPO,
      '--base',
      'master',
      '--head',
      branch,
      '--title',
      title,
      '--body',
      body,
    )
    return Number(/\/pull\/(\d+)$/.exec(url)?.[1])
  }

const readPr =
  (gh: Gh) =>
  async (number: number): Promise<Published> => {
    const pr = JSON.parse(
      await gh(
        'pr',
        'view',
        String(number),
        '-R',
        REPO,
        '--json',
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

export function makeGitHub(execute: Execute = run) {
  const gh = async (...args: string[]) => {
    const { stdout } = await execute('gh', args, {
      env: {
        ...process.env,
        GH_TOKEN: await tokenOf(execute),
        NO_COLOR: '1',
      },
    })
    return stdout.trim()
  }
  const api: Api = async <A>(path: string) =>
    JSON.parse(await gh('api', `repos/${REPO}/${path}`)) as A
  const runs = async (path: string) =>
    (await api<{ workflow_runs: Run[] }>(`actions/${path}`)).workflow_runs

  return {
    token: () => tokenOf(execute),
    open: openPr(gh),
    read: readPr(gh),
    checks: checksOf(api),
    suiteAfterMerge: suiteAfterMerge(runs),
    appUpdated: appUpdated(runs),

    /** The end of what the failed jobs of a commit said. */
    failedLogs: async (commit: string) => {
      const failed = (await runs(`runs?head_sha=${commit}&per_page=20`)).filter(
        ({ conclusion }) => conclusion === 'failure',
      )
      const logs = await inTurn(failed, ({ id }) =>
        gh('run', 'view', String(id), '-R', REPO, '--log-failed'),
      )
      return logs.map((log) => log.slice(-6000)).join('\n')
    },

    /** Merges that commit, or nothing when the PR has moved on. */
    merge: (number: number, commit: string) =>
      gh(
        'pr',
        'merge',
        String(number),
        '-R',
        REPO,
        '--merge',
        '--match-head-commit',
        commit,
      ),

    /** Whether the owner's `master` waits for a repair. */
    masterRed: async () =>
      (await api<unknown[]>('issues?labels=master-red&state=open&per_page=1'))
        .length > 0,
  }
}

export type GitHub = ReturnType<typeof makeGitHub>
