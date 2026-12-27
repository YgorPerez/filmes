import { describe, expect, it } from 'vite-plus/test'
import { decide, ghArgs } from './issue.ts'
import { readWeekly, WEEKLY } from './weekly-issue.ts'

const runUrl = 'https://github.com/o/r/actions/runs/7/attempts/1'
const job = (result: string, stopped = '') => ({ result, outputs: { stopped } })
const SKIPPED = job('skipped')
/** A run whose `turn`s let each try of the publication begin. */
const read = (build: object, ...tries: ReturnType<typeof job>[]) => {
  const [first = SKIPPED, second = SKIPPED, third = SKIPPED] = tries
  return readWeekly({
    jobs: {
      build: { ...job('success'), ...build },
      turn: first.result === 'skipped' ? SKIPPED : job('success'),
      publish: first,
      'turn-2': second.result === 'skipped' ? SKIPPED : job('success'),
      'publish-2': second,
      'turn-3': third.result === 'skipped' ? SKIPPED : job('success'),
      'publish-3': third,
    },
    runUrl,
  })
}
const LOST = job('cancelled')

describe('readWeekly', () => {
  it('a run stopped by checks says which and their numbers, and not that the publication was skipped', () => {
    const run = read(
      job(
        'failure',
        JSON.stringify([
          'The films fell from 100 to 80, more than the 1% that may go.',
          '2 of the 9 catalog additions are not in the database.',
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
        '- `build`: 2 of the 9 catalog additions are not in the database.',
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
      'was cancelled by hand',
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

  it('is red when the wait for the deploys was cancelled', () => {
    const run = readWeekly({
      jobs: {
        build: job('success'),
        turn: job('cancelled'),
        publish: SKIPPED,
      },
      runUrl,
    })
    expect(run.state === 'red' && run.body).toContain(
      '- `publish`: it did not run: the wait for the deploys did not end.',
    )
  })

  it.each([
    ['second', [LOST, job('success')]],
    ['third', [LOST, LOST, job('success')]],
  ])(
    'is green when a publication that lost its turn went through on the %s try',
    (_, tries) => {
      expect(read({}, ...tries).state).toBe('green')
    },
  )

  it('is red when it lost its turn on every try', () => {
    const run = read({}, LOST, LOST, LOST)
    expect(run.state === 'red' && run.body.split('\n').slice(2)).toEqual([
      '- `publish`: it lost its turn to a deploy 3 times, and nothing changed: run the failed jobs again.',
    ])
  })

  it('says why the last try stopped, and nothing of the ones before', () => {
    const run = read({}, LOST, job('failure', '["Ask: ssh timed out."]'))
    expect(run.state === 'red' && run.body.split('\n').slice(2)).toEqual([
      '- `publish`: Ask: ssh timed out.',
    ])
  })

  it('is green only when both jobs passed', () => {
    expect(read({}, job('success'))).toEqual({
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
  expect(ghArgs(decide(read({}, job('success')), 41), 'o/r', WEEKLY)).toEqual(
    expect.arrayContaining(['close', '41']),
  )
})
