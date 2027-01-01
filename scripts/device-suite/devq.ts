// `devq` session adapter and fixed-suite request builder (#5894, #5900).
// Every device command runs through `devq session exec` (never direct `adb`),
// and submitted suite requests carry `suite: true` so `devq` can exempt them
// from the free-form per-ticket limit (#5900, YgorPerez/device-queue#133).

import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { LAB_PACKAGE } from '../lab-apk-check.ts'
import { getDeviceProfile } from './devices.ts'
import { FLOWS, type DeviceFlow, type DeviceMetric } from './schema.ts'

const execFileAsync = promisify(execFile)

/** Canonical suite identifier used in device-suite reports (#5900). */
export const FIXED_SUITE_ID = 'device-suite-v1'

export const LAB_ACTIVITY = `${LAB_PACKAGE}/cloud.temestudo.finder.MainActivity`

/** Exit codes documented by `devq help session` and `devq help keeper`. */
export const DEVQ_EXIT = {
  OK: 0,
  HUMAN_IN_USE: 5,
  BUSY: 6,
  UNREACHABLE: 7,
  SPOILED: 8,
  LINK_SLOW: 9,
} as const

export type ShellResult = {
  readonly exitCode: number
  readonly stdout: string
  readonly stderr: string
}

export type CommandRunner = (
  file: string,
  args: readonly string[],
  env?: NodeJS.ProcessEnv,
) => Promise<ShellResult>

export type HumanUseCheck =
  | { readonly state: 'free' }
  | { readonly state: 'human'; readonly reason: string }
  | { readonly state: 'busy'; readonly reason: string }
  | { readonly state: 'unreachable'; readonly reason: string }

export type BeginEndResult =
  | { readonly ok: true }
  | {
      readonly ok: false
      readonly cause: 'human' | 'spoiled' | 'error'
      readonly reason: string
    }

export type SamplerReport = {
  readonly frames: number
  readonly lateFrames?: number
  readonly relayBytes?: number
}

/** Injectable device session seam for running the suite inside a `devq` keeper
 * session or in offline tests. */
export type DeviceSession = {
  readonly device: string
  readonly requestId?: number
  checkInUse(): Promise<HumanUseCheck>
  shell(command: string): Promise<ShellResult>
  installApk(apkPath: string): Promise<ShellResult>
  open?(): Promise<ShellResult>
  relay?(devicePort: number, hostPort: number): Promise<ShellResult>
  /** Undo what `relay` opened with `adb reverse`; `devq` undoes its own. */
  removeRelays?(): Promise<ShellResult>
  recordDid?(
    what: string,
    options?: { readonly undo?: string; readonly persist?: boolean },
  ): Promise<ShellResult>
  begin(): Promise<BeginEndResult>
  end(): Promise<BeginEndResult>
  startSample?(pkg: string): Promise<ShellResult>
  stopSample?(): Promise<SamplerReport | null>
  clearAppData(pkg: string): Promise<ShellResult>
  close?(): Promise<ShellResult>
}

export type RelayPortPair = {
  readonly devicePort: number
  readonly hostPort: number
}

/** Default lab relays for Fire TV sticks, which refuse `adb reverse` over
 * Wi-Fi: 5182 (lab stub server) and 5181 (local clip server). */
export const FIRE_TV_DEFAULT_RELAYS: readonly RelayPortPair[] = [
  { devicePort: 5182, hostPort: 5182 },
  { devicePort: 5181, hostPort: 5181 },
]

export type SuiteRequestOptions = {
  readonly device: string
  readonly requester: string
  readonly purpose: string
  readonly baseApkPath: string
  readonly candidateApkPath: string
  /** `devq` needs the build under test named when two APKs go along. */
  readonly candidateSha256?: string
  readonly baseId: string
  readonly candidateId: string
  readonly clipUrl: string
  readonly ticket?: string
  readonly flows?: readonly DeviceFlow[]
  readonly minLinkMBps?: number
  readonly minutes?: number
  /** Where the script stops by itself; `minutes` is only an estimate. */
  readonly maxMinutes?: number
  readonly relayPorts?: readonly RelayPortPair[]
  readonly onlyThisDevice?: boolean
  readonly urgency?: DevqUrgency
}

export type DevqUrgency = 'normal' | 'idle'

export type DevqSuiteRequest = {
  readonly format: 1
  readonly emulation: false
  readonly suite: true
  readonly device: string
  readonly only_this_device: boolean
  readonly ticket?: string
  readonly build?: { readonly apk_sha256: string }
  readonly requester: string
  readonly purpose: string
  readonly setup: string
  readonly apps: readonly [string]
  readonly script: string
  readonly measure: readonly string[]
  readonly minutes: number
  readonly min_mb_per_s: number
  readonly quiet: true
  readonly urgency: DevqUrgency
}

/** Build a `devq submit` request JSON marked as the fixed device suite so it
 * does not count against the per-ticket free-form request limit (#5900).
 * Accepts either a concrete device id or the `"tv"` pool (#5898). */
export function buildSuiteRequest(
  options: SuiteRequestOptions,
): DevqSuiteRequest {
  const isTvPool = options.device === 'tv'
  const profile = isTvPool
    ? getDeviceProfile('firestick2')
    : getDeviceProfile(options.device)
  const requestedFlows = options.flows?.length
    ? options.flows
    : isTvPool
      ? FLOWS
      : profile.supportedFlows
  const flows = requestedFlows.filter(
    (flow) => profile.flowMetrics[flow].length > 0,
  )
  const activeFlows = flows.length > 0 ? flows : profile.supportedFlows
  const measureSet = new Set<DeviceMetric>()
  for (const flow of activeFlows) {
    for (const metric of profile.flowMetrics[flow]) {
      measureSet.add(metric)
    }
  }
  const minLink = options.minLinkMBps ?? 5
  const scriptDevice = isTvPool ? '$DEVQ_DEVICE' : profile.id
  const defaultRelays =
    isTvPool || profile.id === 'firestick' || profile.id === 'firestick2'
      ? FIRE_TV_DEFAULT_RELAYS
      : []
  const relayPorts = options.relayPorts ?? defaultRelays
  const relayArg =
    relayPorts.length > 0
      ? [
          `--relay ${relayPorts.map((r) => `${r.devicePort}:${r.hostPort}`).join(',')}`,
        ]
      : []
  const scriptParts = [
    'scripts/device-suite/run.ts',
    `--device ${scriptDevice}`,
    `--base-apk ${options.baseApkPath}`,
    `--candidate-apk ${options.candidateApkPath}`,
    `--base-id ${options.baseId}`,
    `--candidate-id ${options.candidateId}`,
    `--clip-url ${options.clipUrl}`,
    `--min-link-mbps ${minLink}`,
    `--flows ${activeFlows.join(',')}`,
    ...relayArg,
    ...(options.maxMinutes === undefined
      ? []
      : [`--max-minutes ${options.maxMinutes}`]),
  ]
  return {
    format: 1,
    emulation: false,
    suite: true,
    device: isTvPool ? 'tv' : profile.id,
    only_this_device: options.onlyThisDevice ?? !isTvPool,
    ...(options.ticket ? { ticket: options.ticket } : {}),
    ...(options.candidateSha256
      ? { build: { apk_sha256: options.candidateSha256 } }
      : {}),
    requester: options.requester,
    purpose: options.purpose,
    setup: isTvPool
      ? 'finder lab, fixed suite, local clips (any available TV)'
      : profile.playerOnly
        ? 'finder lab, fixed suite, local clips, player-only (no screen capture)'
        : 'finder lab, fixed suite, local clips',
    apps: [LAB_PACKAGE],
    script: scriptParts.join(' '),
    measure: [...measureSet],
    minutes: options.minutes ?? 15,
    min_mb_per_s: minLink,
    quiet: true,
    urgency: options.urgency ?? 'normal',
  }
}

/** Runs a command without a window. A nonzero exit is an answer, not an error. */
export async function runCommand(
  file: string,
  args: readonly string[],
  env?: NodeJS.ProcessEnv,
): Promise<ShellResult> {
  try {
    const { stdout, stderr } = await execFileAsync(file, [...args], {
      encoding: 'utf8',
      windowsHide: true,
      ...(env === undefined ? {} : { env }),
      maxBuffer: 16 * 1024 * 1024,
    })
    return {
      exitCode: 0,
      stdout: stdout.replaceAll('\r\n', '\n'),
      stderr: stderr.replaceAll('\r\n', '\n'),
    }
  } catch (error) {
    const err = error as {
      code?: number | string
      stdout?: string
      stderr?: string
      message?: string
    }
    const exitCode = typeof err.code === 'number' ? err.code : 1
    return {
      exitCode,
      stdout: (err.stdout ?? '').replaceAll('\r\n', '\n'),
      stderr: (err.stderr ?? err.message ?? '').replaceAll('\r\n', '\n'),
    }
  }
}

function parseReason(output: string, fallback: string): string {
  const trimmed = output.trim()
  if (!trimmed) return fallback
  try {
    const parsed = JSON.parse(trimmed) as { reason?: unknown }
    if (typeof parsed.reason === 'string' && parsed.reason.trim()) {
      return parsed.reason.trim()
    }
  } catch {
    // Plain text output from `devq`.
  }
  return trimmed.split('\n')[0] ?? fallback
}

function parseSamplerOutput(output: string): SamplerReport | null {
  const trimmed = output.trim()
  if (!trimmed) return null
  try {
    const parsed = JSON.parse(trimmed) as {
      frames?: unknown
      late_frames?: unknown
      relay_bytes?: unknown
    }
    if (typeof parsed.frames !== 'number') return null
    return {
      frames: parsed.frames,
      ...(typeof parsed.late_frames === 'number'
        ? { lateFrames: parsed.late_frames }
        : {}),
      ...(typeof parsed.relay_bytes === 'number'
        ? { relayBytes: parsed.relay_bytes }
        : {}),
    }
  } catch {
    // Non-JSON sampler output lines (for example plain status text) carry no
    // structured frame report, so ignore them and report null.
    return null
  }
}

export type DevqSessionOptions = {
  readonly device: string
  readonly requestId?: number
  readonly devqBin?: string
  readonly runCommand?: CommandRunner
}

/** Create a live `DeviceSession` backed by the `devq` CLI. */
export function createDevqSession(options: DevqSessionOptions): DeviceSession {
  const bin = options.devqBin ?? 'devq'
  const run = options.runCommand ?? runCommand
  const { device, requestId } = options
  const reversedPorts = new Set<number>()

  const removeRelays = async (): Promise<ShellResult> => {
    let last: ShellResult = { exitCode: 0, stdout: '', stderr: '' }
    for (const devicePort of reversedPorts) {
      const res = await run(bin, [
        'session',
        'exec',
        device,
        '--',
        'adb',
        'reverse',
        '--remove',
        `tcp:${devicePort}`,
      ])
      if (res.exitCode === DEVQ_EXIT.OK) reversedPorts.delete(devicePort)
      else last = res
    }
    return last
  }

  const beginOrEnd = async (
    action: 'begin' | 'end',
  ): Promise<BeginEndResult> => {
    if (requestId === undefined) return { ok: true }
    const res = await run(bin, ['session', action, String(requestId)])
    if (res.exitCode === DEVQ_EXIT.OK) return { ok: true }
    const reason = parseReason(res.stdout || res.stderr, `${action}_failed`)
    if (res.exitCode === DEVQ_EXIT.HUMAN_IN_USE) {
      return { ok: false, cause: 'human', reason }
    }
    if (res.exitCode === DEVQ_EXIT.SPOILED) {
      return { ok: false, cause: 'spoiled', reason }
    }
    return { ok: false, cause: 'error', reason }
  }

  return {
    device,
    requestId,
    async checkInUse(): Promise<HumanUseCheck> {
      const res = await run(bin, ['in-use', device])
      if (res.exitCode === DEVQ_EXIT.OK) return { state: 'free' }
      const reason = parseReason(res.stdout || res.stderr, 'device_unavailable')
      if (res.exitCode === DEVQ_EXIT.HUMAN_IN_USE) {
        return { state: 'human', reason }
      }
      if (res.exitCode === DEVQ_EXIT.BUSY) {
        return { state: 'busy', reason }
      }
      return { state: 'unreachable', reason }
    },
    async shell(command: string): Promise<ShellResult> {
      return run(bin, [
        'session',
        'exec',
        device,
        '--',
        'adb',
        'shell',
        command,
      ])
    },
    async installApk(apkPath: string): Promise<ShellResult> {
      return run(bin, [
        'session',
        'exec',
        device,
        '--',
        'adb',
        'install',
        '--user',
        '0',
        '-r',
        apkPath,
      ])
    },
    async open(): Promise<ShellResult> {
      if (requestId === undefined) {
        return { exitCode: 0, stdout: '', stderr: '' }
      }
      return run(bin, [
        'session',
        'open',
        String(requestId),
        '--app',
        LAB_PACKAGE,
      ])
    },
    async relay(devicePort: number, hostPort: number): Promise<ShellResult> {
      const relayRes = await run(bin, [
        'session',
        'relay',
        device,
        String(devicePort),
        String(hostPort),
      ])
      if (relayRes.exitCode === DEVQ_EXIT.OK) return relayRes

      const reverseRes = await run(bin, [
        'session',
        'exec',
        device,
        '--',
        'adb',
        'reverse',
        `tcp:${devicePort}`,
        `tcp:${hostPort}`,
      ])
      if (reverseRes.exitCode === DEVQ_EXIT.OK) {
        reversedPorts.add(devicePort)
        return reverseRes
      }

      const relayReason = parseReason(
        relayRes.stderr || relayRes.stdout,
        `exit ${relayRes.exitCode}`,
      )
      const reverseReason = parseReason(
        reverseRes.stderr || reverseRes.stdout,
        `exit ${reverseRes.exitCode}`,
      )
      throw new Error(
        `Failed to relay port ${devicePort} to host ${hostPort} on ${device}: devq session relay failed (${relayReason}); adb reverse fallback failed (${reverseReason})`,
      )
    },
    async recordDid(
      what: string,
      didOptions?: { readonly undo?: string; readonly persist?: boolean },
    ): Promise<ShellResult> {
      const args = ['session', 'did', device, what]
      if (didOptions?.persist) args.push('--persist')
      else if (didOptions?.undo) args.push('--undo', didOptions.undo)
      return run(bin, args)
    },
    begin: () => beginOrEnd('begin'),
    end: () => beginOrEnd('end'),
    async startSample(pkg: string): Promise<ShellResult> {
      return run(bin, ['session', 'sample', device, pkg])
    },
    async stopSample(): Promise<SamplerReport | null> {
      const res = await run(bin, ['session', 'sample', device, '--stop'])
      if (res.exitCode !== 0) return null
      return parseSamplerOutput(res.stdout)
    },
    async clearAppData(pkg: string): Promise<ShellResult> {
      return run(bin, ['session', 'clear', device, pkg])
    },
    removeRelays,
    async close(): Promise<ShellResult> {
      await removeRelays()
      return run(bin, ['session', 'close', device])
    },
  }
}
