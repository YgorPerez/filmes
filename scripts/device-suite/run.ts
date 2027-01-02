#!/usr/bin/env node
// CLI entrypoint for running the fixed multi-device suite inside a `devq`
// keeper session (#5894, #5896):
//
//   node scripts/device-suite/run.ts \
//     --device firestick2|firestick|redmi|tcl \
//     --request-id 7 \
//     --base-apk base.apk --base-id finder-1.4.0 \
//     --candidate-apk candidate.apk --candidate-id finder-1.4.1 \
//     --clip-url http://192.168.1.10:5181/clip.mp4 \
//     [--min-link-mbps 5] [--flows app_start,navigation,...] \
//     [--controls] [--manage-session] [--relay 5182:5182,5181:5181] \
//     [--noise-profile calibration.json] [--max-minutes 15] [--out report.json]
//
// Or print a marked fixed-suite `devq` request JSON (#5900):
//
//   node scripts/device-suite/run.ts --print-request \
//     --device redmi --base-apk base.apk --candidate-apk candidate.apk \
//     --base-id finder-1.4.0 --candidate-id finder-1.4.1 \
//     --clip-url http://192.168.1.10:5181/clip.mp4 [--ticket filmes#5896]

import { failureKind } from './failure-kind.ts'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { labServer } from './lab-server.ts'
import { inspectLabApk } from '../lab-apk-check.ts'
import {
  getDeviceProfile,
  isDeviceId,
  type DeviceId,
  type DeviceNoiseCalibration,
} from './devices.ts'
import { buildSuiteRequest, createDevqSession } from './devq.ts'
import {
  createDeviceMediaProbe,
  type MediaProbe,
  type MediaProbeOutcome,
} from './preflight.ts'
import { runDeviceSuite, type SuiteRunReport } from './runner.ts'
import {
  FLOWS,
  METRIC_UNITS,
  type BuildRef,
  type DeviceFlow,
  type DeviceMetric,
} from './schema.ts'

export type CliArgs = {
  readonly freshFixture: boolean
  readonly printRequest: boolean
  readonly device: DeviceId
  readonly requestId?: number
  readonly baseApkPath: string
  readonly candidateApkPath: string
  readonly base: BuildRef
  readonly candidate: BuildRef
  readonly clipUrl: string
  readonly flows: readonly DeviceFlow[]
  readonly includeControls: boolean
  readonly minLinkMBps: number
  readonly minStorageMiB: number
  readonly manageSession: boolean
  readonly relayPorts: readonly {
    readonly devicePort: number
    readonly hostPort: number
  }[]
  readonly noiseProfilePath?: string
  readonly outPath?: string
  readonly ticket?: string
  readonly requester: string
  readonly purpose: string
  readonly minutes: number
  readonly maxMinutes?: number
}

const FLOW_SET = new Set<string>(FLOWS)

function parsePortPairs(
  raw: string,
): { readonly devicePort: number; readonly hostPort: number }[] {
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [devStr, hostStr] = entry.split(':')
      const devicePort = Number.parseInt(devStr ?? '', 10)
      const hostPort = Number.parseInt(hostStr ?? devStr ?? '', 10)
      if (
        !Number.isInteger(devicePort) ||
        !Number.isInteger(hostPort) ||
        devicePort < 1 ||
        devicePort > 65_535 ||
        hostPort < 1 ||
        hostPort > 65_535
      ) {
        throw new Error(`Invalid relay port pair: ${entry}`)
      }
      return { devicePort, hostPort }
    })
}

/** Parse CLI arguments into validated suite options. */
export function parseCliArgs(argv: readonly string[]): CliArgs {
  const values = new Map<string, string>()
  const flags = new Set<string>()
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (!arg.startsWith('--')) continue
    const eq = arg.indexOf('=')
    if (eq > 0) {
      values.set(arg.slice(2, eq), arg.slice(eq + 1))
      continue
    }
    const key = arg.slice(2)
    if (
      key === 'fresh-fixture' ||
      key === 'controls' ||
      key === 'manage-session' ||
      key === 'print-request'
    ) {
      flags.add(key)
      continue
    }
    const next = argv[i + 1]
    if (next === undefined || next.startsWith('--')) {
      throw new Error(`Missing value for --${key}`)
    }
    values.set(key, next)
    i++
  }

  const flowsRaw = values.get('flows')
  let parsedFlows: readonly DeviceFlow[] | undefined
  if (flowsRaw) {
    const list = flowsRaw
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
    for (const item of list) {
      if (!FLOW_SET.has(item)) {
        throw new Error(
          `Unknown flow "${item}". Expected one of: ${FLOWS.join(', ')}`,
        )
      }
    }
    parsedFlows = list as DeviceFlow[]
  }

  const deviceRaw = values.get('device') ?? ''
  const baseApkPath = values.get('base-apk') ?? ''
  const candidateApkPath = values.get('candidate-apk') ?? ''
  const baseId = values.get('base-id') ?? ''
  const candidateId = values.get('candidate-id') ?? ''
  const clipUrl = values.get('clip-url') ?? ''

  const missing = [
    !deviceRaw && '--device',
    !baseApkPath && '--base-apk',
    !candidateApkPath && '--candidate-apk',
    !baseId && '--base-id',
    !candidateId && '--candidate-id',
    !clipUrl && '--clip-url',
  ].filter(Boolean)
  if (missing.length > 0) {
    throw new Error(`Missing required option(s): ${missing.join(', ')}`)
  }

  const profile = getDeviceProfile(deviceRaw)
  const flows = parsedFlows ?? profile.supportedFlows

  const requestIdRaw = values.get('request-id')
  const requestId = requestIdRaw ? Number.parseInt(requestIdRaw, 10) : undefined
  if (requestIdRaw && (!Number.isInteger(requestId) || requestId! <= 0)) {
    throw new Error(`Invalid --request-id: ${requestIdRaw}`)
  }

  const minLinkMBps = Number.parseFloat(values.get('min-link-mbps') ?? '5')
  const minStorageMiB = Number.parseFloat(
    values.get('min-storage-mib') ?? '256',
  )
  const minutes = Number.parseInt(values.get('minutes') ?? '15', 10)
  if (!Number.isFinite(minLinkMBps) || minLinkMBps <= 0) {
    throw new Error('Invalid --min-link-mbps')
  }
  if (!Number.isFinite(minStorageMiB) || minStorageMiB <= 0) {
    throw new Error('Invalid --min-storage-mib')
  }
  const maxMinutesRaw = values.get('max-minutes')
  const maxMinutes = Number(maxMinutesRaw)
  if (
    maxMinutesRaw !== undefined &&
    (!Number.isFinite(maxMinutes) || maxMinutes <= 0)
  ) {
    throw new Error('Invalid --max-minutes')
  }

  const base: BuildRef = {
    id: baseId,
    ...(values.get('base-version')
      ? { version: values.get('base-version') }
      : {}),
    ...(values.get('base-commit') ? { commit: values.get('base-commit') } : {}),
  }
  const candidate: BuildRef = {
    id: candidateId,
    ...(values.get('candidate-version')
      ? { version: values.get('candidate-version') }
      : {}),
    ...(values.get('candidate-commit')
      ? { commit: values.get('candidate-commit') }
      : {}),
  }

  return {
    freshFixture: flags.has('fresh-fixture'),
    printRequest: flags.has('print-request'),
    device: profile.id,
    ...(requestId !== undefined ? { requestId } : {}),
    baseApkPath,
    candidateApkPath,
    base,
    candidate,
    clipUrl,
    flows,
    includeControls: flags.has('controls'),
    minLinkMBps,
    minStorageMiB,
    manageSession: flags.has('manage-session'),
    relayPorts: values.get('relay') ? parsePortPairs(values.get('relay')!) : [],
    ...(values.get('noise-profile')
      ? { noiseProfilePath: values.get('noise-profile') }
      : {}),
    ...(values.get('out') ? { outPath: values.get('out') } : {}),
    ...(values.get('ticket') ? { ticket: values.get('ticket') } : {}),
    requester: values.get('requester') ?? 'filmes, fixed device suite',
    purpose:
      values.get('purpose') ??
      `fixed device suite paired comparison on ${profile.id}`,
    minutes: Number.isInteger(minutes) && minutes > 0 ? minutes : 15,
    ...(maxMinutesRaw !== undefined ? { maxMinutes } : {}),
  }
}

/** Load and validate a measured noise calibration JSON file (#5895, #5896). */
export function loadNoiseCalibration(filePath: string): DeviceNoiseCalibration {
  const raw = JSON.parse(readFileSync(resolve(filePath), 'utf8')) as unknown
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('Noise calibration file must be a JSON object')
  }
  const record = raw as Record<string, unknown>
  const status = record['status']
  if (status !== 'calibrated' && status !== 'uncalibrated') {
    throw new Error(
      'Noise calibration status must be "calibrated" or "uncalibrated"',
    )
  }
  const rawFloors = record['floors']
  if (
    typeof rawFloors !== 'object' ||
    rawFloors === null ||
    Array.isArray(rawFloors)
  ) {
    throw new Error('Noise calibration floors must be an object')
  }
  const floors: Partial<Record<DeviceMetric, number>> = {}
  for (const [metric, value] of Object.entries(
    rawFloors as Record<string, unknown>,
  )) {
    if (!(metric in METRIC_UNITS)) {
      throw new Error(`Noise calibration contains unknown metric "${metric}"`)
    }
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      throw new Error(
        `Noise calibration floor for "${metric}" must be a non-negative finite number`,
      )
    }
    floors[metric as DeviceMetric] = value
  }
  const deviceId = record['deviceId']
  const model = record['model']
  const identity =
    typeof deviceId === 'string' &&
    isDeviceId(deviceId) &&
    typeof model === 'string' &&
    model.trim() &&
    model.trim().toLowerCase() !== 'unknown'
      ? { deviceId, model: model.trim() }
      : undefined
  if (status === 'calibrated' && !identity)
    throw new Error('Missing calibration identity')
  return {
    status,
    ...identity,
    floors,
    ...(typeof record['calibratedAt'] === 'string'
      ? { calibratedAt: record['calibratedAt'] }
      : {}),
    note:
      typeof record['note'] === 'string' && record['note'].trim()
        ? record['note'].trim()
        : 'Loaded from noise calibration profile',
  }
}

/** Map a suite report to a CLI exit code. An uncalibrated device (`gating:
 * false`) never fails a gate with exit code 1. */
export function resolveCliExitCode(
  report: Pick<SuiteRunReport, 'gating' | 'overallVerdict'> & {
    readonly preflight: { readonly ok: boolean }
  },
): 0 | 1 | 2 {
  if (!report.preflight.ok) return 2
  if (!report.gating) return 0
  if (report.overallVerdict === 'passed') return 0
  if (report.overallVerdict === 'regressed') return 1
  return 2
}

export type HttpMediaProbeOptions = {
  readonly fetch?: typeof fetch
  readonly maxProbeBytes?: number
  readonly timeoutMs?: number
}

/** Measure local network clip reachability and throughput in MB/s via HTTP. */
export function createHttpMediaProbe(
  options: HttpMediaProbeOptions = {},
): MediaProbe {
  const maxProbeBytes = options.maxProbeBytes ?? 4 * 1024 * 1024
  const timeoutMs = options.timeoutMs ?? 10_000

  return async (clipUrl: string): Promise<MediaProbeOutcome> => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    const startedAt = performance.now()
    try {
      const response = await (options.fetch ?? fetch)(clipUrl, {
        headers: { range: `bytes=0-${maxProbeBytes - 1}` },
        signal: controller.signal,
      })
      if (!response.ok || !response.body) {
        return {
          reachable: false,
          speedMBps: null,
          error: `HTTP ${response.status}`,
        }
      }
      const reader = response.body.getReader()
      let bytesRead = 0
      try {
        while (bytesRead < maxProbeBytes) {
          const { done, value } = await reader.read()
          if (done) break
          bytesRead += value.byteLength
        }
      } finally {
        // Ignore stream-cancel errors once the probe byte budget has been read
        // (e.g. if the server already closed the connection).
        await reader.cancel().catch(() => undefined)
      }
      const elapsedMs = Math.max(1, performance.now() - startedAt)
      const speedMBps =
        Math.round((bytesRead / (1024 * 1024) / (elapsedMs / 1000)) * 100) / 100
      return {
        reachable: true,
        speedMBps,
        bytesRead,
        durationMs: Math.round(elapsedMs),
      }
    } catch (error) {
      return {
        reachable: false,
        speedMBps: null,
        error: failureKind(error),
      }
    } finally {
      clearTimeout(timer)
    }
  }
}

if (import.meta.main) {
  try {
    const args = parseCliArgs(process.argv.slice(2))
    if (args.printRequest) {
      const req = buildSuiteRequest({
        device: args.device,
        requester: args.requester,
        purpose: args.purpose,
        baseApkPath: basename(args.baseApkPath),
        candidateApkPath: basename(args.candidateApkPath),
        ...(existsSync(args.candidateApkPath)
          ? {
              candidateSha256: createHash('sha256')
                .update(readFileSync(args.candidateApkPath))
                .digest('hex'),
            }
          : {}),
        baseId: args.base.id,
        candidateId: args.candidate.id,
        clipUrl: args.clipUrl,
        ...(args.ticket ? { ticket: args.ticket } : {}),
        flows: args.flows,
        minLinkMBps: args.minLinkMBps,
        minutes: args.minutes,
        ...(args.relayPorts.length > 0 ? { relayPorts: args.relayPorts } : {}),
        ...(args.maxMinutes !== undefined
          ? { maxMinutes: args.maxMinutes }
          : {}),
      })
      console.log(JSON.stringify(req, null, 2))
      process.exitCode = 0
    } else {
      const abort = new AbortController()
      process.once('SIGINT', () => abort.abort())
      process.once('SIGTERM', () => abort.abort())

      const session = createDevqSession({
        device: args.device,
        ...(args.requestId !== undefined ? { requestId: args.requestId } : {}),
      })
      const noiseCalibration = args.noiseProfilePath
        ? loadNoiseCalibration(args.noiseProfilePath)
        : undefined
      const fixture = args.freshFixture ? labServer() : undefined
      try {
        await fixture?.start()
        // The preflight clip probe has not played anything in the Casa.
        let first = true
        const report = await runDeviceSuite({
          resetFixture: async () => {
            if (!first) await fixture?.start()
            first = false
          },
          session,
          ...(noiseCalibration ? { noiseCalibration } : {}),
          apkInspector: async (filePath) => inspectLabApk(filePath),
          mediaProbe: createDeviceMediaProbe(session, {
            fallback: createHttpMediaProbe(),
          }),
          baseApkPath: resolve(args.baseApkPath),
          candidateApkPath: resolve(args.candidateApkPath),
          builds: { base: args.base, candidate: args.candidate },
          clipUrl: args.clipUrl,
          flows: args.flows,
          includeControls: args.includeControls,
          minLinkMBps: args.minLinkMBps,
          minStorageMiB: args.minStorageMiB,
          manageSession: args.manageSession,
          relayPorts: args.relayPorts,
          ...(args.maxMinutes !== undefined
            ? { maxMinutes: args.maxMinutes }
            : {}),
          signal: abort.signal,
          onMissed: (flow) => {
            console.error(`device-suite: ${flow} missed`)
          },
        })

        const json = JSON.stringify(report, null, 2)
        if (args.outPath) writeFileSync(resolve(args.outPath), `${json}\n`)
        console.log(json)
        process.exitCode = resolveCliExitCode(report)
      } finally {
        await fixture?.stop()
      }
    }
  } catch (error) {
    const message = failureKind(error)
    console.error(`device-suite: ${message}`)
    process.exitCode = 2
  }
}
