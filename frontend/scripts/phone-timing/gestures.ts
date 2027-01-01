import type { Reading } from '../../e2e/vote-gestures'

import { nameOf, voteTurns } from './plan'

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

export function verifyGesture(r: Reading, g: Gesture) {
  const pinch = g.gap === 'pinch'
  const count = g.gap === null ? 1 : 2
  check(
    r.label === g.label &&
      r.gap === g.gap &&
      r.before === 1 &&
      r.after > 0 &&
      r.peak >= 1 &&
      [r.x, r.y, r.after, r.peak].every(Number.isFinite) &&
      r.x > 0 &&
      r.y > 0 &&
      r.starts.length === count &&
      r.starts[0]?.target === true &&
      r.clicks.every((t) => Number.isFinite(t) && t >= r.starts[0]!.at) &&
      [0, 1, 2].includes(r.advanced) &&
      [0, 1, 2].includes(r.votes) &&
      r.undo.length === r.votes &&
      r.undo.every(
        ({ advanced, votes }, i) =>
          advanced === votes && votes === r.votes - i - 1,
      ),
  )
  for (const [i, s] of r.starts.entries()) {
    const dx = pinch ? (i === 0 ? -12 : 12) : 0
    check(
      [s.x, s.y, s.at].every(Number.isFinite) &&
        s.at >= 0 &&
        Math.abs(s.x - r.x - dx) <= 2 &&
        Math.abs(s.y - r.y) <= 2 &&
        typeof s.target === 'boolean' &&
        (!pinch || s.target),
    )
  }
  check(
    r.interval ===
      (typeof g.gap === 'number' ? r.starts[1]!.at - r.starts[0]!.at : null),
  )
  if (pinch)
    check(
      Math.abs(r.starts[0]!.at - r.starts[1]!.at) <= 2 &&
        r.ends.every((t) => Number.isFinite(t) && t >= r.starts[0]!.at),
    )
  else
    check(
      r.ends.length === count &&
        r.ends.every(
          (t, i) =>
            Number.isFinite(t) &&
            t >= r.starts[i]!.at &&
            (i === 0 || r.starts[i]!.at > r.ends[i - 1]!),
        ),
    )
}

// Only document timestamps enter these differences. Host time schedules CDP.
export function comparable(a: Reading, b: Reading) {
  const near = (x: number, y: number) => Math.abs(x - y) <= 30
  return (
    a.label === b.label &&
    a.gap === b.gap &&
    Math.abs(a.x - b.x) <= 2 &&
    Math.abs(a.y - b.y) <= 2 &&
    (a.gap === 'pinch' ||
      a.starts.every((s, i) => {
        const hold = a.ends[i]! - s.at
        const other = b.ends[i]! - b.starts[i]!.at
        return near(hold, 50) && near(other, 50) && near(hold, other)
      })) &&
    (typeof a.gap !== 'number' ||
      (near(a.interval!, a.gap) &&
        near(b.interval!, a.gap) &&
        near(a.interval!, b.interval!)))
  )
}

type Row = Record<string, unknown>
export function gestureHistory(log: string) {
  check(!log || log.endsWith('\n'))
  const rows: Row[] = log
    ? log
        .trimEnd()
        .split('\n')
        .map((line) => JSON.parse(line))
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
    const turn = sequence[arms.length]
    check(turn)
    const launch = nameOf(turn)
    const action = turn.flow === 'vote-auto' ? 'auto' : 'manipulation'
    const build = builds[action]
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
      const reading = row.reading as Reading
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
      }))
      comparisons.push(matched)
      outcomes.push(
        matched.every((r) => r.comparable)
          ? 'complete'
          : 'timing-or-position-mismatch',
      )
    }
    previous = current
    arms.push({
      launch,
      build,
      pair: turn.turn,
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
