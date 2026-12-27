import { execFileSync, spawnSync } from 'node:child_process'
import { expect, it } from 'vite-plus/test'

const at = (day: number, minute = 0) =>
  new Date(Date.UTC(2026, 11, day, 3, minute)).toISOString()
const ticket = (issue: number, day: number, minutes: number | null) => ({
  issue,
  createdAt: at(day),
  target: 'spec',
  liveAt: minutes === null ? null : at(day, minutes),
  seconds: { lead: minutes === null ? null : minutes * 60 },
})
const baseline = {
  version: 1,
  from: at(1),
  to: at(8),
  tickets: [ticket(1, 1, 5), ticket(2, 2, 30), ticket(3, 3, null)],
}
const followUp = {
  version: 1,
  from: at(8),
  to: at(15),
  tickets: [ticket(4, 8, 1)],
}
const observations = [1, 2, 3, 4].map((issue) => ({
  issue,
  client: 'web',
  size: 'S',
  feature: issue <= 2 ? 1 : issue,
}))
const group = { client: 'web', size: 'S', target: 'spec' }
const input = {
  baseline,
  followUp,
  observations,
  work: [],
  features: [
    { ...group, id: 3, acceptedAt: null },
    { ...group, id: 1, acceptedAt: at(4) },
    { ...group, id: 4, acceptedAt: at(9) },
  ],
}
function compare(data: object) {
  return JSON.parse(
    execFileSync(process.execPath, ['scripts/delivery-comparison.ts'], {
      input: JSON.stringify(data),
      windowsHide: true,
      encoding: 'utf8',
    }),
  )
}

it('compares like cohorts and counts accepted features once across split tickets', () => {
  expect(compare(input)).toMatchObject({
    version: 1,
    cohorts: [
      {
        client: 'web',
        size: 'S',
        target: 'spec',
        baseline: {
          tickets: 3,
          open: 1,
          accepted: 1,
          leadSeconds: { n: 2, missing: 1, p50: 300, p90: 1800 },
        },
        followUp: { tickets: 1, accepted: 1, leadSeconds: { p50: 60 } },
        acceptedRatio: 1,
      },
    ],
  })
})

it('keeps unmatched, unclassified and partial samples visible without extrapolating', () => {
  const report = compare({
    ...input,
    followUp: {
      ...followUp,
      to: at(10),
      tickets: [
        ...followUp.tickets,
        { ...ticket(5, 9, 1), target: 'master' },
        ticket(6, 9, null),
        ticket(7, 9, 1),
        ticket(8, 9, 1),
      ],
    },
    observations: [
      ...observations,
      { ...observations[0], issue: 5 },
      { ...observations[0], issue: 7, client: 'android' },
      { ...observations[0], issue: 8, size: 'L' },
    ],
  })
  expect(report.followUp).toMatchObject({
    complete: false,
    open: 1,
    unclassified: 1,
  })
  expect(report.cohorts).toHaveLength(5)
  expect(
    report.cohorts.map(
      (row: { acceptedRatio: number | null }) => row.acceptedRatio,
    ),
  ).toEqual([null, null, null, null, null])
})

it('replays clone exports once, keeps unfinished waits unknown and separates zero from missing spend', () => {
  const event = (ticket: number, minute: number, transition: string) => ({
    ticket,
    at: at(ticket, minute),
    transition,
    ...(transition === 'wait' ? { reason: 'quota' } : {}),
  })
  const clone = {
    version: 1,
    events: [
      event(1, 1, 'wait'),
      event(2, 2, 'wait'),
      event(3, 1, 'start'),
      event(3, 3, 'finish'),
    ],
  }
  const report = compare({
    ...input,
    work: [clone, clone, { version: 1, events: [event(1, 4, 'resume')] }],
    observations: observations.map((o) => ({
      ...o,
      runnerCents: o.issue,
      agentCents: o.issue === 1 ? 0 : null,
      failures: 1,
      reversals: 0,
    })),
  })
  expect(report.baseline).toMatchObject({
    runnerCents: { total: 6, missing: 0 },
    agentCents: { total: null, measured: 0, missing: 2 },
    failures: { total: 3 },
    reversals: { total: 0 },
    waitSeconds: { measured: 180, missing: 1 },
  })
  expect(report.followUp.agentCents).toMatchObject({
    measured: null,
    total: null,
    missing: 1,
  })
})

it('counts tickets needing rework in the first seven days after publication and exposes immature observations', () => {
  const report = compare({
    ...input,
    observations: observations.map((o) => ({
      ...o,
      observedThrough: at(15),
      reworkAt: o.issue === 1 ? [at(1), at(8, 4), at(8, 4)] : [at(9, 30)],
    })),
  })
  expect(report.baseline.rework7d).toEqual({ n: 2, affected: 1, missing: 0 })
  expect(report.followUp.rework7d).toEqual({ n: 0, affected: null, missing: 1 })
})

it('rejects incompatible exports without echoing private input', () => {
  const result = spawnSync(
    process.execPath,
    ['scripts/delivery-comparison.ts'],
    {
      windowsHide: true,
      encoding: 'utf8',
      input: JSON.stringify({
        ...input,
        work: [{ version: 2, events: [], note: 'private' }],
      }),
    },
  )
  expect(result.status).toBe(1)
  expect(result.stderr).toContain('Invalid delivery comparison input')
  expect(result.stderr).not.toContain('private')
})

it('keeps unexpected metadata out of the public report', () => {
  const report = compare({
    ...input,
    observations: [{ issue: 4, client: 'private', size: 'S' }],
    followUp: {
      ...followUp,
      tickets: [{ ...ticket(4, 8, 1), seconds: { lead: 60, ci: 'private' } }],
    },
  })
  expect(JSON.stringify(report)).not.toContain('private')
  expect(report.followUp.ciSeconds).toMatchObject({ n: 0, missing: 1 })
})

it('counts acceptance by date even when work predates both windows or splits later', () => {
  const carried = Array.from({ length: 9 }, (_, i) => 10 + i)
  const data = {
    ...input,
    features: [
      ...input.features,
      { ...group, id: 2, acceptedAt: at(8) },
      ...Array.from({ length: 9 }, (_, i) => ({
        ...group,
        id: i + 10,
        acceptedAt: at(10),
      })),
      { ...group, id: 20, acceptedAt: at(15) },
    ],
    baseline: { ...baseline, tickets: [...baseline.tickets, ticket(5, 5, 1)] },
    followUp: {
      ...followUp,
      tickets: [...followUp.tickets, ...carried.map((id) => ticket(id, 9, 1))],
    },
    observations: [
      ...observations,
      ...carried.map((id) => ({ ...observations[0], issue: id, feature: id })),
      { ...observations[0], issue: 5, feature: 2 },
    ],
  }
  const split = {
    ...data,
    followUp: {
      ...followUp,
      tickets: [...data.followUp.tickets, ticket(6, 12, 1), ticket(7, 12, 1)],
    },
    observations: [
      ...data.observations,
      { ...observations[0], issue: 6, feature: 2 },
      { ...observations[0], issue: 7, feature: 10 },
    ],
  }
  for (const report of [
    compare(data),
    compare(split),
    compare({
      ...data,
      baseline: { ...baseline, tickets: [] },
      followUp: { ...followUp, tickets: [] },
      observations: [],
    }),
  ]) {
    expect(report.baseline.accepted).toBe(1)
    expect(report.followUp.accepted).toBe(11)
    expect(report.cohorts[0]).toMatchObject({
      baseline: { accepted: 1 },
      followUp: { accepted: 11 },
      acceptedRatio: 11,
    })
  }
})
it('keeps unclassified acceptances in the weekly count without inventing a cohort ratio', () => {
  const report = compare({
    ...input,
    features: [...input.features, { id: 10, acceptedAt: at(9) }],
  })
  expect(report.followUp).toMatchObject({
    accepted: 2,
    unclassifiedAccepted: 1,
  })
  expect(report.cohorts[0].acceptedRatio).toBeNull()
})

it('reports a known zero with or without another ticket for an earlier acceptance', () => {
  const data = {
    ...input,
    features: input.features.filter((f) => f.id !== 4),
    observations: [
      ...observations.slice(0, 3),
      { ...observations[0], issue: 4 },
    ],
  }
  for (const report of [
    compare({ ...data, followUp: { ...followUp, tickets: [] } }),
    compare(data),
  ]) {
    expect(report.followUp.accepted).toBe(0)
    expect(report.cohorts[0].acceptedRatio).toBe(0)
  }
})

it('withholds ratios when an unclassified ticket could change either weekly total', () => {
  const data = {
    ...input,
    features: [
      ...input.features,
      ...Array.from({ length: 10 }, (_, i) => ({
        ...group,
        id: 10 + i,
        acceptedAt: at(10),
      })),
    ],
  }
  expect(compare(data).cohorts[0].acceptedRatio).toBe(11)
  for (const key of ['baseline', 'followUp'] as const) {
    const window = data[key]
    const report = compare({
      ...data,
      [key]: {
        ...window,
        tickets: [
          ...window.tickets,
          { ...ticket(50, key === 'baseline' ? 1 : 8, null), target: null },
        ],
      },
    })
    expect(report[key].accepted).toBeNull()
    expect(report.cohorts[0].acceptedRatio).toBeNull()
  }
})
