import { describe, expect, it } from 'vite-plus/test'
import { decide, ghArgs } from './nightly-issue.ts'
import { readWeekly, WEEKLY } from './weekly-issue.ts'

const runUrl = 'https://github.com/o/r/actions/runs/7/attempts/1'
const job = (result: string, stopped = '') => ({ result, stopped })
const read = (build: object, publish: object) =>
  readWeekly({
    jobs: {
      build: { ...job('success'), ...build },
      publish: { ...job('success'), ...publish },
    },
    runUrl,
  })

describe('readWeekly', () => {
  it('a run stopped by checks says which and their numbers, and not that the publication was skipped', () => {
    const run = read(
      job(
        'failure',
        JSON.stringify([
          'The films fell from 100 to 80, more than the 1% that may go.',
          '2 of the 9 Filmes acrescentados are not in the database.',
        ]),
      ),
      job('skipped'),
    )
    expect(run).toEqual({
      state: 'red',
      body: [
        `The weekly update of the Catálogo did not publish: ${runUrl}`,
        '',
        '- `build`: The films fell from 100 to 80, more than the 1% that may go.',
        '- `build`: 2 of the 9 Filmes acrescentados are not in the database.',
      ].join('\n'),
    })
  })

  it('a publication that stopped says its step and what the site has', () => {
    const run = read(
      {},
      job(
        'failure',
        '["Open real pages: / took more than 8 s.","The site went back to the database v2."]',
      ),
    )
    expect(run.state === 'red' && run.body).toContain(
      '- `publish`: Open real pages: / took more than 8 s.\n- `publish`: The site went back to the database v2.',
    )
  })

  it.each([
    [
      'died before it could say why',
      job('failure'),
      job('skipped'),
      '- `build`: it failed without a reason: the log has the step.',
    ],
    [
      'left words that are not its own',
      job('failure', 'Error: secret'),
      job('skipped'),
      '- `build`: it failed without a reason: the log has the step.',
    ],
    [
      'lost its turn to a deploy, or was cancelled',
      job('success'),
      job('cancelled'),
      '- `publish`: it was cancelled before it ended.',
    ],
    [
      'left no plan',
      job('success'),
      job('skipped'),
      '- `publish`: it did not run, though the build passed: its plan was lost.',
    ],
  ])('is red when a job %s', (_, build, publish, line) => {
    const run = read(build, publish)
    expect(run.state === 'red' && run.body.split('\n').slice(2)).toEqual([line])
  })

  it('is green only when both jobs passed', () => {
    expect(read({}, {})).toEqual({
      state: 'green',
      body: `The weekly update of the Catálogo is published: ${runUrl}`,
    })
  })
})

it('keeps one issue under its own label, which the next good run closes', () => {
  const red = read(job('failure'), job('skipped'))
  expect(ghArgs(decide(red, null), 'o/r', WEEKLY)).toEqual(
    expect.arrayContaining(['create', 'weekly-catalog', WEEKLY.title]),
  )
  expect(ghArgs(decide(red, 41), 'o/r', WEEKLY)).toEqual(
    expect.arrayContaining(['comment', '41']),
  )
  expect(ghArgs(decide(read({}, {}), 41), 'o/r', WEEKLY)).toEqual(
    expect.arrayContaining(['close', '41']),
  )
})
