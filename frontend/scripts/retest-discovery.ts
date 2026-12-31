import type { Request, Response } from '@playwright/test'

// Only aggregate fields and ordinal evaluation counts leave the browser.
const fields = [
  'omittedProviders',
  'inspections',
  'inspected',
  'listed',
  'listMs',
  'listWaitMs',
  'resolveMs',
  'inventoryMs',
  'openMs',
  'empty',
  'failed',
  'mapped',
  'conflicts',
  'rejected',
  'tried',
  'uncertain',
  'inventory',
  'opened',
  'exhausted',
]

function parse(raw: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(raw)
    if (value && typeof value === 'object' && !Array.isArray(value))
      return value as Record<string, unknown>
  } catch {
    // The gap records invalid JSON. Parser messages can contain private input.
  }
  return undefined
}

const reasons = [
  'unreachable',
  'cap',
  'link',
  'blocked',
  'expected',
  'manual',
  'failedFile',
  'position',
  'ineligible',
  'recording',
  'unplayable',
  'audio',
  'resolution',
  'passed',
  'quality',
  'lastHeight',
  'attempted',
  'missedInspection',
  'nativeUhd',
  'unknownUhd',
  'upscaledUhd',
  'wrongLanguage',
] as const

function bounded(value: unknown, max: number): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= max
  )
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

/** The counts of `row` under `names`, or none when one is out of bounds. */
function countsOf(
  row: Record<string, unknown>,
  names: readonly string[],
  maxOf: (name: string) => number,
) {
  const kept: Record<string, number> = {}
  for (const name of names) {
    const value = row[name]
    if (value === undefined) continue
    if (!bounded(value, maxOf(name))) return undefined
    kept[name] = value
  }
  return kept
}

const ordinal = (value: unknown) =>
  bounded(value, 32) && value ? value : undefined

function evaluation(row: Record<string, unknown>) {
  const { variant, evaluation: counts } = row
  if (!record(counts)) return undefined
  const slot = ordinal(row.slot)
  const round = ordinal(counts.round)
  const admitted = countsOf(
    row,
    ['admitted', 'eligible', 'selected'],
    () => 256,
  )
  const rejected = countsOf(counts, [...reasons, 'asked'], (name) =>
    name === 'asked' ? 1 : 256,
  )
  if (!slot || !round || !admitted || !rejected) return undefined
  if (variant !== 'canonical' && variant !== 'mapped') return undefined
  return { slot, variant, round, ...admitted, ...rejected }
}

/** The counters of an answer's header, and whether one was out of bounds. */
function countersOf(data?: Record<string, unknown>) {
  const counters: Record<string, number> = {}
  let invalid = false
  for (const field of fields) {
    const value = data?.[field]
    const max = field.endsWith('Ms') ? 86_400_000 : 1_000_000
    if (typeof value === 'number' && value >= 0 && value <= max)
      counters[field] = Math.round(value)
    else if (value !== undefined) invalid = true
  }
  return { counters, invalid }
}

/** The evaluations of an answer's header, and whether one was not valid. */
function evaluationsOf(providers: unknown) {
  const listed: unknown[] = Array.isArray(providers) ? providers : []
  const rows = listed
    .slice(0, 32)
    .filter(record)
    .filter((row) => row.evaluation !== undefined)
    .map(evaluation)
  const evaluations = rows.filter((row) => row !== undefined)
  return {
    evaluations,
    invalid: listed.length > 32 || evaluations.length < rows.length,
  }
}

/** What the header of a discovery says. */
function readHeader(raw: string): Partial<Attempt> {
  const data = parse(raw)
  const { counters, invalid } = countersOf(data)
  const found = evaluationsOf(data?.providers)
  const { length } = found.evaluations
  const isEmpty = !length && !Object.keys(counters).length
  return {
    counters,
    ...(length && { evaluations: found.evaluations }),
    gap: invalid || found.invalid || isEmpty ? 'invalid-header' : null,
  }
}

type Attempt = {
  step: boolean
  list: boolean
  status: number | null
  durationMs: number | null
  state: 'pending' | 'finished' | 'failed'
  counters: Record<string, number>
  evaluations?: NonNullable<ReturnType<typeof evaluation>>[]
  gap: string | null
}

type Listen = {
  (event: 'request', listener: (req: Request) => void): void
  (event: 'requestfinished', listener: (req: Request) => void): void
  (event: 'requestfailed', listener: (req: Request) => void): void
  (event: 'response', listener: (response: Response) => void): void
}

function attemptOf(req: Request): Attempt {
  const body = parse(req.postData() ?? '')
  return {
    step: body?.step === true,
    list: body?.list === true,
    status: null,
    durationMs: null,
    state: 'pending',
    counters: {},
    gap: 'no-response',
  }
}

export function attach(page: { on: Listen; off: Listen }) {
  const seen = new WeakSet<Request>()
  const attempts = new Map<Request, Attempt>()
  function start(req: Request) {
    if (req.method() !== 'POST' || seen.has(req)) return
    const path = new URL(req.url()).pathname
    if (path !== '/api/tv/resolver' && path !== '/api/casa/resolver') return
    seen.add(req)
    attempts.set(req, attemptOf(req))
  }
  function receive(response: Response) {
    const attempt = attempts.get(response.request())
    if (!attempt || attempt.status !== null) return
    attempt.status = response.status()
    const raw = response.headers()['finder-discovery']
    if (raw === undefined) {
      attempt.gap = 'missing-header'
      return
    }
    Object.assign(attempt, readHeader(raw))
  }
  function end(req: Request, state: 'finished' | 'failed') {
    const attempt = attempts.get(req)
    if (!attempt || attempt.state !== 'pending') return
    attempt.state = state
    const { responseEnd } = req.timing()
    attempt.durationMs = responseEnd >= 0 ? responseEnd : null
    if (state === 'failed' && attempt.status === null)
      attempt.gap = 'request-failed'
  }
  const finish = (req: Request) => end(req, 'finished')
  const fail = (req: Request) => end(req, 'failed')
  page.on('request', start)
  page.on('response', receive)
  page.on('requestfinished', finish)
  page.on('requestfailed', fail)
  return {
    begin() {
      attempts.clear()
    },
    summary() {
      const rows = structuredClone([...attempts.values()])
      return {
        attempts: rows,
        gap: rows.length
          ? (rows.find((row) => row.gap)?.gap ?? null)
          : 'no-request',
      }
    },
    detach() {
      page.off('request', start)
      page.off('response', receive)
      page.off('requestfinished', finish)
      page.off('requestfailed', fail)
    },
  }
}
