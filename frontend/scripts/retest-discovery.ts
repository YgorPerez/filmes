import type { Request, Response } from '@playwright/test'

// Mirror the aggregate fields of discoveryOf. Provider rows stay in the browser.
const fields = [
  'omittedProviders',
  'inspections',
  'inspected',
  'listed',
  'listMs',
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

type Attempt = {
  step: boolean
  list: boolean
  status: number | null
  durationMs: number | null
  state: 'pending' | 'finished' | 'failed'
  counters: Record<string, number>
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
    attempt.gap =
      invalid || !Object.keys(attempt.counters).length ? 'invalid-header' : null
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
