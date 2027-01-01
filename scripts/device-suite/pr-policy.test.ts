import { describe, expect, it } from 'vite-plus/test'
import { planShortRun, type ShortRunOptions } from './pr-plan.ts'
import { decideShortRun, type ShortRunAttempt } from './pr-policy.ts'

const KOTLIN =
  'packages/finder/modules/finder-device/android/src/main/java/cloud/temestudo/finder'
const PLAYER = [`${KOTLIN}/ViewingActivity.kt`]
const PHONE = ['packages/finder/phone-tabs.tsx']

/** What the gate says once the pilot has passed. */
const decide = (
  files: readonly string[],
  attempts: readonly ShortRunAttempt[],
  options?: ShortRunOptions,
) =>
  decideShortRun(
    planShortRun(files, { reason: 'functional', ...options }),
    attempts,
    { pilotPassed: true },
  )

describe('decideShortRun once the pilot passed (#5897)', () => {
  it('merges a PR that needs no device', () => {
    expect(decide(['docs/agents/testing.md'], [])).toMatchObject({
      decision: 'merge',
      blocksMerge: false,
    })
  })

  it('asks for the first run on a device of the plan', () => {
    expect(decide(PLAYER, [])).toEqual({
      decision: 'run',
      device: 'firestick2',
      blocksMerge: true,
    })
  })

  it('merges on a pass and stops on a regression', () => {
    expect(
      decide(PLAYER, [{ device: 'tcl', outcome: 'passed' }]),
    ).toMatchObject({ decision: 'merge', blocksMerge: false })
    expect(
      decide(PLAYER, [{ device: 'tcl', outcome: 'regressed' }]),
    ).toMatchObject({ decision: 'block', blocksMerge: true })
  })

  it.each(['not_run', 'inconclusive', 'unreachable'] as const)(
    'moves to an equivalent TV after %s',
    (outcome) => {
      expect(decide(PLAYER, [{ device: 'firestick2', outcome }])).toEqual({
        decision: 'run',
        device: 'firestick',
        blocksMerge: true,
      })
    },
  )

  it('retries on the same device when no other serves', () => {
    expect(
      decide(PHONE, [{ device: 'redmi', outcome: 'unreachable' }]),
    ).toMatchObject({ decision: 'run', device: 'redmi' })
    expect(
      decide(PLAYER, [{ device: 'tcl', outcome: 'inconclusive' }], {
        model: 'tcl',
      }),
    ).toMatchObject({ decision: 'run', device: 'tcl' })
  })

  it('takes the result of the second device', () => {
    expect(
      decide(PLAYER, [
        { device: 'firestick2', outcome: 'unreachable' },
        { device: 'firestick', outcome: 'passed' },
      ]),
    ).toMatchObject({ decision: 'merge' })
  })

  it('merges as not verified after two runs with no result', () => {
    expect(
      decide(PLAYER, [
        { device: 'firestick2', outcome: 'unreachable' },
        { device: 'firestick', outcome: 'inconclusive' },
      ]),
    ).toEqual({
      decision: 'merge_unverified',
      reason: 'no_result',
      blocksMerge: false,
    })
  })

  it('takes a third result for a device-only fix', () => {
    const fix = { reason: 'device_only_bug' } as const
    const noResult: ShortRunAttempt[] = [
      { device: 'firestick2', outcome: 'unreachable' },
      { device: 'firestick', outcome: 'not_run' },
    ]
    expect(decide(PLAYER, noResult, fix)).toEqual({
      decision: 'run',
      device: 'tcl',
      blocksMerge: true,
    })
    expect(
      decide(PLAYER, [...noResult, { device: 'tcl', outcome: 'passed' }], fix),
    ).toMatchObject({ decision: 'merge' })
  })

  it('leaves unverified what a pass did not measure', () => {
    const files = [...PHONE, 'packages/finder/tv-focus.ts']
    const passed: ShortRunAttempt[] = [
      { device: 'firestick', outcome: 'passed' },
    ]
    expect(decide(files, passed)).toMatchObject({
      decision: 'merge_unverified',
      reason: 'flows_not_measured',
    })
    expect(decide(files, passed, { reason: 'device_only_bug' })).toMatchObject({
      decision: 'wait',
      reason: 'flows_not_measured',
    })
  })

  it('asks for no run when the suite can measure none of the flows', () => {
    expect(
      decide(['packages/finder/tv-focus.ts'], [], { model: 'tcl' }),
    ).toMatchObject({
      decision: 'merge_unverified',
      reason: 'flows_not_measured',
    })
  })

  it('refuses a result from a device outside the plan', () => {
    expect(() =>
      decide(PHONE, [{ device: 'firestick', outcome: 'passed' }]),
    ).toThrow(/firestick/)
  })
})

describe('decideShortRun before the pilot passes (#5897)', () => {
  it('only informs about uncalibrated regressions', () => {
    const plan = planShortRun(PLAYER, { reason: 'performance' })
    expect(
      decideShortRun(plan, [{ device: 'firestick2', outcome: 'regressed' }]),
    ).toMatchObject({
      decision: 'inform',
      wouldDecide: { decision: 'block' },
      blocksMerge: false,
    })
  })
})

it('a matching path alone only suggests a device, even after the pilot', () => {
  const plan = planShortRun(PLAYER)
  expect(plan).toMatchObject({
    suggested: true,
    flows: ['play_to_picture', 'seek', 'source_switch'],
  })
  expect(decideShortRun(plan, [], { pilotPassed: true })).toEqual({
    decision: 'merge',
    reason: 'no_device_needed',
    blocksMerge: false,
  })
})

it('allows a performance-only PR to merge immediately with the measurement outstanding', () => {
  expect(decide(PLAYER, [], { reason: 'performance' })).toMatchObject({
    decision: 'run',
    blocksMerge: false,
  })
})

it('waits for a device-only fix until the first of one hour or three requests', () => {
  const plan = planShortRun(PLAYER, { reason: 'device_only_bug' })
  const missed = { device: 'firestick2', outcome: 'unreachable' } as const
  expect(
    decideShortRun(plan, [missed, missed], { elapsedMinutes: 59 }),
  ).toMatchObject({
    decision: 'run',
    device: 'firestick',
    blocksMerge: true,
  })
  for (const [elapsedMinutes, attempts] of [
    [60, [missed]],
    [30, [missed, missed, missed]],
  ] as const) {
    expect(decideShortRun(plan, attempts, { elapsedMinutes })).toEqual({
      decision: 'merge_unverified',
      reason: 'no_result',
      blocksMerge: false,
    })
  }
})
