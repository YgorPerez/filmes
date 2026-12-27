import { distribution } from './delivery-summary.ts'
import { processFailure } from './process-failure.ts'
import { collect, CollectionFailure } from './delivery-github.ts'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'

type Issue = { number: number; createdAt: string }
type Pull = {
  number: number
  issues: number[]
  sha: string | null
  openedAt: string
  mergedAt: string | null
  target: 'master' | 'spec' | 'other'
}
type Job = {
  name: string
  conclusion: string | null
  verifiedAt: string | null
}
type Deploy = { id: number; sha: string; jobs: Job[] }
type Interval = {
  id: number
  pr: number
  start: string | null
  end: string | null
}
function ciTime(jobs: Interval[], pull: Pull, until: string) {
  const intervals = jobs.filter((job) => job.pr === pull.number)
  if (!intervals.length || intervals.some((job) => !job.start || !job.end))
    return null
  let cursor = Date.parse(pull.openedAt)
  let total = 0
  for (const job of intervals.sort(
    (a, b) => Date.parse(a.start!) - Date.parse(b.start!),
  )) {
    const end = Math.min(Date.parse(until), Date.parse(job.end!))
    total += Math.max(0, end - Math.max(cursor, Date.parse(job.start!)))
    cursor = Math.max(cursor, end)
  }
  return total / 1000
}
export type History = {
  ci: Interval[]
  issues: Issue[]
  pulls: Pull[]
  deploys: Deploy[]
}
function main() {
  const { values } = parseArgs({
    options: {
      from: { type: 'string' },
      to: { type: 'string' },
      fixture: { type: 'string' },
      json: { type: 'boolean' },
    },
  })
  const from = new Date(values.from ?? '').toISOString()
  const to = new Date(values.to ?? '').toISOString()
  if (from >= to) throw new Error('Expected --from before --to')
  const data: History = values.fixture
    ? JSON.parse(readFileSync(values.fixture, 'utf8'))
    : collect(from, to)
  for (const issue of data.issues)
    issue.createdAt = new Date(issue.createdAt).toISOString()
  for (const pull of data.pulls) {
    pull.openedAt = new Date(pull.openedAt).toISOString()
    if (pull.mergedAt) {
      const mergedAt = new Date(pull.mergedAt).toISOString()
      pull.mergedAt = mergedAt < to ? mergedAt : null
    }
  }
  for (const run of data.deploys)
    for (const job of run.jobs)
      if (job.verifiedAt)
        job.verifiedAt = new Date(job.verifiedAt).toISOString()
  const log = spawnSync(
    'git',
    ['log', '--first-parent', '--reverse', '--format=%H %ct', 'origin/master'],
    { windowsHide: true, encoding: 'utf8', maxBuffer: 32_000_000 },
  )
  if (log.error || log.status !== 0)
    throw new CollectionFailure('git log ' + processFailure(log))
  const master = log.stdout
    .trim()
    .split('\n')
    .map((line) => {
      const [sha, time] = line.split(' ')
      return { sha, at: new Date(Number(time) * 1000).toISOString() }
    })
  function contains(head: string, sha: string) {
    if (![head, sha].every((value) => /^[a-f0-9]{40}$/.test(value)))
      throw new Error('Invalid commit ID')
    const result = spawnSync(
      'git',
      ['merge-base', '--is-ancestor', sha, head],
      { windowsHide: true },
    )
    if (result.error || (result.status !== 0 && result.status !== 1))
      throw new CollectionFailure('git merge-base ' + processFailure(result))
    return result.status === 0
  }
  // Containment is monotone along the first-parent chain, even across spec batches.
  function inclusion(sha: string) {
    const direct = master.find((commit) => commit.sha === sha)
    if (direct) return direct.at < to ? direct : null
    let low = 0
    let high = master.length
    while (low < high) {
      const mid = Math.floor((high + low) / 2)
      if (contains(master[mid].sha, sha)) high = mid
      else low = mid + 1
    }
    const commit = master[low]
    return commit && commit.at < to ? commit : null
  }
  const publications = data.deploys
    .flatMap((run) =>
      run.jobs.flatMap((job) => {
        if (
          !['publish', 'publish-retry'].includes(job.name) ||
          job.conclusion !== 'success' ||
          !job.verifiedAt ||
          job.verifiedAt >= to
        )
          return []
        return [{ sha: run.sha, runId: run.id, liveAt: job.verifiedAt }]
      }),
    )
    .sort((a, b) => a.liveAt.localeCompare(b.liveAt))
  function elapsed(start: string | null, end: string | null) {
    return start && end && end >= start
      ? (Date.parse(end) - Date.parse(start)) / 1000
      : null
  }
  const tickets = data.issues
    .filter((i) => i.createdAt >= from && i.createdAt < to)
    .sort((a, b) => a.number - b.number)
    .map(({ number: issue, createdAt }) => {
      const pull = data.pulls
        .filter((p) => p.issues.includes(issue) && p.openedAt < to)
        .sort(
          (a, b) =>
            (a.mergedAt ?? to).localeCompare(b.mergedAt ?? to) ||
            a.openedAt.localeCompare(b.openedAt) ||
            a.number - b.number,
        )[0]
      const openedAt = pull?.openedAt ?? null
      const mergedAt = pull?.mergedAt ?? null
      const commit = mergedAt && pull.sha ? inclusion(pull.sha) : null
      // A direct merge is a single event even if Git and GitHub clocks differ.
      const masterAt =
        commit && commit.sha === pull.sha ? mergedAt : (commit?.at ?? null)
      const release =
        commit && masterAt
          ? publications.find(
              (p) => p.liveAt >= masterAt && contains(p.sha, commit.sha),
            )
          : null
      const liveAt = release?.liveAt ?? null
      return {
        issue,
        createdAt,
        pr: pull?.number ?? null,
        target: pull?.target ?? null,
        openedAt,
        mergedAt,
        masterSha: commit?.sha ?? null,
        masterAt,
        runId: release?.runId ?? null,
        liveAt,
        seconds: {
          toPr: elapsed(createdAt, openedAt),
          toMerge: elapsed(openedAt, mergedAt),
          toMaster: elapsed(mergedAt, masterAt),
          toLive: elapsed(masterAt, liveAt),
          lead: elapsed(createdAt, liveAt),
          ci: pull ? ciTime(data.ci, pull, mergedAt ?? to) : null,
        },
      }
    })
  const stages = [
    'toPr',
    'toMerge',
    'toMaster',
    'toLive',
    'lead',
    'ci',
  ] as const
  const summary = Object.fromEntries(
    stages.map((stage) => [
      stage,
      distribution(tickets.map((t) => t.seconds[stage])),
    ]),
  )
  if (values.json)
    console.log(JSON.stringify({ version: 1, from, to, tickets, summary }))
  else {
    const local = new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      dateStyle: 'short',
      timeStyle: 'short',
    })
    console.log(
      local.format(new Date(from)) +
        ' - ' +
        local.format(new Date(to)) +
        ' BRT (' +
        tickets.length +
        ' tickets)',
    )
    const duration = (seconds: number | null) =>
      seconds === null ? '—' : seconds + 's'
    for (const [stage, { n, missing, p50, p90 }] of Object.entries(summary)) {
      console.log(
        `${stage}: n=${n} missing=${missing} P50=${duration(p50)} P90=${duration(p90)}`,
      )
    }
    for (const t of tickets)
      console.log(
        `#${t.issue} ${t.pr ? 'PR #' + t.pr : 'no PR'} ${t.liveAt ? local.format(new Date(t.liveAt)) + ' BRT' : 'unpublished'} ${duration(t.seconds.lead)}`,
      )
  }
}
try {
  main()
} catch (error) {
  console.error(
    error instanceof CollectionFailure
      ? error.message
      : error instanceof SyntaxError
        ? 'Invalid delivery JSON'
        : 'Invalid delivery input',
  )
  process.exitCode = 1
}
