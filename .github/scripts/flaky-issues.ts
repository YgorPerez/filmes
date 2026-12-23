// The issues of the tests `run-tests.ts` settled (#2999): one per test, with
// the label `flaky` or `broken-on-base`. A test already open gets a comment,
// and three times in 7 days adds `urgent`. One closed in the last 3 days
// gets the comment without reopening: the run may come from a branch
// without the fix.
//
//   GH_TOKEN=... REPO=owner/name RUN_URL=... node \
//     .github/scripts/flaky-issues.ts <folder with the outcome files>
// `DRY_RUN=1` prints what it would do and writes nothing.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Outcome } from './run-tests.ts'

const DAY = 24 * 60 * 60 * 1000
export const URGENT_TIMES = 3
export const URGENT_DAYS = 7
export const CLOSED_DAYS = 3

export type Label = 'flaky' | 'broken-on-base'

export type Issue = {
  number: number
  state: 'OPEN' | 'CLOSED'
  body: string
  createdAt: string
  closedAt: string | null
  labels: { name: string }[]
  comments: { body: string; createdAt: string }[]
}

export type Step =
  | { kind: 'create'; label: Label; title: string; body: string }
  | { kind: 'comment'; issue: number; body: string }
  | { kind: 'urgent'; issue: number }

/** What an issue is known by: the test, whatever its width or its line. */
export const markerOf = ({ file, title }: Outcome) =>
  `<!-- test: ${JSON.stringify([file, title]).replaceAll('--', '\\u002d\\u002d').replaceAll('@', '\\u0040')} -->`
const SEEN = '<!-- seen -->'

/** As code that no text of the test can close or turn into a mention. */
const fence = (text: string) => {
  const longest = Math.max(
    2,
    ...[...text.matchAll(/`+/g)].map(([ticks]) => ticks.length),
  )
  const ticks = '`'.repeat(longest + 1)
  return [ticks, text || '(no message)', ticks]
}

const seen = (outcome: Outcome, runUrl: string) => [
  `Suite \`${outcome.suite}\`${outcome.project ? `, project \`${outcome.project}\`` : ''}: ${runUrl}`,
  '',
  ...fence(outcome.error),
]

const nameOf = ({ file, title }: Outcome) => {
  const base = file.split('/').at(-1)!
  // A tag (`@layout`) would read as somebody's name.
  return title === null ? base : `${base} › ${title.replaceAll(/ ?@\w+/g, '')}`
}

/** What to do about one settled test, given its issues. */
export function steps(
  outcome: Outcome,
  issues: readonly Issue[],
  runUrl: string,
  now: Date,
): Step[] {
  const label: Label = outcome.verdict === 'flaky' ? 'flaky' : 'broken-on-base'
  const marker = markerOf(outcome)
  const since = (days: number) => now.getTime() - days * DAY
  const mine = issues.filter(
    (issue) =>
      issue.body.includes(marker) &&
      issue.labels.some(({ name }) => name === label),
  )
  const issue =
    mine.find(({ state }) => state === 'OPEN') ??
    mine.find(
      ({ closedAt }) =>
        closedAt !== null && Date.parse(closedAt) > since(CLOSED_DAYS),
    )
  if (!issue)
    return [
      {
        kind: 'create',
        label,
        title:
          `${label === 'flaky' ? 'Flaky test' : 'Test broken on the base branch'}: ${nameOf(outcome)}`.slice(
            0,
            200,
          ),
        body: [
          label === 'flaky'
            ? 'This test failed and then passed alone, on the same commit, so it did not hold the run.'
            : "This test fails on the PR's base branch too, so it did not hold the PR.",
          '',
          `- File: \`${outcome.file}\``,
          `- Test: ${outcome.title === null ? 'the whole file' : `\`${outcome.title.replaceAll('`', "'")}\``}`,
          '',
          ...seen(outcome, runUrl),
          '',
          'Find the cause and fix it. A longer timeout, a sleep or a skip is not a fix.',
          '',
          marker,
        ].join('\n'),
      },
    ]
  const times =
    1 +
    [{ body: SEEN, createdAt: issue.createdAt }, ...issue.comments].filter(
      ({ body, createdAt }) =>
        body.includes(SEEN) && Date.parse(createdAt) > since(URGENT_DAYS),
    ).length
  const result: Step[] = [
    {
      kind: 'comment',
      issue: issue.number,
      body: ['Again.', '', ...seen(outcome, runUrl), '', SEEN].join('\n'),
    },
  ]
  if (
    issue.state === 'OPEN' &&
    times >= URGENT_TIMES &&
    !issue.labels.some(({ name }) => name === 'urgent')
  )
    result.push({ kind: 'urgent', issue: issue.number })
  return result
}

/** The `gh` arguments of a step. */
export function ghArgs(step: Step, repo: string): string[] {
  switch (step.kind) {
    case 'create':
      return [
        'issue',
        'create',
        '-R',
        repo,
        '--label',
        step.label,
        '--label',
        'ready-for-agent',
        '--title',
        step.title,
        '--body',
        step.body,
      ]
    case 'comment':
      return [
        'issue',
        'comment',
        String(step.issue),
        '-R',
        repo,
        '--body',
        step.body,
      ]
    case 'urgent':
      return [
        'issue',
        'edit',
        String(step.issue),
        '-R',
        repo,
        '--add-label',
        'urgent',
      ]
  }
}

/** The settled tests with an issue to open, once each: the same test may
 * fail on the phone and on the desktop. */
export function toReport(outcomes: readonly Outcome[]): Outcome[] {
  const byTest = new Map<string, Outcome>()
  for (const outcome of outcomes)
    if (outcome.verdict === 'flaky' || outcome.verdict === 'broken-on-base') {
      const key = `${outcome.verdict} ${markerOf(outcome)}`
      if (!byTest.has(key)) byTest.set(key, outcome)
    }
  return [...byTest.values()]
}

const gh = (args: string[]) =>
  execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })

if (import.meta.main) {
  const { REPO, RUN_URL, DRY_RUN } = process.env
  const folder = process.argv[2]
  if (!REPO || !RUN_URL || !folder)
    throw new Error('flaky-issues: REPO, RUN_URL and a folder are required')
  const outcomes = existsSync(folder)
    ? readdirSync(folder, { recursive: true, encoding: 'utf8' })
        .filter((name) => name.endsWith('.json'))
        .flatMap(
          (name) =>
            JSON.parse(readFileSync(join(folder, name), 'utf8')) as Outcome[],
        )
    : []
  const settled = toReport(outcomes)
  console.log(`flaky-issues: ${settled.length} to report`)
  if (settled.length > 0) {
    const issues = (['flaky', 'broken-on-base'] satisfies Label[]).flatMap(
      (label) =>
        JSON.parse(
          gh([
            'issue',
            'list',
            '-R',
            REPO,
            '--label',
            label,
            '--state',
            'all',
            '--limit',
            '200',
            '--json',
            'number,state,body,createdAt,closedAt,labels,comments',
          ]),
        ) as Issue[],
    )
    for (const outcome of settled)
      for (const step of steps(outcome, issues, RUN_URL, new Date())) {
        const args = ghArgs(step, REPO)
        console.log(DRY_RUN ? `gh ${args.join(' ')}` : gh(args).trim())
      }
  }
}
