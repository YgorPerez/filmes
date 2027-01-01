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
  | 'noise_calibration'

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
  /** True when the caller already runs inside an open keeper `devq` session,
   * so `devq in-use` returning `busy` reflects our own session rather than an
   * external conflict. */
  readonly sessionAlreadyOpen?: boolean
  readonly apkInspector: ApkInspector
  readonly mediaProbe?: MediaProbe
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
const DEFAULT_PROBE_BYTES = 4 * 1024 * 1024
const DEFAULT_PROBE_TIMEOUT_SECONDS = 10

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

/** Parse the device Wi-Fi link speed in MB/s from Android `dumpsys wifi`. */
export function parseWifiLinkSpeedMBps(dumpsysWifi: string): number | null {
  const match =
    /Link speed:\s*(\d+)\s*Mbps/i.exec(dumpsysWifi) ??
    /\bmLinkSpeed[=:]\s*(\d+)\b/.exec(dumpsysWifi)
  if (!match) return null
  const mbps = Number.parseInt(match[1]!, 10)
  if (!Number.isFinite(mbps) || mbps <= 0) return null
  return round2(mbps / 8)
}

export type DeviceMediaProbeOptions = {
  readonly maxProbeBytes?: number
  readonly timeoutSeconds?: number
  readonly fallback?: MediaProbe
}

/** Probe clip reachability and link throughput from the device side via
 * `session.shell` (`curl` download probe, falling back to `dumpsys wifi` link
 * speed + optional host reachability probe when `curl` is absent on device). */
export function createDeviceMediaProbe(
  session: DeviceSession,
  options: DeviceMediaProbeOptions = {},
): MediaProbe {
  const maxProbeBytes = options.maxProbeBytes ?? DEFAULT_PROBE_BYTES
  const timeoutSeconds = options.timeoutSeconds ?? DEFAULT_PROBE_TIMEOUT_SECONDS

  return async (clipUrl: string): Promise<MediaProbeOutcome> => {
    let parsed: URL
    try {
      parsed = new URL(clipUrl)
    } catch {
      return { reachable: false, speedMBps: null, error: 'invalid_clip_url' }
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        reachable: false,
        speedMBps: null,
        error: 'unsupported_clip_url_protocol',
      }
    }
    const safeUrl = parsed.toString()
    if (/['\r\n\0]/.test(safeUrl)) {
      return { reachable: false, speedMBps: null, error: 'unsafe_clip_url' }
    }

    const curlCmd = [
      'curl -sS -o /dev/null',
      `--max-time ${timeoutSeconds}`,
      `--range 0-${maxProbeBytes - 1}`,
      "-w '%{http_code} %{size_download} %{time_total}'",
      `'${safeUrl}'`,
    ].join(' ')

    const curlRes = await session.shell(curlCmd)
    const curlMissing =
      curlRes.exitCode === 127 ||
      /\bnot found\b/i.test(`${curlRes.stdout}\n${curlRes.stderr}`)

    if (!curlMissing) {
      if (curlRes.exitCode !== 0) {
        return {
          reachable: false,
          speedMBps: null,
          error: `device_curl_exit_${curlRes.exitCode}`,
        }
      }
      const match = /^(\d{3})\s+(\d+)\s+(\d+(?:\.\d+)?)$/.exec(
        curlRes.stdout.trim(),
      )
      if (!match) {
        return {
          reachable: false,
          speedMBps: null,
          error: 'device_curl_unparseable',
        }
      }
      const httpCode = Number.parseInt(match[1]!, 10)
      const bytesRead = Number.parseInt(match[2]!, 10)
      const timeSec = Number.parseFloat(match[3]!)
      if (httpCode < 200 || httpCode >= 300) {
        return {
          reachable: false,
          speedMBps: null,
          error: `HTTP ${httpCode}`,
        }
      }
      const effectiveSec = Math.max(0.001, timeSec)
      return {
        reachable: true,
        speedMBps: round2(bytesRead / (1024 * 1024) / effectiveSec),
        bytesRead,
        durationMs: Math.round(effectiveSec * 1000),
      }
    }

    // Device lacks `curl`: read Wi-Fi link speed from `dumpsys wifi` and, when
    // an injectable host probe is configured, verify clip reachability too.
    const wifiRes = await session.shell('dumpsys wifi')
    const wifiMBps =
      wifiRes.exitCode === 0 ? parseWifiLinkSpeedMBps(wifiRes.stdout) : null

    if (options.fallback) {
      const fallbackOutcome = await options.fallback(clipUrl)
      if (!fallbackOutcome.reachable) return fallbackOutcome
      const speedMBps =
        wifiMBps !== null && fallbackOutcome.speedMBps !== null
          ? Math.min(wifiMBps, fallbackOutcome.speedMBps)
          : (wifiMBps ?? fallbackOutcome.speedMBps)
      return { ...fallbackOutcome, speedMBps }
    }

    if (wifiMBps !== null) {
      return { reachable: true, speedMBps: wifiMBps }
    }
    return {
      reachable: false,
      speedMBps: null,
      error: 'device_link_probe_unavailable',
    }
  }
}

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

  const mediaProbe =
    options.mediaProbe ?? createDeviceMediaProbe(options.session)

  const [baseInspection, candidateInspection, mediaOutcome, inUse] =
    await Promise.all([
      options.apkInspector(options.baseApkPath),
      options.apkInspector(options.candidateApkPath),
      mediaProbe(options.clipUrl),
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

  const inUseBlocked =
    inUse.state === 'human' ||
    inUse.state === 'unreachable' ||
    (inUse.state === 'busy' && !options.sessionAlreadyOpen)

  if (inUseBlocked) {
    const reason = /^exit_-?[0-9]+$/.test(inUse.reason)
      ? inUse.reason
      : inUse.state
    issues.push({
      check: 'connection',
      message:
        inUse.state === 'human'
          ? `device is in use by a person (${reason})`
          : inUse.state === 'busy'
            ? `device is busy with another session (${reason})`
            : `device is unreachable (${reason})`,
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
