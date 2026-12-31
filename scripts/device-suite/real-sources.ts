// A few starts with real sources, after the fixed suite of the day (#5891,
// #5901). They only inform: nothing here reaches a verdict, an issue or a
// release. The app is the Finder already signed in on the device, in its test
// profile, and a start is known by its place in the row, never by its title.

import { failureKind } from './failure-kind.ts'
import { findForbiddenContent } from './privacy.ts'
import type { DeviceId, RunStatus, ValidationOutcome } from './schema.ts'

/** The first titles of the row that open. */
export const REAL_SOURCES_TITLES = 2
/** What the starts take of a device's 30 minutes; with less they do not run. */
export const REAL_SOURCES_MIN_REMAINING_MINUTES = 4

/** What was seen of one start that showed no picture. `null` is what nobody
 * could see, and is never taken for a success or a failure. */
export type RealSourceEvidence = {
  /** Whether the device reached the Finder server. */
  readonly connection: 'reached' | 'no_route' | 'dns' | 'timeout' | null
  /** What `/saude` said. */
  readonly server: 'ok' | 'unavailable' | null
  /** What `/api/tv/resolver` answered. */
  readonly resolver: {
    readonly status: number
    readonly noSource: boolean
  } | null
  /** What the external source answered. */
  readonly source: {
    readonly status: number | null
    readonly timedOut: boolean
    readonly bytesDelivered: boolean
  } | null
  /** How the player ended without a picture. */
  readonly player: 'error' | 'timeout' | null
}

export const REAL_SOURCE_FAILURES = [
  'network',
  'server',
  'source',
  'player',
  'unknown',
] as const
export type RealSourceFailure = (typeof REAL_SOURCE_FAILURES)[number]

/** The Finder server gave an answer, whatever the device said of the network. */
const answered = ({ server, resolver }: RealSourceEvidence) =>
  server === 'ok' || resolver !== null

const missedServer = (evidence: RealSourceEvidence) =>
  evidence.connection !== null &&
  evidence.connection !== 'reached' &&
  !answered(evidence)

const serverFailed = ({ server, resolver }: RealSourceEvidence) =>
  server === 'unavailable' ||
  (resolver !== null && !resolver.noSource && resolver.status >= 400)

function sourceFailed({ resolver, source }: RealSourceEvidence): boolean {
  if (resolver?.noSource) return true
  if (source === null) return false
  const { status, timedOut } = source
  return (
    timedOut ||
    (status !== null && (status === 403 || status === 404 || status >= 500))
  )
}

const playerFailed = ({ source, player }: RealSourceEvidence) =>
  player !== null &&
  source !== null &&
  source.bytesDelivered &&
  (source.status === 200 || source.status === 206)

/** The first link that broke, from the device to the picture. */
export function classifyRealSourceFailure(
  evidence: RealSourceEvidence | null,
): RealSourceFailure {
  if (evidence === null) return 'unknown'
  if (missedServer(evidence)) return 'network'
  if (serverFailed(evidence)) return 'server'
  if (sourceFailed(evidence)) return 'source'
  if (playerFailed(evidence)) return 'player'
  return 'unknown'
}

/** One start as the device gave it. */
type SeenStart = {
  readonly slotIndex: number
  /** From the press on play to the first picture, or `null` without one. */
  readonly firstFrameMs: number | null
  readonly evidence: RealSourceEvidence | null
}

export type RealSourceAttempt =
  | {
      readonly slotIndex: number
      readonly outcome: 'started'
      readonly firstFrameMs: number
    }
  | {
      readonly slotIndex: number
      readonly outcome: 'failed'
      readonly failure: RealSourceFailure
      readonly evidence: RealSourceEvidence | null
    }

/** Why there are no starts. A fixed list, so no text of a device gets in. */
export type RealSourcesReason =
  | 'budget_exhausted'
  | 'fixed_suite_not_completed'
  | 'no_idle_time'
  | 'no_result_in_time'
  | 'record_refused'
  | 'request_cancelled'
  | 'request_failed'
  | 'request_returned'
  | 'runner_failed'

export type NoStarts = {
  readonly status: Exclude<RunStatus, 'completed'>
  readonly reason: RealSourcesReason
}

export type RealSourcesRun = { readonly result: unknown } | NoStarts

/** Opens the titles on a device and stops within `minutes`. */
export type RealSourcesRunner = (
  device: DeviceId,
  minutes: number,
) => Promise<RealSourcesRun>

export type RealSourcesRecord = {
  readonly informative: true
  readonly device: DeviceId | null
  readonly status: RunStatus
  readonly reason: RealSourcesReason | null
  readonly attempts: readonly RealSourceAttempt[]
}

/** An object with these fields, all of them and no other. */
function hasExactly<K extends string>(
  value: unknown,
  keys: readonly K[],
): value is Record<K, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return false
  const given = Object.keys(value)
  return given.length === keys.length && keys.every((key) => key in value)
}

const oneOf = (value: unknown, allowed: readonly unknown[]) =>
  allowed.includes(value)

const isStatus = (value: unknown) =>
  Number.isInteger(value) && Number(value) >= 100 && Number(value) <= 599

const isResolver = (value: unknown) =>
  value === null ||
  (hasExactly(value, ['status', 'noSource']) &&
    isStatus(value.status) &&
    typeof value.noSource === 'boolean')

const isSource = (value: unknown) =>
  value === null ||
  (hasExactly(value, ['status', 'timedOut', 'bytesDelivered']) &&
    (value.status === null || isStatus(value.status)) &&
    typeof value.timedOut === 'boolean' &&
    typeof value.bytesDelivered === 'boolean')

const isEvidence = (value: unknown) =>
  value === null ||
  (hasExactly(value, [
    'connection',
    'server',
    'resolver',
    'source',
    'player',
  ]) &&
    oneOf(value.connection, ['reached', 'no_route', 'dns', 'timeout', null]) &&
    oneOf(value.server, ['ok', 'unavailable', null]) &&
    isResolver(value.resolver) &&
    isSource(value.source) &&
    oneOf(value.player, ['error', 'timeout', null]))

const isStart = (value: unknown, slotIndex: number): value is SeenStart =>
  hasExactly(value, ['slotIndex', 'firstFrameMs', 'evidence']) &&
  value.slotIndex === slotIndex &&
  (value.firstFrameMs === null ||
    (Number.isFinite(value.firstFrameMs) && Number(value.firstFrameMs) >= 0)) &&
  isEvidence(value.evidence)

/** The kinds of private content in a value, at any depth, never the content. */
function forbiddenIn(value: unknown): string[] {
  if (typeof value !== 'object' || value === null) return []
  return Object.entries(value).flatMap(([key, inner]) => {
    // With its key, as in `title: ...`.
    const text = typeof inner === 'string' ? `${key}: ${inner}` : key
    const found = findForbiddenContent(text)
    return [...(found === null ? [] : [found]), ...forbiddenIn(inner)]
  })
}

/** The starts in what a device sent back. Every field is a number, a boolean
 * or a word of a fixed list, so a title or an account has no place to be. */
export function readRealSourceStarts(
  value: unknown,
): ValidationOutcome<readonly RealSourceAttempt[]> {
  const forbidden = new Set(forbiddenIn(value))
  if (forbidden.size > 0)
    return { ok: false, issues: [...forbidden].map((kind) => `has a ${kind}`) }
  const starts = hasExactly(value, ['attempts']) ? value.attempts : undefined
  if (
    !Array.isArray(starts) ||
    starts.length === 0 ||
    starts.length > REAL_SOURCES_TITLES ||
    !starts.every(isStart)
  )
    return { ok: false, issues: ['not in the format'] }
  return {
    ok: true,
    value: starts.map(({ slotIndex, firstFrameMs, evidence }) =>
      firstFrameMs === null
        ? {
            slotIndex,
            outcome: 'failed',
            failure: classifyRealSourceFailure(evidence),
            evidence,
          }
        : { slotIndex, outcome: 'started', firstFrameMs },
    ),
  }
}

async function startsOf(
  run: RealSourcesRunner,
  device: DeviceId,
): Promise<NoStarts | { readonly attempts: readonly RealSourceAttempt[] }> {
  const failed = (reason: RealSourcesReason, why: string): NoStarts => {
    console.error(`device-suite daily: real sources: ${why}`)
    return { status: 'not_run', reason }
  }
  try {
    const ran = await run(device, REAL_SOURCES_MIN_REMAINING_MINUTES)
    if ('status' in ran) return ran
    const read = readRealSourceStarts(ran.result)
    return read.ok
      ? { attempts: read.value }
      : failed('record_refused', read.issues.join(', '))
  } catch (error) {
    return failed('runner_failed', failureKind(error))
  }
}

/** The starts of one device in the time its fixed suite left. It never fails:
 * what went wrong is in the record. */
export async function recordRealSources(
  run: RealSourcesRunner,
  after: {
    readonly device: DeviceId | null
    readonly suiteCompleted: boolean
    readonly minutesLeft: number
  },
): Promise<RealSourcesRecord> {
  const { device, suiteCompleted, minutesLeft } = after
  const without = ({ status, reason }: NoStarts): RealSourcesRecord => ({
    informative: true,
    device,
    status,
    reason,
    attempts: [],
  })
  if (device === null || !suiteCompleted)
    return without({ status: 'not_run', reason: 'fixed_suite_not_completed' })
  if (minutesLeft < REAL_SOURCES_MIN_REMAINING_MINUTES)
    return without({ status: 'not_run', reason: 'budget_exhausted' })
  const starts = await startsOf(run, device)
  if ('status' in starts) return without(starts)
  return {
    informative: true,
    device,
    status: 'completed',
    reason: null,
    attempts: starts.attempts,
  }
}
