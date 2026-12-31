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

function evaluation(row: Record<string, unknown>) {
  const { slot, variant, evaluation: counts } = row
  if (
    !record(counts) ||
    !bounded(slot, 32) ||
    !slot ||
    (variant !== 'canonical' && variant !== 'mapped') ||
    !bounded(counts.round, 32) ||
    !counts.round
  )
    return undefined
  const kept: Record<string, number> = {}
  for (const field of ['admitted', 'eligible', 'selected']) {
    const value = row[field]
    if (value === undefined) continue
    if (!bounded(value, 256)) return undefined
    kept[field] = value
  }
  for (const field of [...reasons, 'asked']) {
    const value = counts[field]
    if (value === undefined) continue
    if (!bounded(value, field === 'asked' ? 1 : 256)) return undefined
    kept[field] = value
  }
  return { slot, variant, round: counts.round, ...kept }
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

export function attach(page: { on: Listen; off: Listen }) {
  const seen = new WeakSet<Request>()
  const attempts = new Map<Request, Attempt>()
  function start(req: Request) {
    if (req.method() !== 'POST' || seen.has(req)) return
    const path = new URL(req.url()).pathname
    if (path !== '/api/tv/resolver' && path !== '/api/casa/resolver') return
    seen.add(req)
    const body = parse(req.postData() ?? '')
    attempts.set(req, {
      step: body?.step === true,
      list: body?.list === true,
      status: null,
      durationMs: null,
      state: 'pending',
      counters: {},
      gap: 'no-response',
    })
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
    const data = parse(raw)
    let invalid = false
    for (const field of fields) {
      const value = data?.[field]
      const max = field.endsWith('Ms') ? 86_400_000 : 1_000_000
      if (typeof value === 'number' && value >= 0 && value <= max) {
        attempt.counters[field] = Math.round(value)
      } else if (value !== undefined) invalid = true
    }
    if (Array.isArray(data?.providers)) {
      if (data.providers.length > 32) invalid = true
      for (const row of data.providers.slice(0, 32)) {
        if (!record(row) || row.evaluation === undefined) continue
        const kept = evaluation(row)
        if (kept) (attempt.evaluations ??= []).push(kept)
        else invalid = true
      }
    }
    attempt.gap =
      invalid || (!attempt.evaluations && !Object.keys(attempt.counters).length)
        ? 'invalid-header'
        : null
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
