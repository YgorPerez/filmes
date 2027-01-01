import type { Reading } from '../../e2e/vote-gestures'

import { nameOf, voteTurns, type Turn } from './plan'

export const builds = {
  auto: '304ad32f753f6640ebe61431a320ab0452b1c577',
  manipulation: '0429bf965603fd59653cb1c0d936df3dbe9069ec',
}
export const gestures = ['Topo', 'Quero'].flatMap((label) =>
  ([null, 150, 250, 'pinch'] as const).map((gap) => ({ label, gap })),
)
export type Gesture = (typeof gestures)[number]

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid gesture evidence')
}

type Row = Record<string, unknown>
function record(value: unknown): asserts value is Row {
  check(value !== null && typeof value === 'object' && !Array.isArray(value))
}
function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}
function contact(
  value: unknown,
): asserts value is Row & { at: number; id: number } {
  record(value)
  check(
    finite(value.at) &&
      value.at >= 0 &&
      finite(value.id) &&
      Number.isSafeInteger(value.id) &&
      value.id >= 0,
  )
}
function verifyPointers(events: unknown[], starts: unknown[]) {
  const active = new Map<number, number>()
  const available = starts.map((start) => {
    contact(start)
    return start.at
  })
  for (const event of events) {
    contact(event)
    if (event.type === 'pointerdown') {
      check(!active.has(event.id))
      active.set(event.id, event.at)
      const index = available.findIndex((at) => Math.abs(at - event.at) <= 2)
      check(index >= 0)
      available.splice(index, 1)
    } else {
      const start = active.get(event.id)
      check(
        (event.type === 'pointerup' || event.type === 'pointercancel') &&
          start !== undefined &&
          event.at >= start,
      )
      active.delete(event.id)
    }
  }
  check(active.size === 0)
}
export function verifyGesture(r: unknown, g: Gesture): asserts r is Reading {
  record(r)
  check(
    Array.isArray(r.starts) &&
      Array.isArray(r.ends) &&
      Array.isArray(r.pointers) &&
      Array.isArray(r.clicks) &&
      Array.isArray(r.undo),
  )
  check(
    finite(r.x) &&
      finite(r.y) &&
      finite(r.after) &&
      finite(r.peak) &&
      finite(r.advanced) &&
      finite(r.votes),
  )
  const votes = r.votes
  const starts: unknown[] = r.starts
  const ends: unknown[] = r.ends
  const first = starts[0]
  contact(first)
  const pinch = g.gap === 'pinch'
  const count = g.gap === null ? 1 : 2
  check(
    r.label === g.label &&
      r.gap === g.gap &&
      r.before === 1 &&
      r.after > 0 &&
      r.peak >= 1 &&
      r.peak >= r.after &&
      r.x > 0 &&
      r.y > 0 &&
      r.starts.length === count &&
      first.target === true &&
      r.clicks.every((click: unknown) => {
        record(click)
        return (
          finite(click.at) &&
          click.at >= first.at &&
          typeof click.target === 'boolean'
        )
      }) &&
      [0, 1, 2].includes(r.advanced) &&
      [0, 1, 2].includes(r.votes) &&
      r.undo.length === r.votes &&
      r.undo.every((step: unknown, i) => {
        record(step)
        return step.advanced === step.votes && step.votes === votes - i - 1
      }),
  )
  verifyPointers(r.pointers, starts)
  check(ends.length === count)
  for (const end of ends) {
    contact(end)
    check(end.type === 'touchend' || end.type === 'touchcancel')
  }
  let previousEnd = -1
  let interval: number | null = null
  for (const [i, s] of starts.entries()) {
    contact(s)
    check(finite(s.x) && finite(s.y))
    const end = pinch
      ? ends.find((e) => {
          contact(e)
          return e.id === s.id
        })
      : ends[i]
    contact(end)
    check(end.id === s.id && end.at >= s.at)
    if (pinch) {
      check(
        end.at >= first.at &&
          (i === 0 ||
            (s.id !== first.id &&
              Math.abs(s.at - first.at) <= 2 &&
              s.at <= previousEnd)),
      )
    } else {
      check(s.at > previousEnd)
      if (i === 1) interval = s.at - first.at
    }
    previousEnd = end.at
    const dx = pinch ? (i === 0 ? -12 : 12) : 0
    check(
      Math.abs(s.x - r.x - dx) <= 2 &&
        Math.abs(s.y - r.y) <= 2 &&
        typeof s.target === 'boolean' &&
        (!pinch || s.target),
    )
  }
  check(r.interval === interval)
}

// These are observed differences, independent of whether both arms received
// comparable input. A second contact stays at the original coordinates even
// when the deck or viewport moves underneath it.
export function divergences(r: Reading) {
  const flags: string[] = []
  if (r.advanced !== r.votes) flags.push('advance-vote-mismatch')
  if (r.clicks.length !== r.votes) flags.push('click-vote-mismatch')
  if (r.starts[1]?.target === false) flags.push('second-target-changed')
  if (r.clicks.some((c) => !c.target)) flags.push('click-target-changed')
  return flags
}
function cancelled(r: Reading) {
  return r.ends.some((e) => e.type === 'touchcancel')
}

// Only document timestamps enter these differences. Host time schedules CDP.
export function comparable(a: Reading, b: Reading) {
  const near = (x: number, y: number) => Math.abs(x - y) <= 30
  return (
    a.label === b.label &&
    a.gap === b.gap &&
    Math.abs(a.x - b.x) <= 2 &&
    Math.abs(a.y - b.y) <= 2 &&
    !cancelled(a) &&
    !cancelled(b) &&
    (a.gap === 'pinch' ||
      a.starts.every((s, i) => {
        const hold = a.ends[i]!.at - s.at
        const other = b.ends[i]!.at - b.starts[i]!.at
        return near(hold, 50) && near(other, 50) && near(hold, other)
      })) &&
    (typeof a.gap !== 'number' ||
      (near(a.interval!, a.gap) &&
        near(b.interval!, a.gap) &&
        near(a.interval!, b.interval!)))
  )
}

export function gestureHistory(log: string) {
  check(!log || log.endsWith('\n'))
  const rows: Row[] = log
    ? log
        .trimEnd()
        .split('\n')
        .map((line) => {
          const row: unknown = JSON.parse(line)
          record(row)
          return row
        })
    : []
  const sequence = voteTurns().slice(0, 2).flat()
  const arms = []
  const outcomes: string[] = []
  const comparisons = []
  let previous: Reading[] = []
  let identity: string | undefined
  let version: string | undefined
  function take(name: string) {
    const row = rows.shift()
    check(row?.name === name)
    return row
  }
  while (rows.length) {
    const turn: Turn | undefined = sequence[arms.length]
    check(turn)
    const launch = nameOf(turn)
    const action: keyof typeof builds =
      turn.flow === 'vote-auto' ? 'auto' : 'manipulation'
    const build: string = builds[action]
    const phone = take('phone')
    const screen = take('screen')
    check(
      typeof phone.version === 'string' &&
        phone.version.length > 0 &&
        typeof screen.identity === 'string' &&
        /^[a-f0-9]{64}$/u.test(screen.identity),
    )
    version ??= phone.version
    check(version === phone.version)
    identity ??= screen.identity
    check(screen.identity === identity)
    const clean = (r: Row) => Array.isArray(r.troubles) && !r.troubles.length
    check(clean(take('found')))
    const boundary = (r: Row) =>
      r.launch === launch && r.build === build && r.attempt === 0
    check(boundary(take('begin')))
    const current = gestures.map((g) => {
      const row = take('gesture')
      for (const sample of [row, take('launch')])
        check(
          sample.flow === turn.flow &&
            sample.build === build &&
            sample.round === 'slow-' + turn.turn &&
            sample.by === 'touch' &&
            sample.project === 'mobile',
        )
      check(row.action === action)
      const reading: unknown = row.reading
      verifyGesture(reading, g)
      return reading
    })
    const done = take('done')
    check(
      clean(done) &&
        boundary(done) &&
        !done.error &&
        take('phone').version === phone.version,
    )
    if (arms.length % 2) {
      const matched = current.map((r, i) => ({
        ...gestures[i],
        comparable: comparable(previous[i]!, r),
        ...((cancelled(previous[i]!) || cancelled(r)) && {
          reason: 'touchcancel',
        }),
      }))
      comparisons.push(matched)
      outcomes.push(
        matched.every((r) => r.comparable)
          ? [...current, ...previous].some((r) => divergences(r).length)
            ? 'behavior-divergence'
            : 'complete'
          : matched.some((r) => r.reason)
            ? 'touchcancel'
            : 'timing-or-position-mismatch',
      )
    }
    previous = current
    arms.push({
      launch,
      build,
      pair: turn.turn,
      divergences: current.flatMap((r, i) => {
        const flags = divergences(r)
        return flags.length ? [{ ...gestures[i], flags }] : []
      }),
      status: 'complete',
      skip: null,
    })
  }
  return {
    arms,
    outcomes,
    comparisons,
    identity,
    next: sequence[arms.length] ?? null,
  }
}
