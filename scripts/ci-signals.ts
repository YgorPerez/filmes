import { processFailure } from './process-failure.ts'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { envWithoutHookGit } from './git-env.ts'
import { mkdirSync, readFileSync } from 'node:fs'

type Pull = {
  updatedAt?: string
  number: number
  headRefOid: string
  state: string
  isDraft: boolean
  mergeStateStatus: string
  reviewDecision: string
  reviewRequests: unknown[]
}
type Step = { number: number; conclusion: string }
type Check = {
  id: number
  jobId?: number
  head_sha: string
  name: string
  status: string
  conclusion: string | null
  completed_at: string | null
  steps?: Step[]
}
type Snapshot = { pull: Pull; checks: Check[] }

function groupOf(name: string) {
  const group = name.split(' ')[0]
  return [
    'plan',
    'auto-fix',
    'auto-fix-push',
    'check-code',
    'react-compiler',
    'code-health',
    'check-app',
    'check-engine',
    'stories',
    'build',
    'e2e',
    'report',
    'client',
    'android',
    'kotlin',
    'flaky-issues',
    'old-caches',
    'run',
    'linux',
    'windows',
    'release',
    'screens',
  ].includes(group)
    ? group
    : 'other'
}

function nextAction(pull: Pull, current: Check[], failed: boolean) {
  if (pull.state !== 'OPEN') return 'closed'
  if (pull.mergeStateStatus === 'DIRTY') return 'conflict'
  if (failed) return 'fix'
  if (current.some((c) => c.status !== 'completed')) return 'wait'
  if (current.some((c) => c.conclusion === 'cancelled')) return 'retry'
  if (
    !current.some((c) => c.conclusion === 'success') ||
    current.some(
      (c) => !['success', 'neutral', 'skipped'].includes(c.conclusion ?? ''),
    )
  )
    return 'unknown'
  if (pull.isDraft) return 'draft'
  if (pull.reviewDecision === 'CHANGES_REQUESTED') return 'changes'
  if (pull.reviewDecision === 'REVIEW_REQUIRED' || pull.reviewRequests.length)
    return 'review'
  if (pull.mergeStateStatus === 'UNKNOWN') return 'unknown'
  return pull.mergeStateStatus === 'CLEAN' ? 'ready' : 'blocked'
}

function claim(pull: Pull, fixture: boolean) {
  const result = spawnSync('git', ['rev-parse', '--git-common-dir'], {
    stdio: ['ignore', 'pipe', 'ignore'],
    encoding: 'utf8',
    windowsHide: true,
    env: envWithoutHookGit(),
  })
  if (result.error || result.status !== 0)
    throw new SignalError('git-read', processFailure(result))
  const common = result.stdout.trim()
  const folder = join(common, fixture ? 'ci-signals-fixture' : 'ci-signals')
  mkdirSync(folder, { recursive: true })
  try {
    mkdirSync(join(folder, String(pull.number) + '-' + pull.headRefOid))
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false
    throw error
  }
}

function summarize({ pull, checks }: Snapshot, now: number, fixture: boolean) {
  if (
    typeof pull.headRefOid !== 'string' ||
    !Number.isSafeInteger(pull.number) ||
    pull.number <= 0 ||
    !/^[a-f0-9]{40}$/.test(pull.headRefOid)
  )
    throw new SignalError('invalid-input')
  const head = pull.headRefOid
  const groups = new Map<
    string,
    { group: string; job: number | null; step: number | null }
  >()
  const latest = new Map<string, Check>()
  for (const check of checks) {
    if (check.head_sha === head && check.id > (latest.get(check.name)?.id ?? 0))
      latest.set(check.name, check)
  }
  const current = [...latest.values()]
  for (const check of current) {
    if (
      !['failure', 'timed_out', 'startup_failure', 'action_required'].includes(
        check.conclusion ?? '',
      )
    )
      continue
    const group = groupOf(check.name)
    const step =
      check.steps
        ?.filter(
          (s) => Number.isSafeInteger(s.number) && s.conclusion === 'failure',
        )
        .sort((a, b) => a.number - b.number)[0]?.number ?? null
    const prior = groups.get(group)
    if (!prior || (step ?? Infinity) < (prior.step ?? Infinity))
      groups.set(group, { group, job: check.jobId ?? null, step })
  }
  const action = nextAction(pull, current, groups.size > 0)
  const since = Math.max(
    pull.updatedAt ? Date.parse(pull.updatedAt) : 0,
    ...current
      .filter((c) => c.conclusion !== 'skipped')
      .map((c) => Date.parse(c.completed_at ?? '')),
  )
  const remind =
    action === 'ready' && now - since >= 600000 && claim(pull, fixture)
  return {
    version: 1,
    pull: pull.number,
    head,
    action,
    failures: [...groups.values()],
    remind,
  }
}

class SignalError extends Error {
  code?: string | number
  constructor(reason: string, code?: string | number) {
    super(reason)
    this.code = code
  }
}

function github<T>(args: string[]): T {
  const result = spawnSync('gh', args, {
    encoding: 'utf8',
    timeout: 15000,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  if (result.error || result.status !== 0) {
    const code = processFailure(result)
    throw new SignalError(
      code === 'ETIMEDOUT' ? 'github-timeout' : 'github-read',
      code,
    )
  }
  try {
    return JSON.parse(result.stdout)
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    throw new SignalError('github-invalid-json')
  }
}

function live(id: string): Snapshot {
  if (!/^[1-9]\d*$/.test(id)) throw new SignalError('invalid-input')
  const repo = 'YgorPerez/filmes'
  const read = () =>
    github<Pull>([
      'pr',
      'view',
      id,
      '-R',
      repo,
      '--json',
      'number,headRefOid,state,isDraft,mergeStateStatus,reviewDecision,reviewRequests,updatedAt',
      '--jq',
      '.reviewRequests |= map(true)',
    ])
  const before = read()
  const api = 'repos/' + repo
  const { checks, total } = github<{ checks: Check[]; total: number }>([
    'api',
    api +
      '/commits/' +
      before.headRefOid +
      '/check-runs?filter=latest&per_page=100',
    '--jq',
    '{total:.total_count,checks:[.check_runs[] | {id,name,head_sha,status,conclusion} + {completed_at:.completed_at,jobId:(try (.details_url | split("/job/")[1] | tonumber) catch null)}]}',
  ])
  if (total !== checks.length) throw new SignalError('incomplete-checks')
  const failures = checks.filter(
    (c) => c.conclusion === 'failure' || c.conclusion === 'timed_out',
  )
  for (const check of failures) {
    if (!Number.isSafeInteger(check.jobId)) continue
    check.steps = github<Step[]>([
      'api',
      api + '/actions/jobs/' + check.jobId,
      '--jq',
      '[.steps[]? | {number,conclusion}]',
    ])
  }
  const pull = read()
  if (before.headRefOid !== pull.headRefOid)
    throw new SignalError('head-changed')
  return { pull, checks }
}

try {
  const [input, file, at] = process.argv.slice(2)
  const fixture = input === '--fixture'
  const snapshot: Snapshot = fixture
    ? JSON.parse(readFileSync(file, 'utf8'))
    : live(input)
  const now = fixture ? Date.parse(at) : Date.now()
  if (
    !Number.isFinite(now) ||
    !Array.isArray(snapshot.checks) ||
    snapshot.checks.some(
      (c) =>
        !Number.isSafeInteger(c.id) ||
        (c.jobId != null && !Number.isSafeInteger(c.jobId)),
    )
  )
    throw new SignalError('invalid-input')
  console.log(JSON.stringify(summarize(snapshot, now, fixture)))
} catch (error) {
  const reason =
    error instanceof SignalError
      ? error.message
      : error instanceof SyntaxError || error instanceof TypeError
        ? 'invalid-input'
        : 'storage'
  console.error(
    JSON.stringify({
      version: 1,
      error: reason,
      code: error instanceof SignalError ? error.code : undefined,
    }),
  )
  process.exitCode = 1
}
