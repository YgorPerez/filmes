import assert from 'node:assert/strict'
import {
  replayWorkEvents,
  type WorkEvent,
  type WorkExport,
} from './work-events.ts'
import { readFileSync } from 'node:fs'

type Ticket = {
  issue: number
  target: string | null
  liveAt: string | null
  createdAt: string
  seconds: { lead: number | null; ci?: number | null }
}
type Window = { version: number; from: string; to: string; tickets: Ticket[] }
type Observation = {
  issue: number
  client: string
  size: string
  feature?: number
  runnerCents?: number
  agentCents?: number
  failures?: number
  reversals?: number
  observedThrough?: string
  reworkAt?: string[]
}
type Feature = {
  id: number
  acceptedAt: string | null
  client?: string
  size?: string
  target?: string
}
type Input = {
  baseline: Window
  followUp: Window
  observations: Observation[]
  features: Feature[]
  work: WorkExport[]
}

function measuredNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0
}

function distribution(values: (number | null)[]) {
  const sorted = values.filter(measuredNumber).sort((a, b) => a - b)
  const n = sorted.length
  return {
    n,
    missing: values.length - n,
    p50: sorted[Math.ceil(n / 2) - 1] ?? null,
    p90: sorted[Math.ceil(n * 0.9) - 1] ?? null,
  }
}

const week = 7 * 86400000
function bounds({ from, to }: Window) {
  const local = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    dateStyle: 'short',
    timeStyle: 'short',
  })
  return {
    from,
    to,
    brt: [from, to].map((t) => local.format(new Date(t))),
    complete: Date.parse(to) - Date.parse(from) === week,
  }
}

function totals(values: (number | undefined | null)[]) {
  const known = values.filter(measuredNumber)
  const measured = known.length ? known.reduce((a, b) => a + b, 0) : null
  const missing = values.length - known.length
  return { measured, missing, total: missing ? null : measured }
}

function waits(history: WorkEvent[], ticket: Ticket, to: string) {
  const events = history.filter((e) => e.at >= ticket.createdAt && e.at < to)
  let seconds = 0
  for (const [index, event] of events.entries()) {
    if (events[index - 1]?.at === event.at) return null
    if (
      event.transition === 'resume' &&
      events[index - 1]?.transition !== 'wait'
    )
      return null
    if (event.transition !== 'wait') continue
    const next = events[index + 1]
    if (next?.transition !== 'resume') return null
    seconds += (Date.parse(next.at) - Date.parse(event.at)) / 1000
  }
  if (
    !seconds &&
    !(
      events.some((e) => e.transition === 'start') &&
      events.at(-1)?.transition === 'finish'
    )
  )
    return null
  return seconds
}

function rework(tickets: Ticket[], metadata: Map<number, Observation>) {
  let n = 0
  let missing = 0
  let affected = 0
  for (const ticket of tickets) {
    if (!ticket.liveAt) continue
    const record = metadata.get(ticket.issue)
    const start = Date.parse(ticket.liveAt)
    const end = start + week
    if (
      !record?.reworkAt ||
      !record.observedThrough ||
      !(Date.parse(record.observedThrough) >= end)
    ) {
      missing++
      continue
    }
    n++
    if (
      record.reworkAt.some(
        (at) => Date.parse(at) >= start && Date.parse(at) < end,
      )
    )
      affected++
  }
  return { n, missing, affected: n ? affected : null }
}

function timestamp(at: string) {
  return typeof at === 'string' && new Date(at).toISOString() === at
}

function unique(ids: number[]) {
  assert(ids.every((id) => Number.isSafeInteger(id) && id > 0))
  assert(new Set(ids).size === ids.length)
}

function validate({ baseline, followUp, observations, features, work }: Input) {
  unique([...baseline.tickets, ...followUp.tickets].map((t) => t.issue))
  unique(observations.map((o) => o.issue))
  unique(features.map((f) => f.id))
  for (const window of [baseline, followUp]) {
    assert(
      window.version === 1 &&
        timestamp(window.from) &&
        timestamp(window.to) &&
        window.from < window.to,
    )
    for (const t of window.tickets) {
      assert(
        timestamp(t.createdAt) &&
          t.createdAt >= window.from &&
          t.createdAt < window.to,
      )
      assert(t.liveAt === null || (timestamp(t.liveAt) && t.liveAt < window.to))
      assert(
        t.seconds.lead === null ||
          (Number.isFinite(t.seconds.lead) && t.seconds.lead >= 0),
      )
    }
  }
  for (const history of work) {
    assert(
      history.version === 1 && history.events.every((e) => timestamp(e.at)),
    )
  }
  for (const feature of features)
    assert(feature.acceptedAt === null || timestamp(feature.acceptedAt))
  for (const o of observations) {
    assert(o.observedThrough == null || timestamp(o.observedThrough))
    assert(o.reworkAt == null || o.reworkAt.every(timestamp))
  }
}

function acceptedIn({ acceptedAt }: Feature, window: Window) {
  return (
    acceptedAt !== null && acceptedAt >= window.from && acceptedAt < window.to
  )
}

function compare({ baseline, followUp, observations, features, work }: Input) {
  const histories = Map.groupBy(replayWorkEvents(work), (event) => event.ticket)
  const metadata = new Map(observations.map((o) => [o.issue, o]))
  const decisions = new Map(features.map((f) => [f.id, f]))
  function summarize(tickets: Ticket[], window: Window, ledger: Feature[]) {
    const records = tickets.map((t) => metadata.get(t.issue))
    const ids = new Set(
      records.map((r) => r?.feature).filter((id) => id !== undefined),
    )
    const accepted = ledger.filter((f) => acceptedIn(f, window)).length
    const unknown =
      records.filter((r) => r?.feature === undefined).length +
      [...ids].filter((id) => !decisions.has(id)).length
    return {
      tickets: tickets.length,
      open: tickets.filter((t) => !t.liveAt).length,
      rework7d: rework(tickets, metadata),
      runnerCents: totals(records.map((r) => r?.runnerCents)),
      agentCents: totals(records.map((r) => r?.agentCents)),
      failures: totals(records.map((r) => r?.failures)),
      reversals: totals(records.map((r) => r?.reversals)),
      waitSeconds: totals(
        tickets.map((t) => waits(histories.get(t.issue) ?? [], t, window.to)),
      ),
      accepted: unknown ? null : accepted,
      knownAccepted: accepted,
      unknown,
      ciSeconds: distribution(tickets.map((t) => t.seconds.ci ?? null)),
      leadSeconds: distribution(tickets.map((t) => t.seconds.lead)),
    }
  }
  function dimensions(item: Ticket | Feature) {
    const o = 'issue' in item ? metadata.get(item.issue) : item
    return {
      client:
        [
          'web',
          'android',
          'tv',
          'extension',
          'engine',
          'tooling',
          'multi',
        ].find((c) => c === o?.client) ?? null,
      size: ['S', 'M', 'L'].find((s) => s === o?.size) ?? null,
      target: ['master', 'spec'].find((t) => t === item.target) ?? null,
    }
  }
  function overview(window: Window) {
    return {
      ...bounds(window),
      ...summarize(window.tickets, window, features),
      unclassifiedAccepted: features.filter(
        (f) =>
          acceptedIn(f, window) && Object.values(dimensions(f)).includes(null),
      ).length,
      unclassified: window.tickets.filter((t) =>
        Object.values(dimensions(t)).includes(null),
      ).length,
    }
  }
  const first = overview(baseline)
  const second = overview(followUp)
  const equivalent =
    first.complete &&
    second.complete &&
    first.to <= second.from &&
    (Date.parse(second.from) - Date.parse(first.from)) % week === 0
  // Only the feature ledger assigns an acceptance to a cohort. A missing
  // decision can affect any cohort, even when its ticket is classified.
  const completeEvidence = [first, second].every(
    (window) => window.accepted !== null && window.unclassifiedAccepted === 0,
  )
  const groups = Map.groupBy(
    [
      ...baseline.tickets,
      ...followUp.tickets,
      ...features.filter(
        (f) => acceptedIn(f, baseline) || acceptedIn(f, followUp),
      ),
    ],
    (ticket) => JSON.stringify(dimensions(ticket)),
  )
  const cohorts = Array.from(groups.values(), (items) => {
    const tickets = items.filter((item) => 'issue' in item)
    const ledger = items.filter((item) => 'id' in item)
    const { client, size, target } = dimensions(items[0])
    const before = summarize(
      tickets.filter((t) => baseline.tickets.includes(t)),
      baseline,
      ledger,
    )
    const after = summarize(
      tickets.filter((t) => followUp.tickets.includes(t)),
      followUp,
      ledger,
    )
    return {
      client,
      size,
      target,
      baseline: before,
      followUp: after,
      acceptedRatio:
        equivalent &&
        client &&
        size &&
        target &&
        completeEvidence &&
        before.accepted &&
        after.accepted !== null
          ? after.accepted / before.accepted
          : null,
    }
  })
  return { version: 1, baseline: first, followUp: second, equivalent, cohorts }
}

try {
  const input: Input = JSON.parse(readFileSync(0, 'utf8'))
  validate(input)
  console.log(JSON.stringify(compare(input)))
} catch (error) {
  // Parser and assertion messages can contain private input.
  console.error(
    'Invalid delivery comparison input',
    error instanceof SyntaxError ? 'JSON' : 'schema',
  )
  process.exitCode = 1
}
