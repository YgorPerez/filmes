// What a PR does with the results of its short run (#5891, #5897). Until the
// pilot (#5895) passes, it only informs: the device rule in `AGENTS.md` is the
// one that counts.
//
// Plain `node` runs files that import this, so only erasable TypeScript syntax
// is used.

import type { RequiredShortRun, ShortRunPlan } from './pr-plan.ts'
import type { DeviceId, Verdict } from './schema.ts'

/** The APK release waits for every PR with it (#5903). */
export const DEVICE_PENDING_LABEL = 'device-pending'

/** One run, and one more on an equivalent device or on the same one. */
const MAX_ATTEMPTS = 2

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
      readonly label: typeof DEVICE_PENDING_LABEL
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
}

function unverified(
  plan: RequiredShortRun,
  reason: NoResultReason,
): ShortRunVerdict {
  return plan.deviceOnlyBugFix
    ? { decision: 'wait', reason, blocksMerge: true }
    : {
        decision: 'merge_unverified',
        label: DEVICE_PENDING_LABEL,
        reason,
        blocksMerge: false,
      }
}

/** The device of the next run, or `null` when there is none to ask for. */
function nextDevice(
  plan: RequiredShortRun,
  attempts: readonly ShortRunAttempt[],
): DeviceId | null {
  if (plan.flows.length === 0 || attempts.length >= MAX_ATTEMPTS) return null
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
  { pilotPassed = false }: ShortRunPolicyOptions = {},
): ShortRunDecision {
  if (!plan.required) {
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

  const settle = (verdict: ShortRunVerdict): ShortRunDecision =>
    pilotPassed
      ? verdict
      : { decision: 'inform', wouldDecide: verdict, blocksMerge: false }

  if (attempts.some(({ outcome }) => outcome === 'regressed')) {
    return settle({
      decision: 'block',
      reason: 'regressed',
      blocksMerge: true,
    })
  }
  if (attempts.some(({ outcome }) => outcome === 'passed')) {
    return settle(
      plan.omitted.length > 0
        ? unverified(plan, 'flows_not_measured')
        : { decision: 'merge', reason: 'passed', blocksMerge: false },
    )
  }
  const device = nextDevice(plan, attempts)
  if (device) return { decision: 'run', device, blocksMerge: pilotPassed }
  return settle(
    unverified(
      plan,
      plan.flows.length === 0 ? 'flows_not_measured' : 'no_result',
    ),
  )
}
