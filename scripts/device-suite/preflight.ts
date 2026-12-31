// Read-only preflight checks before any device mutation (#5894).
// Verifies both lab APKs, local clip link speed, device reachability/API level,
// screen state, HDMI-CEC isolation, and `/data` storage, naming every missing
// or failing requirement before anything changes on the device.

import type { LabApkInspection } from '../lab-apk-check.ts'
import { getDeviceProfile, isDeviceId, type DeviceProfile } from './devices.ts'
import type { DeviceSession } from './devq.ts'
import {
  parseDeviceProps,
  parseHdmiCecState,
  parseScreenState,
  parseStorageFreeMiB,
  type ParsedDeviceProps,
  type ScreenState,
} from './parsers.ts'

export type PreflightCheckName =
  | 'base_apk'
  | 'candidate_apk'
  | 'link_speed'
  | 'connection'
  | 'api_level'
  | 'screen'
  | 'hdmi_cec'
  | 'storage'

export type PreflightIssue = {
  readonly check: PreflightCheckName
  readonly message: string
}

export type ApkInspector = (apkPath: string) => Promise<LabApkInspection>

export type MediaProbeOutcome = {
  readonly reachable: boolean
  readonly speedMBps: number | null
  readonly bytesRead?: number
  readonly durationMs?: number
  readonly error?: string
}

export type MediaProbe = (clipUrl: string) => Promise<MediaProbeOutcome>

export type PreflightOptions = {
  readonly session: DeviceSession
  readonly profile?: DeviceProfile
  readonly baseApkPath: string
  readonly candidateApkPath: string
  readonly clipUrl: string
  readonly minLinkMBps?: number
  readonly minStorageMiB?: number
  readonly minApiLevel?: number
  readonly apkInspector: ApkInspector
  readonly mediaProbe: MediaProbe
}

export type PreflightFacts = {
  readonly device: ParsedDeviceProps | null
  readonly screenState: ScreenState
  readonly hdmiCecOff: boolean | null
  readonly skippedChecks: readonly PreflightCheckName[]
  readonly storageFreeMiB: number | null
  readonly linkSpeedMBps: number | null
  readonly baseApkSha256: string | null
  readonly candidateApkSha256: string | null
}

export type PreflightOutcome = {
  readonly ok: boolean
  readonly issues: readonly PreflightIssue[]
  readonly facts: PreflightFacts
}

const DEFAULT_MIN_LINK_MBPS = 5
const DEFAULT_MIN_STORAGE_MIB = 256
const DEFAULT_MIN_API_LEVEL = 25

/** API 25-safe shell command reading model, Android release, SDK, and Fire OS version. */
export const DEVICE_PROPS_CMD =
  'echo model=$(getprop ro.product.model); echo release=$(getprop ro.build.version.release); echo sdk=$(getprop ro.build.version.sdk); echo fireos=$(getprop ro.build.version.fireos)'

function checkApkOutcome(
  check: 'base_apk' | 'candidate_apk',
  result: LabApkInspection,
  issues: PreflightIssue[],
): string | null {
  if (result.status === 'pass') return result.sha256
  if (result.status === 'fail') {
    issues.push({
      check,
      message: `${check} failed lab APK checks: ${result.reasons.join(', ')}`,
    })
    return null
  }
  issues.push({
    check,
    message: `${check} could not be verified: ${result.reason}`,
  })
  return null
}

/** Run every read-only preflight check and report all failures before mutating
 * the device. */
export async function runPreflight(
  options: PreflightOptions,
): Promise<PreflightOutcome> {
  const profile =
    options.profile ??
    (isDeviceId(options.session.device)
      ? getDeviceProfile(options.session.device)
      : undefined)
  const requiresHdmiCec = profile ? profile.requiresHdmiCecIsolation : true
  const minLinkMBps = options.minLinkMBps ?? DEFAULT_MIN_LINK_MBPS
  const minStorageMiB = options.minStorageMiB ?? DEFAULT_MIN_STORAGE_MIB
  const minApiLevel =
    options.minApiLevel ?? profile?.minApiLevel ?? DEFAULT_MIN_API_LEVEL
  const issues: PreflightIssue[] = []
  const skippedChecks: PreflightCheckName[] = []

  const [baseInspection, candidateInspection, mediaOutcome, inUse] =
    await Promise.all([
      options.apkInspector(options.baseApkPath),
      options.apkInspector(options.candidateApkPath),
      options.mediaProbe(options.clipUrl),
      options.session.checkInUse(),
    ])

  const baseApkSha256 = checkApkOutcome('base_apk', baseInspection, issues)
  const candidateApkSha256 = checkApkOutcome(
    'candidate_apk',
    candidateInspection,
    issues,
  )

  if (!mediaOutcome.reachable) {
    issues.push({
      check: 'link_speed',
      message: `local clip server unreachable${mediaOutcome.error ? `: ${mediaOutcome.error}` : ''}`,
    })
  } else if (
    mediaOutcome.speedMBps === null ||
    mediaOutcome.speedMBps < minLinkMBps
  ) {
    issues.push({
      check: 'link_speed',
      message: `local clip link speed ${mediaOutcome.speedMBps ?? 'unknown'} MB/s is below required ${minLinkMBps} MB/s`,
    })
  }

  let device: ParsedDeviceProps | null = null
  let screenState: ScreenState = 'unknown'
  let hdmiCecOff: boolean | null = requiresHdmiCec ? false : null
  let storageFreeMiB: number | null = null

  if (inUse.state !== 'free') {
    issues.push({
      check: 'connection',
      message:
        inUse.state === 'human'
          ? `device is in use by a person (${inUse.reason})`
          : inUse.state === 'busy'
            ? `device is busy with another session (${inUse.reason})`
            : `device is unreachable (${inUse.reason})`,
    })
  } else {
    const propsRes = await options.session.shell(DEVICE_PROPS_CMD)
    if (propsRes.exitCode !== 0) {
      issues.push({
        check: 'connection',
        message: 'failed to read device properties over adb',
      })
    } else {
      device = parseDeviceProps(propsRes.stdout)
      if (!device) {
        issues.push({
          check: 'connection',
          message: 'could not parse device model or API level',
        })
      } else if (device.apiLevel < minApiLevel) {
        issues.push({
          check: 'api_level',
          message: `device API level ${device.apiLevel} is below minimum ${minApiLevel}`,
        })
      }
    }

    const [powerRes, dfRes] = await Promise.all([
      options.session.shell('dumpsys power'),
      options.session.shell('df /data'),
    ])

    if (powerRes.exitCode !== 0) {
      issues.push({
        check: 'screen',
        message: 'could not read display power state',
      })
    } else {
      screenState = parseScreenState(powerRes.stdout)
      if (screenState === 'unknown') {
        issues.push({
          check: 'screen',
          message: 'screen power state could not be determined',
        })
      }
    }

    if (requiresHdmiCec) {
      const [cecSettingRes, cecLiveRes] = await Promise.all([
        options.session.shell('settings get global hdmi_control_enabled'),
        options.session.shell('dumpsys hdmi_control'),
      ])
      const cec = parseHdmiCecState(
        cecSettingRes.exitCode === 0 ? cecSettingRes.stdout : '',
        cecLiveRes.exitCode === 0 ? cecLiveRes.stdout : '',
      )
      hdmiCecOff = cec.off
      if (!cec.off) {
        const detail =
          cec.configuredOff === false
            ? 'hdmi_control_enabled is on'
            : cec.liveOff === false
              ? 'live HDMI-CEC service is enabled'
              : 'HDMI-CEC state could not be verified as off'
        issues.push({
          check: 'hdmi_cec',
          message: `HDMI-CEC isolation required: ${detail}`,
        })
      }
    } else {
      hdmiCecOff = null
      skippedChecks.push('hdmi_cec')
    }

    if (dfRes.exitCode !== 0) {
      issues.push({
        check: 'storage',
        message: 'could not read free space on /data',
      })
    } else {
      storageFreeMiB = parseStorageFreeMiB(dfRes.stdout)
      if (storageFreeMiB === null) {
        issues.push({
          check: 'storage',
          message: 'could not parse free space on /data',
        })
      } else if (storageFreeMiB < minStorageMiB) {
        issues.push({
          check: 'storage',
          message: `free storage ${storageFreeMiB} MiB is below required ${minStorageMiB} MiB`,
        })
      }
    }
  }

  return {
    ok: issues.length === 0,
    issues,
    facts: {
      device,
      screenState,
      hdmiCecOff,
      skippedChecks,
      storageFreeMiB,
      linkSpeedMBps: mediaOutcome.speedMBps,
      baseApkSha256,
      candidateApkSha256,
    },
  }
}
