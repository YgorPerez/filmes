// Only the reason documented in the PR can start a run (#5897).
// Until the pilot passes, performance regressions are advisory (#5895).
import type { SuggestedShortRun, ShortRunPlan } from './pr-plan.ts'
import type { DeviceId, Verdict } from './schema.ts'

/** One run, and one more on an equivalent device or on the same one. */
const MAX_ATTEMPTS = 2
const FIX_ATTEMPTS = 3
const MAX_WAIT_MINUTES = 60

export type ShortRunAttempt = {
  readonly device: DeviceId
  /** The report's `overallVerdict`, or that the device never answered. */
  readonly outcome: Verdict | 'unreachable'
}

export type ShortRunVerdict =
  | {
      readonly decision: 'merge'
      readonly reason: 'no_device_needed' | 'passed'
      readonly blocksMerge: false
    }
  | {
      readonly decision: 'merge_unverified'
      readonly reason: NoResultReason
      readonly blocksMerge: false
    }
  | {
      readonly decision: 'wait'
      readonly reason: NoResultReason
      readonly blocksMerge: true
    }
  | {
      readonly decision: 'block'
      readonly reason: 'regressed'
      readonly blocksMerge: true
    }

/** `flows_not_measured`: one run cannot cover all the PR affects (`omitted` in
 * its plan says what is left). */
type NoResultReason = 'no_result' | 'flows_not_measured'

export type ShortRunDecision =
  | ShortRunVerdict
  | {
      readonly decision: 'run'
      readonly device: DeviceId
      readonly blocksMerge: boolean
    }
  | {
      /** Before the pilot passes: what the gate would say, holding nothing. */
      readonly decision: 'inform'
      readonly wouldDecide: ShortRunVerdict
      readonly blocksMerge: false
    }

export type ShortRunPolicyOptions = {
  /** Whether the pilot measured the noise and caught the injected slowdown
   * (#5895). */
  readonly pilotPassed?: boolean
  /** Since the first request, including queue time. */
  readonly elapsedMinutes?: number
}

function unverified(
  waitForFix: boolean,
  reason: NoResultReason,
): ShortRunVerdict {
  return waitForFix
    ? { decision: 'wait', reason, blocksMerge: true }
    : {
        decision: 'merge_unverified',
        reason,
        blocksMerge: false,
      }
}

/** The device of the next run, or `null` when there is none to ask for. */
function nextDevice(
  plan: SuggestedShortRun,
  attempts: readonly ShortRunAttempt[],
): DeviceId | null {
  if (plan.flows.length === 0) return null
  const untried = plan.devices.find((device) =>
    attempts.every((attempt) => attempt.device !== device),
  )
  return untried ?? plan.devices[0] ?? null
}

/** What comes next for a PR, from its plan and the runs of its last commit so
 * far, oldest first. */
export function decideShortRun(
  plan: ShortRunPlan,
  attempts: readonly ShortRunAttempt[],
  { pilotPassed = false, elapsedMinutes = 0 }: ShortRunPolicyOptions = {},
): ShortRunDecision {
  if (!plan.suggested || !plan.reason) {
    return {
      decision: 'merge',
      reason: 'no_device_needed',
      blocksMerge: false,
    }
  }
  const stranger = attempts.find(({ device }) => !plan.devices.includes(device))
  if (stranger) {
    throw new Error(
      `A run on ${stranger.device} does not answer this plan, which takes ${plan.devices.join(', ')}`,
    )
  }

  if (attempts.some(({ outcome }) => outcome === 'regressed')) {
    const block = {
      decision: 'block',
      reason: 'regressed',
      blocksMerge: true,
    } as const
    return pilotPassed
      ? block
      : { decision: 'inform', wouldDecide: block, blocksMerge: false }
  }
  const fix = plan.reason === 'device_only_bug'
  const expired =
    elapsedMinutes >= MAX_WAIT_MINUTES ||
    attempts.length >= (fix ? FIX_ATTEMPTS : MAX_ATTEMPTS)
  if (attempts.some(({ outcome }) => outcome === 'passed')) {
    return plan.omitted.length > 0
      ? unverified(fix && !expired, 'flows_not_measured')
      : { decision: 'merge', reason: 'passed', blocksMerge: false }
  }
  const device = expired ? null : nextDevice(plan, attempts)
  if (device) {
    return {
      decision: 'run',
      device,
      blocksMerge: fix || plan.reason === 'functional',
    }
  }
  return unverified(
    fix && !expired,
    plan.flows.length === 0 ? 'flows_not_measured' : 'no_result',
  )
}
