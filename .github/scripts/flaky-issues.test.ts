import { describe, expect, it } from 'vite-plus/test'
import {
  ghArgs,
  markerOf,
  steps,
  toReport,
  type Issue,
} from './flaky-issues.ts'
import type { Outcome } from './run-tests.ts'

const NOW = new Date('2026-12-23T12:00:00Z')
const daysAgo = (days: number) =>
  new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000).toISOString()

const outcome: Outcome = {
  suite: 'e2e 1/3',
  file: 'frontend/e2e/x.e2e.ts',
  title: 'opens @layout',
  project: 'desktop',
  line: 9,
  error: 'boom ```',
  verdict: 'flaky',
}

const issue = (over: Partial<Issue> = {}): Issue => ({
  number: 7,
  state: 'OPEN',
  body: `text\n${markerOf(outcome)}`,
  createdAt: daysAgo(1),
  closedAt: null,
  labels: [{ name: 'flaky' }],
  comments: [],
  ...over,
})
const again = (days: number) => ({
  body: 'Again.\n<!-- seen -->',
  createdAt: daysAgo(days),
})
const kinds = (issues: Issue[], of = outcome) =>
  steps(of, issues, 'https://run', NOW).map(({ kind }) => kind)

describe('steps', () => {
  it('opens the issue of a test seen for the first time', () => {
    const [step] = steps(outcome, [], 'https://run', NOW)
    expect(step).toMatchObject({
      kind: 'create',
      label: 'flaky',
      title: 'Flaky test: x.e2e.ts › opens',
    })
    const args = ghArgs(step!, 'o/r')
    expect(args).toContain('ready-for-agent')
    const body = args.at(-1)!
    expect(body).toContain('https://run')
    // Its own backticks do not close the block.
    expect(body).toContain('````\nboom ```\n````')
    expect(body.endsWith(markerOf(outcome))).toBe(true)
  })

  it('comments on the open one, and the third time in 7 days is urgent', () => {
    expect(kinds([issue()])).toEqual(['comment'])
    expect(kinds([issue({ comments: [again(0.5)] })])).toEqual([
      'comment',
      'urgent',
    ])
  })

  it('counts only the last 7 days and what this script wrote', () => {
    const old = { createdAt: daysAgo(20), comments: [again(10), again(1)] }
    expect(kinds([issue(old)])).toEqual(['comment'])
    const talk = { body: 'Looking.', createdAt: daysAgo(0.5) }
    expect(kinds([issue({ comments: [talk] })])).toEqual(['comment'])
  })

  it('does not mark twice', () => {
    const labels = [{ name: 'flaky' }, { name: 'urgent' }]
    expect(kinds([issue({ labels, comments: [again(0.5)] })])).toEqual([
      'comment',
    ])
  })

  it('one closed just now gets a comment; one closed long ago, a new issue', () => {
    const closed = (days: number) =>
      issue({ state: 'CLOSED', closedAt: daysAgo(days), comments: [again(1)] })
    expect(kinds([closed(1)])).toEqual(['comment'])
    expect(kinds([closed(4)])).toEqual(['create'])
  })

  it("keeps apart another test's issue and the same test's other label", () => {
    expect(kinds([issue({ body: 'another test' })])).toEqual(['create'])
    expect(kinds([issue()], { ...outcome, verdict: 'broken-on-base' })).toEqual(
      ['create'],
    )
  })
})

it('reports a test once, and only what does not hold the run', () => {
  expect(
    toReport([
      outcome,
      { ...outcome, project: 'mobile' },
      { ...outcome, title: 'other', verdict: 'real' },
      { ...outcome, title: 'here', verdict: 'flaky-in-this-change' },
    ]),
  ).toEqual([outcome])
})
