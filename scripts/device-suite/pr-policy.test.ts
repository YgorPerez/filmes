import { describe, expect, it } from 'vite-plus/test'
import { planShortRun, type ShortRunOptions } from './pr-plan.ts'
import {
  decideShortRun,
  DEVICE_PENDING_LABEL,
  type ShortRunAttempt,
} from './pr-policy.ts'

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
  decideShortRun(planShortRun(files, options), attempts, { pilotPassed: true })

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
      label: DEVICE_PENDING_LABEL,
      reason: 'no_result',
      blocksMerge: false,
    })
    // The name the APK release already looks for (#5903).
    expect(DEVICE_PENDING_LABEL).toBe('device-pending')
  })

  it('never merges a fix for a bug only a device shows without a result', () => {
    const fix = { deviceOnlyBugFix: true }
    const noResult: ShortRunAttempt[] = [
      { device: 'firestick2', outcome: 'unreachable' },
      { device: 'firestick', outcome: 'not_run' },
    ]
    expect(decide(PLAYER, noResult, fix)).toEqual({
      decision: 'wait',
      reason: 'no_result',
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
      label: 'device-pending',
      reason: 'flows_not_measured',
    })
    expect(decide(files, passed, { deviceOnlyBugFix: true })).toMatchObject({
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
  it.each([
    ['regressed', {}, 'block'],
    ['unreachable', { deviceOnlyBugFix: true }, 'wait'],
  ] as const)(
    'only informs, by default, after %s',
    (outcome, options, wouldDecide) => {
      const plan = planShortRun(PLAYER, options)
      const attempts = [
        { device: 'firestick2', outcome },
        { device: 'firestick', outcome },
      ] as const
      const inform = {
        decision: 'inform',
        wouldDecide: expect.objectContaining({ decision: wouldDecide }),
        blocksMerge: false,
      }
      expect(decideShortRun(plan, attempts)).toEqual(inform)
      expect(decideShortRun(plan, attempts, { pilotPassed: false })).toEqual(
        inform,
      )
    },
  )

  it('still offers the run, which holds no merge', () => {
    expect(decideShortRun(planShortRun(PLAYER), [])).toEqual({
      decision: 'run',
      device: 'firestick2',
      blocksMerge: false,
    })
  })
})
