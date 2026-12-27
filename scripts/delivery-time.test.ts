import { execFileSync, spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, it } from 'vite-plus/test'
import { tempFolder } from '../packages/engine/test/temp-folder.ts'
import { ticketReference } from './delivery-github.ts'
import { envWithoutHookGit } from './git-env.ts'

const at = (minute: number) =>
  new Date(Date.UTC(2026, 11, 20, 0, minute)).toISOString()
function history() {
  const cwd = tempFolder('delivery')
  const env = envWithoutHookGit()
  const git = (...args: string[]) =>
    execFileSync('git', args, {
      cwd,
      env,
      windowsHide: true,
      encoding: 'utf8',
    }).trim()
  git('init', '-q', '-b', 'master')
  function commit(minute: number, ...parents: string[]) {
    env.GIT_AUTHOR_DATE = env.GIT_COMMITTER_DATE = at(minute)
    return git(
      '-c',
      'user.name=test',
      '-c',
      'user.email=test@example.org',
      'commit-tree',
      '4b825dc642cb6eb9a060e54bf8d69288fbee4904',
      ...parents.flatMap((p) => ['-p', p]),
      '-m',
      'change',
    )
  }
  const direct = commit(9)
  const spec = commit(15, direct)
  const batch = commit(20, direct, spec)
  const later = commit(23, batch)
  git('update-ref', 'refs/remotes/origin/master', later)
  function replay(data: object, json = true, from = at(0), to = at(60)) {
    writeFileSync(join(cwd, 'input.json'), JSON.stringify(data))
    const result = execFileSync(
      process.execPath,
      [
        resolve('scripts/delivery-time.ts'),
        '--from',
        from,
        '--to',
        to,
        '--fixture',
        'input.json',
        ...(json ? ['--json'] : []),
      ],
      { cwd, env, windowsHide: true, encoding: 'utf8' },
    )
    return json ? JSON.parse(result) : result
  }
  return { direct, spec, batch, later, replay, cwd }
}
const issue = (number: number) => ({ number, createdAt: at(0) })
const pull = (
  number: number,
  sha: string,
  minute: number,
  target = 'master',
) => ({
  number,
  issues: [number - 1],
  sha,
  openedAt: at(5),
  mergedAt: at(minute),
  target,
})
const publish = (
  id: number,
  sha: string,
  minute: number,
  name = 'publish',
  conclusion = 'success',
) => ({ id, sha, jobs: [{ name, conclusion, verifiedAt: at(minute) }] })

it('times direct and batched releases through the first verified publication and retains missing links', () => {
  const { direct, spec, batch, later, replay } = history()
  const report = replay({
    issues: [issue(1), issue(3), issue(5), issue(7)],
    pulls: [
      pull(2, direct, 10),
      pull(4, spec, 15, 'spec'),
      { ...pull(8, spec, 15), mergedAt: null },
    ],
    ci: [],
    deploys: [
      publish(1, direct, 11, 'publish', 'failure'),
      publish(2, direct, 12, 'rollback'),
      publish(3, direct, 13, 'publish', 'skipped'),
      publish(4, direct, 14),
      publish(6, direct, 22),
      publish(5, later, 25, 'publish-retry'),
      publish(5, later, 25, 'publish-retry'),
    ],
  })
  expect(report).toMatchObject({
    version: 1,
    tickets: [
      {
        issue: 1,
        pr: 2,
        masterSha: direct,
        runId: 4,
        seconds: {
          toPr: 300,
          toMerge: 300,
          toMaster: 0,
          toLive: 240,
          lead: 840,
          ci: null,
        },
      },
      {
        issue: 3,
        pr: 4,
        masterSha: batch,
        runId: 5,
        seconds: { toMaster: 300, lead: 1500 },
      },
      { issue: 5, pr: null, liveAt: null },
      { issue: 7, pr: 8, masterAt: null, liveAt: null },
    ],
    summary: { lead: { n: 2, missing: 2, p50: 840, p90: 1500 } },
  })
})
it('counts overlapping pushes and retried jobs once and clips to the PR', () => {
  const { direct, replay } = history()
  const interval = (id: number, start: number, end: number) => ({
    id,
    pr: 2,
    start: at(start),
    end: at(end),
  })
  const report = replay({
    issues: [issue(1)],
    pulls: [pull(2, direct, 10)],
    deploys: [],
    ci: [
      interval(1, 4, 6),
      interval(1, 4, 6),
      interval(2, 5, 7),
      interval(3, 8, 12),
    ],
  })
  expect(report.tickets[0]).toMatchObject({
    liveAt: null,
    seconds: { ci: 240, lead: null },
  })
})
it('shows the local window and unavailable measurements', () => {
  const { replay } = history()
  const result = replay(
    { issues: [issue(1)], pulls: [], ci: [], deploys: [] },
    false,
  )
  expect(result).toContain('21:00')
  expect(result).toContain('lead: n=0 missing=1 P50=— P90=—')
})

it('chooses the first open PR independently of merges at or after the cutoff', () => {
  const { direct, replay } = history()
  const report = replay({
    issues: [issue(1)],
    pulls: [
      pull(2, direct, 70),
      { ...pull(3, direct, 60), issues: [1], openedAt: at(6) },
    ],
    deploys: [],
    ci: [],
  })
  expect(report.tickets[0]).toMatchObject({
    pr: 2,
    mergedAt: null,
    masterAt: null,
  })
})

it('links a closing line after PR prose without relying on the title', () => {
  const body = 'Context for #4365.\r\n\r\nCloses #4368'
  expect(body.match(ticketReference)?.[1]).toBe('4368')
})

it('replays publication and work commands offline with missing cost and a partial follow-up', () => {
  const { cwd, direct, replay } = history()
  const week = 7 * 24 * 60
  const baseline = replay(
    {
      issues: [issue(1)],
      pulls: [pull(2, direct, 10)],
      ci: [{ id: 1, pr: 2, start: at(6), end: at(8) }],
      deploys: [publish(1, direct, 14)],
    },
    true,
    at(0),
    at(week),
  )
  const followUp = replay(
    {
      issues: [{ number: 3, createdAt: at(week) }],
      pulls: [],
      ci: [],
      deploys: [],
    },
    true,
    at(week),
    at(week + 60),
  )
  const work = (...args: string[]) =>
    execFileSync(
      process.execPath,
      [resolve('scripts/work-events.ts'), ...args],
      { cwd, env: envWithoutHookGit(), windowsHide: true, encoding: 'utf8' },
    )
  work('record', '1', 'ready', at(1))
  const queue = tempFolder('replay-queue')
  const options = {
    cwd,
    env: envWithoutHookGit(),
    windowsHide: true,
    encoding: 'utf8',
  } as const
  execFileSync('git', ['init', '--bare', '-q', queue], options)
  execFileSync('git', ['remote', 'add', 'work-queue', queue], options)
  const claim = execFileSync(
    process.execPath,
    [resolve('scripts/work-queue.ts'), 'claim'],
    {
      ...options,
      input: JSON.stringify({
        version: 1,
        issue: {
          number: 1,
          state: 'open',
          assignees: [],
          issue_dependencies_summary: { blocked_by: 0 },
        },
        owner: 'test',
        coordinator: 'one',
        account: 'a',
        model: 'm',
        base: 'spec/4365-delivery',
        branch: 'ticket/1-replay',
        machines: [
          {
            id: 'local',
            account: 'a',
            model: 'm',
            limit: 1,
            lanes: [],
            available: true,
          },
        ],
        histories: [JSON.parse(work('export'))],
      }),
    },
  )
  expect(JSON.parse(claim)).toMatchObject({
    status: 'claimed',
    ticket: 1,
    machine: 'local',
  })
  work('record', '1', 'wait', 'review', at(3))
  work('record', '1', 'resume', at(5))
  const result = execFileSync(
    process.execPath,
    [resolve('scripts/delivery-comparison.ts')],
    {
      cwd,
      windowsHide: true,
      encoding: 'utf8',
      input: JSON.stringify({
        baseline,
        followUp,
        work: [JSON.parse(work('export'))],
        observations: [{ issue: 1, client: 'web', size: 'S', feature: 1 }],
        features: [{ id: 1, acceptedAt: at(15) }],
      }),
    },
  )
  expect(JSON.parse(result)).toMatchObject({
    equivalent: false,
    baseline: {
      accepted: 1,
      leadSeconds: { p50: 840 },
      ciSeconds: { p50: 120 },
      waitSeconds: { total: 120 },
      runnerCents: { total: null },
    },
    followUp: {
      complete: false,
      open: 1,
      accepted: null,
      agentCents: { total: null },
    },
  })
})

function withGh(response: string) {
  const { cwd } = history()
  const preload = `
    import child from 'node:child_process'
    import { syncBuiltinESMExports } from 'node:module'
    const spawn = child.spawnSync
    child.spawnSync = (file, args, options) => {
      if (file !== 'gh') return spawn(file, args, options)
      const url = new URL(args[3], 'https://example.invalid')
      const page = Number(url.searchParams.get('page'))
      const ok = rows => ({ status:0, stdout: JSON.stringify(rows) })
      ${response}
    }
    syncBuiltinESMExports()
  `
  return spawnSync(
    process.execPath,
    [
      '--import',
      'data:text/javascript,' + encodeURIComponent(preload),
      resolve('scripts/delivery-time.ts'),
      '--from',
      at(0),
      '--to',
      at(7 * 24 * 60),
      '--json',
    ],
    {
      cwd,
      env: envWithoutHookGit(),
      windowsHide: true,
      encoding: 'utf8',
      maxBuffer: 4_000_000,
    },
  )
}

it('keeps gh failures and invalid JSON private at the CLI boundary', () => {
  for (const [response, message] of [
    [
      "return { status: 4, stderr: 'private https://example.invalid' }",
      'gh api 4',
    ],
    [
      "return { status:null, error:Object.assign(new Error('private'), {code:'ETIMEDOUT'}) }",
      'gh api ETIMEDOUT',
    ],
    ["return { status:0, stdout:'private' }", 'Invalid delivery JSON'],
  ]) {
    const result = withGh(response)
    expect(result.status).toBe(1)
    expect(result.stdout).toBe('')
    expect(result.stderr.trim()).toBe(message)
  }
})

it('collects a busy historical week, splitting saturated Actions ranges and uniting Finder and PR jobs', () => {
  const result = withGh(`
    const path = url.pathname
    const at = minute => new Date(Date.UTC(2026,11,20,0,minute)).toISOString()
    const batch = fn => ok(Array.from({length:page <= 10 ? 100 : 1}, (_,i) => fn((page-1)*100+i+1)))
    if (path.endsWith('/issues')) return batch(number=>({number,createdAt:at(0),pr:false}))
    if (path.endsWith('/pulls')) return batch(n=>({number:n+2000,openedAt:at(5),mergedAt:null,target:'spec',issues:[n]}))
    if (path.endsWith('/pr.yml/runs')) {
      const [start,end] = url.searchParams.get('created').split('..').map(Date.parse)
      const rows = Array.from({length:1001},(_,i)=>({id:i+1,prs:[i===1000 ? 3001 : 9000]}))
        .filter(r=>{const t=Date.parse(at(r.id===1001 ? 6 : 6000+r.id));return t>=start && t<=end})
      return ok(rows.slice((page-1)*100,page*100))
    }
    if (path.endsWith('/finder.yml/runs')) return ok([{id:2000,prs:[3001]}])
    if (path.endsWith('/deploy.yml/runs')) return ok([])
    if (path.endsWith('/1001/jobs')) return ok([{id:1,start:at(6),end:at(9)}])
    if (path.endsWith('/2000/jobs')) return ok([{id:2,start:at(8),end:at(11)}])
    return {status:9}
  `)
  expect(result.stderr).toBe('')
  expect(result.status).toBe(0)
  const report = JSON.parse(result.stdout)
  expect(report.tickets).toHaveLength(1001)
  expect(report.tickets.at(-1)).toMatchObject({
    issue: 1001,
    pr: 3001,
    seconds: { ci: 300 },
  })
  expect(report.summary.ci).toEqual({ n: 1, missing: 1000, p50: 300, p90: 300 })
})
