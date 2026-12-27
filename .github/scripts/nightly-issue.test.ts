import { describe, expect, it } from 'vite-plus/test'
import { decide, ghArgs } from './issue.ts'
import { KINDS, mergedIn, readNight, type Job } from './nightly-issue.ts'

const runUrl = 'https://github.com/o/r/actions/runs/7'
const job = (name: string, conclusion: string | null): Job => ({
  name,
  conclusion,
})

describe('readNight', () => {
  it('a red night lists each branch with its failing jobs and the run link', () => {
    const night = readNight({
      jobs: [
        job('branches', 'success'),
        job('suite (master) / check-engine', 'failure'),
        job('suite (master) / e2e 3/3', 'timed_out'),
        job('suite (master) / stories', 'success'),
        job('suite (spec/12-a (b)) / check-app', 'failure'),
        job('issue', null),
      ],
      suite: 'failure',
      runUrl,
    })
    expect(night).toEqual({
      state: 'red',
      body: [
        `The nightly run failed: ${runUrl}`,
        '',
        '- `master`: `check-engine`, `e2e 3/3`',
        '- `spec/12-a (b)`: `check-app`',
      ].join('\n'),
    })
  })

  it('a job outside the suite that fails is the run’s own', () => {
    const night = readNight({
      jobs: [job('branches', 'failure')],
      suite: 'skipped',
      runUrl,
    })
    expect(night).toMatchObject({ state: 'red' })
    expect(night.state === 'red' && night.body).toContain(
      '- `the run`: `branches`',
    )
  })

  it('green is the suite passing with no failing job', () => {
    expect(
      readNight({
        jobs: [job('suite (master) / stories', 'success')],
        suite: 'success',
        runUrl,
      }),
    ).toEqual({ state: 'green', body: `The nightly run is green: ${runUrl}` })
  })

  it('a cancelled night with no failing job is neither', () => {
    expect(
      readNight({
        jobs: [job('suite (master) / stories', 'cancelled')],
        suite: 'cancelled',
        runUrl,
      }),
    ).toEqual({ state: 'unknown' })
  })
})

describe('decide', () => {
  const red = { state: 'red', body: 'red' } as const
  const green = { state: 'green', body: 'green' } as const

  it('the first red night opens the issue, the next ones comment on it', () => {
    expect(decide(red, null)).toEqual({ kind: 'create', body: 'red' })
    expect(decide(red, 41)).toEqual({ kind: 'comment', issue: 41, body: 'red' })
  })

  it('the first green night closes the open issue; with none, nothing', () => {
    expect(decide(green, 41)).toEqual({
      kind: 'close',
      issue: 41,
      body: 'green',
    })
    expect(decide(green, null)).toEqual({ kind: 'none' })
  })

  it('an unknown night leaves the issue as it is', () => {
    expect(decide({ state: 'unknown' }, 41)).toEqual({ kind: 'none' })
  })
})

describe('ghArgs', () => {
  it('opens with the label, comments and closes by number', () => {
    expect(ghArgs({ kind: 'create', body: 'b' }, 'o/r', KINDS.nightly)).toEqual(
      [
        'issue',
        'create',
        '-R',
        'o/r',
        '--label',
        'nightly',
        '--title',
        'The nightly run is red',
        '--body',
        'b',
      ],
    )
    expect(
      ghArgs({ kind: 'comment', issue: 3, body: 'b' }, 'o/r', KINDS.nightly),
    ).toEqual(['issue', 'comment', '3', '-R', 'o/r', '--body', 'b'])
    expect(
      ghArgs({ kind: 'close', issue: 3, body: 'b' }, 'o/r', KINDS.nightly),
    ).toEqual(['issue', 'close', '3', '-R', 'o/r', '--comment', 'b'])
    expect(ghArgs({ kind: 'none' }, 'o/r', KINDS.nightly)).toEqual([])
  })
})

describe('after a merge', () => {
  it('names the PRs merged since the last green run', () => {
    const suspects = mergedIn([
      'Merge pull request #10 from o/a',
      'Ticket #9: a commit',
      'Merge pull request #12 from o/b',
    ])
    expect(suspects).toEqual([12, 10])
    const run = readNight({
      jobs: [job('suite / e2e 1/3', 'failure')],
      suite: 'failure',
      runUrl,
      kind: KINDS.master,
      suspects,
    })
    expect(run.state === 'red' && run.body).toContain(
      'Merged since the last green run: #12, #10.',
    )
  })

  it('has its own label and title', () => {
    expect(ghArgs({ kind: 'create', body: 'b' }, 'o/r', KINDS.master)).toEqual(
      expect.arrayContaining(['master-red', KINDS.master.title]),
    )
  })
})
