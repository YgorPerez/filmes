import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import { runScheduled } from './schedule.ts'
import { expect, it } from 'vite-plus/test'
import {
  dailyExitCode,
  runDaily,
  type CancelledPreviousRun,
  type DailyBuilds,
  type DailyTarget,
  type DailyWorld,
  type Measured,
} from './daily.ts'
import type { RegressionIssue } from './daily-issue.ts'
import type { RealSourcesRun } from './real-sources.ts'
import {
  METRIC_UNITS,
  PLANNED_PAIR_ORDERS,
  type DeviceId,
  type PairNumber,
} from './schema.ts'
import { judgeDeviceRun } from './verdict.ts'

const RELEASE = '62f1cd6fe7072475bebcc2a48eb5ebea27947f18'
const MASTER = '9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b'
const FIX = 'c'.repeat(40)
const BUILDS: DailyBuilds = {
  base: { id: 'finder-1.2.0-beta.66', commit: RELEASE },
  candidate: { id: 'master-9a8b7c6d5', commit: MASTER },
}
const FIXED: DailyBuilds = {
  ...BUILDS,
  candidate: { id: 'master-ccccccccc', commit: FIX },
}

/** A run of the suite: the release at 1000 ms and `master` later by `loss`,
 * for each metric, over a noise of 20 ms. */
function ran(
  device: DeviceId,
  loss: Partial<Record<'seek_time' | 'switch_time', number>> = {},
  stopped?: string,
  builds = BUILDS,
): Measured {
  const info = { id: device, model: `${device} model`, os: 'Android 11' }
  const results = (['seek_time', 'switch_time'] as const).map((metric) =>
    judgeDeviceRun({
      schemaVersion: 1,
      device: info,
      builds,
      flow: metric === 'seek_time' ? 'seek' : 'source_switch',
      metric,
      unit: METRIC_UNITS[metric],
      status: stopped === undefined ? 'completed' : 'interrupted',
      ...(stopped === undefined ? {} : { statusReason: stopped }),
      pairs: PLANNED_PAIR_ORDERS.map((order, i) => ({
        pair: (i + 1) as PairNumber,
        order,
        base: { samples: [1000 + i * 10], temperatureC: 40 },
        candidate: {
          samples: [1000 + i * 10 + (loss[metric] ?? 0)],
          temperatureC: 40,
        },
      })),
    }),
  )
  return { report: { results }, deviceMinutes: 10 }
}

type Setup = {
  /** Why a device cannot be taken; the others are free. */
  taken?: Partial<Record<DeviceId, string>>
  /** What each run of a device or target gives, in order; then the last one again. */
  runs?: Partial<Record<DailyTarget, (Measured | Error)[]>>
  /** Previous-day open requests cancelled per target before queuing today. */
  previousOpen?: Partial<Record<DailyTarget, CancelledPreviousRun[]>>
  issues?: RegressionIssue[]
  day?: string
}

/** The devices and GitHub of one or more days, with what was asked of them. */
function lab({
  taken = {},
  runs = {},
  previousOpen = {},
  issues = [],
  day,
}: Setup = {}) {
  const measured: { device: DailyTarget; base: string; candidate: string }[] =
    []
  const minutes: number[] = []
  const cancelledTargets: { target: DailyTarget; today: string }[] = []
  const world: DailyWorld = {
    now: () => new Date(`${day ?? '2026-12-31'}T03:00:00Z`),
    unavailable: async (device) => taken[device] ?? null,
    cancelPrevious: async (target, today) => {
      cancelledTargets.push({ target, today })
      return previousOpen[target] ?? []
    },
    measure: async (target, builds, limit) => {
      measured.push({
        device: target,
        base: builds.base.commit,
        candidate: builds.candidate.commit,
      })
      minutes.push(limit)
      const planned = runs[target] ?? []
      const next =
        (planned.length > 1 ? planned.shift() : planned[0]) ??
        ran(target === 'tv' ? 'firestick2' : target, {}, undefined, builds)
      if (next instanceof Error) throw next
      return next
    },
    commits: async () => [
      { sha: MASTER, subject: 'Seek waits for @someone and `x` of #12' },
      { sha: 'a'.repeat(40), subject: 'Another change' },
    ],
    issues: {
      list: async () => issues,
      open: async (title, body) => {
        const number = 7000 + issues.length
        issues.push({
          number,
          title,
          body,
          state: 'open',
          released: false,
        })
        return number
      },
      update: async (number, body) => {
        issues.find((issue) => issue.number === number)!.body = body
      },
      close: async (number) => {
        issues.find((issue) => issue.number === number)!.state = 'closed'
      },
    },
  }
  return { world, measured, minutes, issues, cancelledTargets }
}

it('measures one free TV and the Redmi, the last release against master, within 30 minutes each', async () => {
  const { world, measured, minutes, issues } = lab({
    taken: { tcl: 'person', firestick: 'queue' },
  })
  const report = await runDaily(world, BUILDS)

  expect(measured).toEqual([
    { device: 'firestick2', base: RELEASE, candidate: MASTER },
    { device: 'redmi', base: RELEASE, candidate: MASTER },
  ])
  expect(minutes).toEqual([30, 30])
  expect(report.runs).toMatchObject([
    { kind: 'tv', device: 'firestick2', outcome: 'passed' },
    { kind: 'phone', device: 'redmi', outcome: 'passed' },
  ])
  expect(report.issue).toEqual({ action: 'none' })
  expect(issues).toEqual([])
})

it('takes another TV on another day when all are free', async () => {
  const tvs = await Promise.all(
    ['2026-12-29', '2026-12-30', '2026-12-31'].map(async (day) => {
      const { world } = lab({ day })
      return (await runDaily(world, BUILDS)).runs[0]!.device
    }),
  )
  expect(new Set(tvs)).toEqual(new Set(['firestick', 'firestick2', 'tcl']))
})

it('says that a run did not happen, and why, when devices are unreachable', async () => {
  const { world, measured } = lab({
    taken: {
      tcl: 'unreachable',
      firestick: 'unreachable',
      firestick2: 'unreachable',
      redmi: 'unreachable',
    },
  })
  const report = await runDaily(world, BUILDS)
  expect(measured).toEqual([])
  expect(report.runs[0]).toMatchObject({
    kind: 'tv',
    device: null,
    outcome: 'not_run',
  })
  for (const why of [
    'tcl: unreachable',
    'firestick: unreachable',
    'firestick2: unreachable',
  ])
    expect(report.runs[0]!.reason).toContain(why)
  expect(report.runs[1]).toMatchObject({
    kind: 'phone',
    device: 'redmi',
    outcome: 'not_run',
    reason: 'unreachable',
  })
})

it('queues on the idle tv pool and redmi when devices are currently busy instead of bailing out (#5898)', async () => {
  const { world, measured } = lab({
    taken: {
      tcl: 'person',
      firestick: 'queue',
      firestick2: 'person',
      redmi: 'person',
    },
    runs: {
      tv: [ran('firestick', { seek_time: 300 })],
      firestick: [ran('firestick', { seek_time: 300 })],
      redmi: [ran('redmi')],
    },
  })
  const report = await runDaily(world, BUILDS)
  // First TV attempt queues on the "tv" pool; repeat targets the concrete TV
  // (`firestick`) that ran it. Redmi queues directly for idle hours.
  expect(measured.map((entry) => entry.device)).toEqual([
    'tv',
    'firestick',
    'redmi',
  ])
  expect(report.runs[0]).toMatchObject({
    kind: 'tv',
    device: 'firestick',
    outcome: 'regressed',
  })
  expect(report.runs[1]).toMatchObject({
    kind: 'phone',
    device: 'redmi',
    outcome: 'passed',
  })
})

it('cancels previous-day open daily requests before measuring and records them in the report (#5898)', async () => {
  const prevTv: CancelledPreviousRun = {
    id: '410',
    device: 'tv',
    status: 'not_run',
    reason: 'cancelled_by_next_day',
  }
  const prevPhone: CancelledPreviousRun = {
    id: '411',
    device: 'redmi',
    status: 'interrupted',
    reason: 'superseded_while_running',
  }
  const { world, cancelledTargets } = lab({
    previousOpen: { tv: [prevTv], redmi: [prevPhone] },
  })
  const report = await runDaily(world, BUILDS)
  expect(cancelledTargets).toEqual([
    { target: 'tv', today: '2026-12-31' },
    { target: 'redmi', today: '2026-12-31' },
  ])
  expect(report.cancelledPrevious).toEqual([prevTv, prevPhone])
})

it('says that a run stopped or never came back, and goes on to the other device', async () => {
  const tvs = { tcl: 'person', firestick: 'person' }
  const stopped = lab({
    taken: tvs,
    runs: {
      firestick2: [ran('firestick2', {}, 'human_activity_detected')],
      redmi: [{ status: 'not_run', reason: 'request_returned' }],
    },
  })
  expect((await runDaily(stopped.world, BUILDS)).runs).toMatchObject([
    { outcome: 'interrupted', reason: 'human_activity_detected' },
    { outcome: 'not_run', reason: 'request_returned' },
  ])

  const broken = lab({
    taken: tvs,
    runs: {
      firestick2: [
        Object.assign(new Error('secret at /home/x'), { code: 'ENOENT' }),
      ],
    },
  })
  const { runs } = await runDaily(broken.world, BUILDS)
  expect(runs).toMatchObject([
    { outcome: 'not_run', reason: 'ENOENT' },
    { outcome: 'passed' },
  ])
})

it('leaves the devices alone when master is the release', async () => {
  const { world, measured } = lab()
  const report = await runDaily(world, {
    base: BUILDS.base,
    candidate: { id: 'master-62f1cd6fe', commit: RELEASE },
  })
  expect(measured).toEqual([])
  expect(report.runs.map(({ outcome, reason }) => [outcome, reason])).toEqual([
    ['not_run', 'master_is_the_release'],
    ['not_run', 'master_is_the_release'],
  ])
})

const TVS_TAKEN = {
  tcl: 'unreachable',
  firestick: 'unreachable',
  firestick2: 'unreachable',
}

it('repeats a regression, and one that does not come back opens nothing', async () => {
  const { world, measured, issues } = lab({
    taken: TVS_TAKEN,
    runs: { redmi: [ran('redmi', { seek_time: 300 }), ran('redmi')] },
  })
  const report = await runDaily(world, BUILDS)
  expect(measured).toHaveLength(2)
  expect(report.runs[1]).toMatchObject({
    outcome: 'unconfirmed',
    reason: 'repeat_did_not_regress',
    regressions: [],
  })
  expect(issues).toEqual([])
})

it('does not confirm with another metric nor with a repeat that stopped', async () => {
  for (const [repeat, reason] of [
    [ran('redmi', { switch_time: 300 }), 'repeat_did_not_regress'],
    [
      ran('redmi', { seek_time: 300 }, 'time_limit_reached'),
      'repeat_interrupted: time_limit_reached',
    ],
  ] as const) {
    const { world, issues } = lab({
      taken: TVS_TAKEN,
      runs: { redmi: [ran('redmi', { seek_time: 300 }), repeat] },
    })
    const report = await runDaily(world, BUILDS)
    expect(report.runs[1]).toMatchObject({ outcome: 'unconfirmed', reason })
    expect(issues).toEqual([])
  }
})

it('opens one issue for the day, with the numbers and the commits since the release', async () => {
  const { world, issues } = lab({
    taken: { firestick: 'person', firestick2: 'person' },
    runs: {
      tcl: [ran('tcl', { switch_time: 555 }), ran('tcl', { switch_time: 444 })],
      redmi: [
        ran('redmi', { seek_time: 333 }),
        ran('redmi', { seek_time: 222 }),
      ],
    },
  })
  const report = await runDaily(world, BUILDS)
  expect(report.runs.map(({ outcome }) => outcome)).toEqual([
    'regressed',
    'regressed',
  ])
  expect(report.issue).toEqual({ action: 'opened', number: 7000 })
  expect(issues).toHaveLength(1)

  const { body } = issues[0]!
  // The release, master and the loss of each run, with the noise.
  expect(body).toContain('| 1010 | 1565 | +555 | 20 | 3 of 3 |')
  expect(body).toContain('| 1010 | 1454 | +444 | 20 | 3 of 3 |')
  expect(body).toContain('| 1010 | 1343 | +333 | 20 | 3 of 3 |')
  expect(body).toContain('| 1010 | 1232 | +222 | 20 | 3 of 3 |')
  expect(body).toContain('tcl model')
  expect(body).toContain('finder-1.2.0-beta.66')
  // Neither a mention nor a link to the issues the commits name.
  expect(body).toContain('- 9a8b7c6d5 `Seek waits for @someone and x of #12`')
  expect(body).toContain('- aaaaaaaaa `Another change`')
})

const confirmed = (device: DeviceId, metric: 'seek_time' | 'switch_time') => [
  ran(device, { [metric]: 300 }),
]

it('opens no second issue while one is open, and adds to it what is new', async () => {
  const setup = {
    taken: { ...TVS_TAKEN },
    runs: { redmi: confirmed('redmi', 'seek_time') } as Setup['runs'],
    issues: [] as RegressionIssue[],
  }
  await runDaily(lab(setup).world, BUILDS)
  const first = setup.issues[0]!.body
  expect((await runDaily(lab(setup).world, BUILDS)).issue).toEqual({
    action: 'already_open',
    number: 7000,
  })
  expect(setup.issues).toHaveLength(1)
  expect(setup.issues[0]!.body).toBe(first)

  setup.runs = { redmi: confirmed('redmi', 'switch_time') }
  expect((await runDaily(lab(setup).world, BUILDS)).issue).toEqual({
    action: 'updated',
    number: 7000,
  })
  expect(setup.issues).toHaveLength(1)
  expect(setup.issues[0]!.body).toContain('seek / seek_time')
  expect(setup.issues[0]!.body).toContain('source_switch / switch_time')
})

it('closes the issue only when a newer commit passes on the same device, which it prefers', async () => {
  const setup: Setup & { issues: RegressionIssue[] } = {
    taken: { tcl: 'person', firestick: 'person' },
    runs: { firestick2: confirmed('firestick2', 'seek_time') },
    issues: [],
  }
  await runDaily(lab(setup).world, BUILDS)
  expect(setup.issues).toHaveLength(1)
  setup.runs = {}

  // The same commit passing is noise, not a fix.
  await runDaily(lab(setup).world, BUILDS)
  expect(setup.issues[0]!.state).toBe('open')

  // Another TV says nothing of this one.
  setup.taken = { firestick: 'person', firestick2: 'person' }
  await runDaily(lab(setup).world, FIXED)
  expect(setup.issues[0]!.state).toBe('open')

  setup.taken = {}
  for (const day of ['2026-12-29', '2026-12-30', '2026-12-31']) {
    setup.issues[0]!.state = 'open'
    const { world, measured } = lab({ ...setup, day })
    const report = await runDaily(world, FIXED)
    expect(measured[0]!.device).toBe('firestick2')
    expect(report.issue).toEqual({ action: 'closed', number: 7000 })
    expect(setup.issues[0]!.state).toBe('closed')
  }
})

it('keeps the issue open while one of its regressions has no fix', async () => {
  const setup: Setup & { issues: RegressionIssue[] } = {
    taken: TVS_TAKEN,
    runs: { redmi: [ran('redmi', { seek_time: 300, switch_time: 300 })] },
    issues: [],
  }
  await runDaily(lab(setup).world, BUILDS)
  setup.runs = {
    redmi: [ran('redmi', { switch_time: 300 }, undefined, FIXED)],
  }
  expect((await runDaily(lab(setup).world, FIXED)).issue).toEqual({
    action: 'updated',
    number: 7000,
  })
  // It still regressed at this commit, so only a later one can fix it.
  setup.runs = {}
  await runDaily(lab(setup).world, FIXED)
  expect(setup.issues[0]!.state).toBe('open')
  const later = {
    ...BUILDS,
    candidate: { id: 'master-ddddddddd', commit: 'd'.repeat(40) },
  }
  expect((await runDaily(lab(setup).world, later)).issue).toEqual({
    action: 'closed',
    number: 7000,
  })
})

it('does not take for a fix a metric that got worse in one of the two runs', async () => {
  const setup: Setup & { issues: RegressionIssue[] } = {
    taken: TVS_TAKEN,
    runs: { redmi: confirmed('redmi', 'seek_time') },
    issues: [],
  }
  await runDaily(lab(setup).world, BUILDS)
  setup.runs = {
    redmi: [
      ran('redmi', { seek_time: 300 }, undefined, FIXED),
      ran('redmi', {}, undefined, FIXED),
    ],
  }
  const report = await runDaily(lab(setup).world, FIXED)
  expect(report.runs[1]!.outcome).toBe('unconfirmed')
  expect(setup.issues[0]!.state).toBe('open')
})

it('does not ask again for what the Owner released, until the next release or another regression', async () => {
  for (const released of [
    { state: 'closed', released: true },
    { state: 'open', released: true },
  ] as const) {
    const setup = {
      taken: TVS_TAKEN,
      runs: { redmi: confirmed('redmi', 'seek_time') } as Setup['runs'],
      issues: [] as RegressionIssue[],
    }
    await runDaily(lab(setup).world, BUILDS)
    Object.assign(setup.issues[0]!, released)
    expect((await runDaily(lab(setup).world, BUILDS)).issue).toEqual({
      action: 'released',
      number: 7000,
    })
    expect(setup.issues).toHaveLength(1)
    expect(setup.issues[0]).toMatchObject(released)

    // Another regression blocks again.
    setup.runs = { redmi: confirmed('redmi', 'switch_time') }
    await runDaily(lab(setup).world, BUILDS)
    expect(
      setup.issues.filter((i) => i.state === 'open' && !i.released),
    ).toHaveLength(1)
  }
})

it('opens a new issue when a regression whose issue was closed as fixed comes back', async () => {
  const setup = {
    taken: TVS_TAKEN,
    runs: { redmi: confirmed('redmi', 'seek_time') } as Setup['runs'],
    issues: [] as RegressionIssue[],
  }
  await runDaily(lab(setup).world, BUILDS)
  setup.issues[0]!.state = 'closed'
  expect((await runDaily(lab(setup).world, BUILDS)).issue).toEqual({
    action: 'opened',
    number: 7001,
  })
})

it('never closes an issue whose list of regressions was edited away', async () => {
  const issues: RegressionIssue[] = [
    { number: 5, title: 'x', body: 'by hand', state: 'open', released: false },
  ]
  const { world } = lab({ taken: TVS_TAKEN, issues })
  expect((await runDaily(world, FIXED)).issue).toEqual({ action: 'none' })
  expect(issues[0]!.state).toBe('open')
})

it('still gives the measurements when GitHub does not answer', async () => {
  const { world } = lab({
    taken: TVS_TAKEN,
    runs: { redmi: confirmed('redmi', 'seek_time') },
  })
  world.issues.list = () =>
    Promise.reject(Object.assign(new Error('a token'), { code: 1 }))
  const report = await runDaily(world, BUILDS)
  expect(report.runs[1]).toMatchObject({ outcome: 'regressed' })
  expect(report.issue).toEqual({ action: 'failed', reason: 'exit_1' })
})

it('ends with 0 for a measured day, 1 for a regression and 2 for a device not measured', async () => {
  const end = async (setup: Setup) =>
    dailyExitCode(await runDaily(lab(setup).world, BUILDS))
  expect(await end({})).toBe(0)
  expect(await end({ runs: { redmi: confirmed('redmi', 'seek_time') } })).toBe(
    1,
  )
  expect(await end({ taken: TVS_TAKEN })).toBe(2)
  const stopped = [ran('redmi', { seek_time: 300 }), ran('redmi', {}, 'human')]
  expect(await end({ runs: { redmi: stopped } })).toBe(2)
})

/** A run of the suite that says how long it took on the device. */
function took(minutes: number, measured: Measured): Measured {
  if (!('report' in measured)) return measured
  const ms = minutes * 60_000
  const timings = { prepareMs: 0, measureMs: ms, restoreMs: 0, totalMs: ms }
  return { report: { ...measured.report, timings }, deviceMinutes: minutes }
}

/** A day whose starts with real sources all give `run`. */
function withRealSources(setup: Setup, run: RealSourcesRun | Error) {
  const day = lab(setup)
  const started: { device: DeviceId; minutes: number; measured: number }[] = []
  day.world.realSources = async (device, minutes) => {
    started.push({ device, minutes, measured: day.measured.length })
    if (run instanceof Error) throw run
    return run
  }
  return { ...day, started }
}

/** Two starts that failed in every way there is a name for. */
const ALL_FAILED: RealSourcesRun = {
  result: {
    attempts: [0, 1].map((slotIndex) => ({
      slotIndex,
      firstFrameMs: null,
      evidence: {
        connection: 'reached',
        server: 'unavailable',
        resolver: { status: 503, noSource: false },
        source: { status: 404, timedOut: true, bytesDelivered: false },
        player: 'error',
      },
    })),
  },
}
const ONE_TV = { tcl: 'unreachable', firestick: 'unreachable' }

it('starts real sources on both devices after the fixed suite, in what is left of the 30 minutes', async () => {
  const { world, started } = withRealSources(
    { taken: ONE_TV },
    {
      result: {
        attempts: [{ slotIndex: 0, firstFrameMs: 1_800, evidence: null }],
      },
    },
  )
  const report = await runDaily(world, BUILDS)
  expect(started).toEqual([
    { device: 'firestick2', minutes: 4, measured: 2 },
    { device: 'redmi', minutes: 4, measured: 2 },
  ])
  const attempts = [{ slotIndex: 0, outcome: 'started', firstFrameMs: 1_800 }]
  expect(report.realSources).toMatchObject([
    { informative: true, device: 'firestick2', status: 'completed', attempts },
    { informative: true, device: 'redmi', status: 'completed', attempts },
  ])
})

it('counts the time on the device of the run and of its repeat', async () => {
  const after = async (first: number, repeat: number) => {
    const { world, started } = withRealSources(
      {
        taken: TVS_TAKEN,
        runs: {
          redmi: [
            took(first, ran('redmi', { seek_time: 300 })),
            took(repeat, ran('redmi')),
          ],
        },
      },
      ALL_FAILED,
    )
    const { realSources } = await runDaily(world, BUILDS)
    return [started.length, realSources![1]!.reason]
  }
  expect(await after(13, 13)).toEqual([1, null])
  expect(await after(13, 13.5)).toEqual([0, 'budget_exhausted'])
  // A time that makes no sense counts as the whole of its run.
  expect(await after(-20, Number.NaN)).toEqual([0, 'fixed_suite_not_completed'])
})

it('does not start real sources where the fixed suite did not end, nor without a fixed suite', async () => {
  const { world, started } = withRealSources(
    { taken: TVS_TAKEN, runs: { redmi: [ran('redmi', {}, 'human')] } },
    ALL_FAILED,
  )
  const without = {
    status: 'not_run',
    reason: 'fixed_suite_not_completed',
  }
  expect((await runDaily(world, BUILDS)).realSources).toMatchObject([
    { device: null, ...without },
    { device: 'redmi', ...without },
  ])
  expect(started).toEqual([])

  expect(await runDaily(lab().world, BUILDS)).not.toHaveProperty('realSources')
})

it('changes nothing of the day when every start fails: no regression, no issue, no held release', async () => {
  const refused = { result: { attempts: [{ title: 'A film' }] } }
  for (const run of [ALL_FAILED, refused, new Error('broken')]) {
    for (const runs of [{}, { redmi: confirmed('redmi', 'seek_time') }]) {
      const plain = lab({ taken: ONE_TV, runs })
      const expected = await runDaily(plain.world, BUILDS)
      const day = withRealSources({ taken: ONE_TV, runs }, run)
      const { realSources, ...report } = await runDaily(day.world, BUILDS)

      expect(realSources).toHaveLength(2)
      expect(report).toEqual(expected)
      expect(dailyExitCode(report)).toBe(dailyExitCode(expected))
      expect(day.issues).toEqual(plain.issues)
    }
  }
})

it('does not close an issue because real sources started', async () => {
  const setup = {
    taken: TVS_TAKEN,
    runs: { redmi: confirmed('redmi', 'seek_time') } as Setup['runs'],
    issues: [] as RegressionIssue[],
  }
  await runDaily(lab(setup).world, BUILDS)
  setup.runs = { redmi: [ran('redmi', { seek_time: 300 }, undefined, FIXED)] }
  const { world } = withRealSources(setup, {
    result: {
      attempts: [{ slotIndex: 0, firstFrameMs: 900, evidence: null }],
    },
  })
  await runDaily(world, FIXED)
  expect(setup.issues).toMatchObject([{ state: 'open', released: false }])
})

it('claims one UTC day before preparing builds, leaving the choice of TV to devq', async () => {
  const folder = tempFolder('daily')
  const { world, measured, cancelledTargets, started } = withRealSources(
    { runs: { tv: [took(26, ran('tcl'))], redmi: [took(26.1, ran('redmi'))] } },
    ALL_FAILED,
  )
  let prepared = 0
  const trigger = () =>
    runScheduled(folder, world, async () => {
      prepared++
      return BUILDS
    })
  await Promise.all([trigger(), trigger()])
  expect(prepared).toBe(1)
  expect(measured.map((m) => m.device)).toEqual(['tv', 'redmi'])
  expect(cancelledTargets.map((m) => m.target)).toEqual(['tv', 'redmi'])
  const day = JSON.parse(readFileSync(join(folder, '2026-12-31.json'), 'utf8'))
  expect(day.runs.map((r: { outcome: string }) => r.outcome)).toEqual([
    'passed',
    'passed',
  ])
  expect(started).toEqual([{ device: 'tcl', minutes: 4, measured: 2 }])
  expect(day.realSources[1].reason).toBe('budget_exhausted')
})

it('withdraws stale work even if building fails and records no private error text', async () => {
  const folder = tempFolder('daily')
  const { world, measured, cancelledTargets } = lab()
  expect(
    await runScheduled(folder, world, async () => {
      throw Object.assign(new Error('private'), { code: 'LAB_BUILD_FAILED' })
    }),
  ).toBe(2)
  expect(measured).toEqual([])
  expect(cancelledTargets).toHaveLength(2)
  const saved = readFileSync(join(folder, '2026-12-31.json'), 'utf8')
  expect(saved).not.toContain('private')
  expect(JSON.parse(saved).runs).toMatchObject([
    { outcome: 'not_run', reason: 'prepare_LAB_BUILD_FAILED' },
    { outcome: 'not_run', reason: 'prepare_LAB_BUILD_FAILED' },
  ])
})

it('charges keeper time against the repeat budget', async () => {
  const first = { ...ran('redmi', { seek_time: 300 }), deviceMinutes: 21.2 }
  const { world, minutes } = lab({ runs: { redmi: [first, ran('redmi')] } })
  await runDaily(world, BUILDS)
  expect(minutes).toEqual([30, 30, 8])
})

it('cannot confirm without a whole minute left or known keeper time', async () => {
  const loss = ran('redmi', { seek_time: 300 })
  if (!('report' in loss)) throw new Error('expected measurements')
  for (const deviceMinutes of [undefined, 29.1, NaN, -1]) {
    const first = { report: loss.report, deviceMinutes }
    const { world, minutes, issues } = lab({
      taken: TVS_TAKEN,
      runs: { redmi: [first] },
    })
    const day = await runDaily(world, BUILDS)
    expect(minutes).toEqual([30])
    expect(day.runs[1]?.outcome).toBe('unconfirmed')
    expect(issues).toEqual([])
  }
})

it('uses the longer clock and never substitutes runner time for missing keeper time', async () => {
  const loss = took(17.5, ran('redmi', { seek_time: 300 }))
  if (!('report' in loss)) throw new Error('expected measurements')
  for (const deviceMinutes of [undefined, 12]) {
    const first = { report: loss.report, deviceMinutes }
    const { world, minutes } = lab({
      taken: TVS_TAKEN,
      runs: { redmi: [first, ran('redmi')] },
    })
    await runDaily(world, BUILDS)
    expect(minutes).toEqual(deviceMinutes === undefined ? [30] : [30, 12])
  }
})
