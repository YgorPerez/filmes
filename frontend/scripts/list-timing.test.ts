import { describe, expect, it } from 'vite-plus/test'
import {
  listAnswer,
  listIdle,
  listMotion,
  type ListSample,
} from './list-timing.ts'

/** Titles t0, t1… one per row of 100 px, on a screen of 300. */
const ids = (from: number) =>
  [0, 1, 2].map((n) => [from + n, `t${from + n}`, n * 100] as const)
const sample = (at: number, over: Partial<ListSample> = {}): ListSample => ({
  at,
  y: 0,
  left: 1000,
  cards: ids(0),
  bare: 0,
  waiting: false,
  blank: [],
  focus: null,
  sheet: null,
  shown: 0,
  title: '',
  ...over,
})

describe('a scroll', () => {
  it('answers in the first frame that moved its way and lands where it stops', () => {
    const samples = [
      sample(90),
      sample(110, { y: 1 }),
      sample(130, { y: 40 }),
      sample(150, { y: 120 }),
      sample(170, { y: 120 }),
    ]
    expect(listAnswer(samples, 100, { kind: 'scroll', dir: 1 })).toMatchObject({
      answered: 30,
      landed: 50,
    })
  })

  it('that turns back answers when the page leaves its farthest point, not while it still goes on', () => {
    const samples = [
      sample(90, { y: 500 }),
      sample(110, { y: 560 }),
      sample(130, { y: 580 }),
      sample(150, { y: 570 }),
    ]
    expect(listAnswer(samples, 100, { kind: 'scroll', dir: -1 }).answered).toBe(
      50,
    )
  })

  it('never answers when nothing moves', () => {
    expect(
      listAnswer([sample(90), sample(110)], 100, { kind: 'scroll', dir: 1 }),
    ).toMatchObject({ answered: null, landed: null })
  })
})

describe('a title', () => {
  it('is open once its own name is on the sheet', () => {
    const samples = [
      sample(90),
      sample(130, { sheet: '', shown: 200 }),
      sample(170, { sheet: 'Another', shown: 400 }),
      sample(210, { sheet: 'Farol', shown: 400 }),
    ]
    expect(
      listAnswer(samples, 100, { kind: 'sheet', name: 'Farol' }).answered,
    ).toBe(110)
  })

  it('that closes over a list somewhere else answered, and never landed', () => {
    const open = { sheet: 'Farol', shown: 400, y: 500 }
    const samples = [
      sample(90, { ...open, cards: ids(5) }),
      sample(130, { shown: 0, y: 0 }),
    ]
    expect(
      listAnswer(samples, 100, {
        kind: 'closed',
        y: 500,
        card: 't6',
        top: 100,
      }),
    ).toEqual({ answered: 30, landed: null })
  })

  it('has not landed when the same card moved at the same scroll offset', () => {
    const samples = [
      sample(90),
      sample(130, { y: 500, cards: [[6, 't6', 140]] }),
    ]
    const place = { y: 500, card: 't6', top: 100 }
    expect(listAnswer(samples, 100, { kind: 'place', ...place })).toEqual({
      answered: null,
      landed: null,
    })
  })

  it('is back in its place only with the title she left there', () => {
    const samples = [
      sample(90),
      sample(130, { y: 500, cards: ids(9) }),
      sample(170, { y: 500, cards: ids(5) }),
    ]
    expect(
      listAnswer(samples, 100, {
        kind: 'place',
        y: 500,
        card: 't6',
        top: 100,
      }).answered,
    ).toBe(70)
  })
})

describe('a list in motion', () => {
  const order = Array.from({ length: 20 }, (_, n) => `t${n}`)
  const run = { from: 100, last: 120, dir: 1, order } as const

  it('that goes on whole has no fault', () => {
    const samples = [
      sample(100),
      sample(117, { y: 60, cards: [[0, 't0', -60], ...ids(1)] }),
      sample(134, { y: 100, cards: ids(1) }),
      sample(151, { y: 100, cards: ids(1) }),
    ]
    expect(listMotion(samples, run)).toMatchObject({
      distance: 100,
      frames: 3,
      bare: 0,
      waited: 0,
      misplaced: 0,
      jumps: 0,
      moving: { longest: 17, stalls: 0 },
      after: { longest: 17, stalls: 0 },
    })
  })

  it('tells the frames with no row, with another title in a place and with the end in sight', () => {
    const samples = [
      sample(100),
      sample(117, { bare: 40 }),
      sample(134, { bare: 90 }),
      sample(151, { cards: [[3, 't4', 0]] }),
      sample(168, { waiting: true }),
      sample(200),
    ]
    expect(listMotion(samples, run)).toMatchObject({
      bare: 2,
      barest: 90,
      misplaced: 1,
      waited: 1,
      waitedMs: 32,
    })
  })

  it('jumps when a title goes against the way the list goes', () => {
    const samples = [
      sample(100, { y: 100, cards: [[1, 't1', 50]] }),
      sample(117, { y: 150, cards: [[1, 't1', 0]] }),
      sample(134, { y: 160, cards: [[1, 't1', 30]] }),
      sample(151, { y: 190, cards: [[1, 't1', 0]] }),
    ]
    expect(listMotion(samples, run)).toMatchObject({ jumps: 1, jumped: 30 })
  })

  it('keeps a stall of the motion apart from one after the last command', () => {
    const samples = [
      sample(100),
      sample(180),
      sample(197),
      sample(260),
      sample(277),
    ]
    expect(listMotion(samples, { ...run, last: 190 })).toMatchObject({
      moving: { longest: 80, stalls: 1 },
      after: { longest: 63, stalls: 1 },
    })
  })
})

describe('memory after image traffic stops', () => {
  function clock() {
    let time = 0
    return {
      pause: async (ms: number) => {
        time += ms
      },
      now: () => time,
    }
  }

  it('starts over after a change in nodes or activity during or between reads', async () => {
    const { pause, now } = clock()
    let reads = 0
    let started = 0
    const result = await listIdle(
      () => ({ pending: 0, started }),
      async () => {
        reads++
        if (reads === 3) started++
        return { nodes: reads === 1 ? 12 : 10 }
      },
      async (ms) => {
        if (reads === 5) started++
        await pause(ms)
      },
      now,
    )
    expect(reads).toBe(8)
    expect(result).toEqual({
      phase: 'idle',
      elapsed: 2800,
      pending: 0,
      nodes: 10,
    })
  })

  it('reports images still pending without collecting a sample', async () => {
    const { pause, now } = clock()
    const result = await listIdle(
      () => ({ pending: 4, started: 6 }),
      async () => {
        throw new Error('unexpected collection')
      },
      pause,
      now,
    )
    expect(result).toEqual({
      phase: 'timeout',
      elapsed: 45_000,
      pending: 4,
      reason: 'images pending',
    })
  })

  it('rejects a third matching collection that finishes beyond the deadline', async () => {
    const { pause, now } = clock()
    const result = await listIdle(
      () => ({ pending: 0, started: 0 }),
      async () => {
        await pause(15_000)
        return { nodes: 878 }
      },
      pause,
      now,
    )
    expect(result).toMatchObject({ phase: 'timeout', elapsed: 46_050 })
    expect(result).not.toHaveProperty('nodes')
  })

  it('keeps changing counts out of the idle samples', async () => {
    const { pause, now } = clock()
    const result = await listIdle(
      () => ({ pending: 0, started: 1 }),
      async () => ({ nodes: now() }),
      pause,
      now,
    )
    expect(result).toEqual({
      phase: 'timeout',
      elapsed: 45_000,
      pending: 0,
      reason: 'nodes not stable',
    })
  })
})
