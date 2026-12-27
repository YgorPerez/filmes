// After fetching both branches: node .github/scripts/merge-rehearsal.ts spec/123-name [--json] [expectedMaster expectedSpec]
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'

type Report = {
  branch: string
  master: string | null
  spec: string | null
  paths: string[]
  status: 'clean' | 'conflicting' | 'stale' | 'unavailable'
  reason?: string
  reused?: boolean
}

const git = (...args: string[]) =>
  spawnSync('git', args, { encoding: 'utf8', windowsHide: true })

function tip(branch: string) {
  const result = git(
    'show-ref',
    '--verify',
    '--hash',
    'refs/remotes/origin/' + branch,
  )
  return result.status === 0 ? result.stdout.trim() : null
}

function rehearse(
  branch: string,
  expectedMaster?: string,
  expectedSpec?: string,
  completed: Report[] = [],
): Report {
  const master = tip('master')
  const spec = tip(branch)
  const base = { branch, master, spec, paths: [] }
  if (!master || !spec)
    return {
      ...base,
      status: 'unavailable',
      reason: 'missing ' + (!master ? 'master' : branch),
    }
  const stale: Report = {
    ...base,
    status: 'stale',
    reason: 'tips changed, rerun with current tips',
  }
  if (
    (expectedMaster && expectedMaster !== master) ||
    (expectedSpec && expectedSpec !== spec)
  )
    return stale
  const previous = completed.find(
    (entry) =>
      entry.master === master &&
      entry.spec === spec &&
      (entry.status === 'clean' || entry.status === 'conflicting'),
  )
  if (previous) return { ...previous, branch, reused: true }
  const result = git(
    'merge-tree',
    '--write-tree',
    '--name-only',
    '--no-messages',
    '-z',
    master,
    spec,
  )
  if (result.error || (result.status !== 0 && result.status !== 1))
    return {
      ...base,
      status: 'unavailable',
      reason: `merge-tree ${result.error?.name ?? result.status}`,
    }
  if (tip('master') !== master || tip(branch) !== spec) return stale
  const paths = result.stdout.split('\0').slice(1).filter(Boolean)
  return {
    branch,
    master,
    spec,
    status: result.status === 0 ? 'clean' : 'conflicting',
    paths,
  }
}

function summary({ branch, master, spec, status, paths, reason }: Report) {
  return (
    [
      branch,
      spec,
      'into master',
      master,
      status,
      reason ?? `(${paths.length} conflicts)`,
    ].join(' ') + paths.map((path) => '\n    ' + JSON.stringify(path)).join('')
  )
}

function nightly(heads: Record<string, string>, file: string) {
  const completed: Report[] = existsSync(file)
    ? JSON.parse(readFileSync(file, 'utf8'))
    : []
  const reports: Report[] = []
  for (const [branch, spec] of Object.entries(heads)) {
    if (!branch.startsWith('spec/')) continue
    const report = rehearse(branch, heads.master, spec, completed)
    reports.push(report)
    completed.push(report)
    if (!report.reused && process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(
        process.env.GITHUB_STEP_SUMMARY,
        '    ' + summary(report) + '\n',
      )
    }
  }
  return reports
}

const [branch, master, spec] = process.argv
  .slice(2)
  .filter((arg) => arg !== '--json')
if (branch === '--nightly') {
  console.log(JSON.stringify(nightly(JSON.parse(master), spec)))
} else {
  if (!branch?.startsWith('spec/')) throw new Error('Expected spec/<name>')
  const result = rehearse(branch, master, spec)
  console.log(
    process.argv.includes('--json') ? JSON.stringify(result) : summary(result),
  )
}
