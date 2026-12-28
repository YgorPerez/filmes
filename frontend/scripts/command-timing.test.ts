import { describe, expect, it } from 'vite-plus/test'
import {
  commandTimes,
  frameWork,
  longestGap,
  readTrace,
} from './command-timing.ts'

describe('the time of a command', () => {
  it('counts one that never answered as a failure and as the slowest', () => {
    expect(commandTimes([40, null, 60, 120])).toEqual({
      samples: 4,
      within: 2,
      failures: 1,
      p50: 60,
      p95: null,
      max: null,
      met: false,
    })
  })

  it('is met with 95% of the commands within 100 ms', () => {
    const times = [...Array.from({ length: 19 }, () => 100), 340]
    expect(commandTimes(times)).toMatchObject({
      within: 19,
      p95: 100,
      max: 340,
      met: true,
    })
    expect(commandTimes([...times, 340])).toMatchObject({ met: false })
  })

  it('claims nothing without a sample', () => {
    expect(commandTimes([])).toMatchObject({ samples: 0, met: false })
  })
})

describe('the work of the frames', () => {
  it('rounds the slowest 1% up and takes its mean', () => {
    const work = [...Array.from({ length: 99 }, () => 5), 20, 12]
    expect(frameWork(work)).toEqual({
      frames: 101,
      mean: (99 * 5 + 32) / 101,
      tail: 2,
      low: 16,
      meanMet: true,
      lowMet: true,
    })
  })

  it('compares with 1000/165 and 1000/60 ms, not rounded', () => {
    expect(frameWork([6.06])).toMatchObject({ meanMet: true })
    expect(frameWork([6.061])).toMatchObject({ meanMet: false })
    expect(frameWork([16.67])).toMatchObject({ lowMet: false })
    expect(frameWork([])).toMatchObject({ meanMet: false, lowMet: false })
  })
})

describe('a trace', () => {
  const page = { pid: 7, tid: 1 }
  const at = (name: string, ts: number, more: object = {}) => ({
    name,
    ts,
    ...page,
    ...more,
  })

  it('gives, on the clock of the page, the work up to each frame, the drawn frames and the pictures', () => {
    const trace = readTrace(
      [
        at('thread_name', 0, { args: { name: 'CrRendererMain' } }),
        // The page said 100 ms when the trace said 1100.
        at('clock', 1_100_000),
        at('RunTask', 1_102_000, { dur: 3000 }),
        // Inside the one above: its time is not counted twice.
        at('RunTask', 1_103_000, { dur: 1000 }),
        at('Commit', 1_104_000, { dur: 500 }),
        at('RunTask', 1_110_000, { dur: 2000 }),
        at('Commit', 1_111_000, { dur: 1000 }),
        // Another thread's work is not the page's.
        at('RunTask', 1_110_000, { tid: 2, dur: 9000 }),
        at('DrawFrame', 1_106_000, { tid: 3 }),
        at('DrawFrame', 1_139_000, { tid: 3 }),
        at('Screenshot', 1_107_000, { args: { snapshot: 'abc' } }),
      ],
      { name: 'clock', at: 100 },
    )
    expect(trace.frames).toEqual([
      { at: 104.5, work: 2.5 },
      { at: 112, work: 2.5 },
    ])
    expect(trace.drawn).toEqual([106, 139])
    expect(trace.pictures).toEqual([{ at: 107, jpeg: 'abc' }])
  })

  it('refuses one without the mark that aligns the clocks', () => {
    expect(() => readTrace([], { name: 'clock', at: 100 })).toThrow('clock')
  })
})

describe('the longest time without a frame', () => {
  const samples = [100, 400, 416, 500, 532, 900].map((at) => ({ at }))

  it('is between two frames that follow each other', () => {
    expect(longestGap(samples)).toBe(368)
  })

  it('counts from the press up to the outcome', () => {
    expect(longestGap(samples, 400, 132)).toBe(84)
    expect(longestGap(samples, 400)).toBe(368)
  })

  it('is none with less than two frames', () => {
    expect(longestGap([])).toBe(0)
    expect(longestGap(samples, 900)).toBe(0)
  })
})
