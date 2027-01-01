import { expect, test } from 'vite-plus/test'
import {
  flowAnswer,
  firstTouchPair,
  touchPhases,
  isAmbiguous,
  joinLooks,
  movedOf,
  profileMenuMotion,
} from './flow-timing.ts'

/** A frame each 16 ms from 0, each with what the switch showed. */
const frames = (...shown: string[]) =>
  shown.map((now, i) => ({ at: i * 16, now }))
const on = {
  taken: ({ now }: { now: string }) => now !== 'off',
  landed: ({ now }: { now: string }) => now === 'saved',
}

test('a command is taken at its first sign and landed when its outcome stays', () => {
  const samples = frames('off', 'off', 'on', 'saved', 'on', 'saved', 'saved')
  expect(flowAnswer(samples, 10, on)).toEqual({
    taken: 22,
    unseen: 6,
    landed: 70,
    gap: 16,
    strayed: 0,
    already: false,
  })
})

test('an outcome that never came, or did not stay, is a failure', () => {
  const lost = flowAnswer(frames('off', 'off', 'off'), 0, on)
  expect([lost.taken, lost.landed]).toEqual([null, null])
  expect(flowAnswer(frames('off', 'saved', 'on'), 0, on).landed).toBeNull()
})

test('what already looked like the outcome before the command proves nothing', () => {
  expect(flowAnswer(frames('on', 'on', 'saved'), 20, on).already).toBe(true)
})

test('each frame that showed what it never should is counted', () => {
  const never = ({ now }: { now: string }) => now === 'another'
  const samples = frames('another', 'off', 'another', 'another', 'saved')
  expect(flowAnswer(samples, 1, { ...on, never }).strayed).toBe(2)
})

test('a frame that did not come until the outcome is in the gap, and one after it is not', () => {
  const samples = [0, 16, 300, 316, 900].map((at, i) => ({
    at,
    now: i < 3 ? 'off' : 'saved',
  }))
  expect(flowAnswer(samples, 10, on).gap).toBe(284)
})

test('an answer drawn between two frames around 100 ms may be on either side', () => {
  expect(isAmbiguous({ taken: 108, unseen: 92 })).toBe(true)
  expect(isAmbiguous({ taken: 100, unseen: 84 })).toBe(false)
  expect(isAmbiguous({ taken: 140, unseen: 124 })).toBe(false)
  expect(isAmbiguous({ taken: null, unseen: 5000 })).toBe(false)
})

test('the looks of a page she left join the ones of the next, each once', () => {
  const look = (at: number) => ({ at })
  expect(
    joinLooks([look(20)], [look(60), look(80)], [look(10), look(20), look(40)]),
  ).toEqual([20, 40, 60, 80].map(look))
  expect(joinLooks([], [look(60)], [look(40)])).toEqual([look(60)])
  expect(joinLooks([], [], [look(40)])).toEqual([look(40)])
})

test('what moves without a stop is one stretch, and what moves again is another', () => {
  const samples = ['0', '0', '1', '2', '2', '2', '3'].map((moving, i) => ({
    at: i * 16,
    moving,
  }))
  expect(movedOf(samples)).toEqual([
    [16, 48],
    [80, 96],
  ])
  expect(movedOf([])).toEqual([])
})

test('closing answers at the first fade and keeps stalled frames until it disappears', () => {
  const samples = [
    { at: 0, opacity: 1 },
    { at: 60, opacity: 1 },
    { at: 76, opacity: 0.9 },
    { at: 92, opacity: 0.9 },
    { at: 160, opacity: 0.2 },
    { at: 192, opacity: 0 },
    { at: 400, opacity: 0 },
  ]
  expect(profileMenuMotion(samples, 10, 'close')).toEqual({
    first: 66,
    complete: 182,
    gaps: [16, 68, 32],
  })
})

test('a menu mounted fully visible has no fade to time', () => {
  const samples = [
    { at: 0, opacity: 0 },
    { at: 112, opacity: 1 },
    { at: 144, opacity: 1 },
  ]
  expect(profileMenuMotion(samples, 2, 'open')).toEqual({
    first: 110,
    complete: 110,
    gaps: [],
  })
})

test('a tap separates the actual hold, click dispatch and first sampled sign', () => {
  const heard = [
    { type: 'pointerdown', at: 1000 },
    { type: 'touchend', at: 1060 },
    { type: 'pointerup', at: 1073 },
  ]
  const click = {
    at: 1080,
    capture: 1091,
    processingStart: 1090,
    processingEnd: 1110,
  }
  expect(
    touchPhases(
      heard,
      {
        click,
        tap: 2,
        upCapture: 1082,
        width: 393,
        scale: 1,
        longTasks: [
          [1020, 1085],
          [1087, 1150],
          [1200, 1280],
        ],
      },
      142,
    ),
  ).toEqual({
    tap: 2,
    width: 393,
    scale: 1,
    upDelay: 9,
    longTaskOverlap: 15,
    hold: 73,
    upToClick: 7,
    click: 80,
    capture: 91,
    processingStart: 90,
    processingEnd: 110,
    endToTaken: 32,
    clickToTaken: 62,
  })
})

test('missing events and short clicks do not invent processing or an answer', () => {
  const down = { type: 'pointerdown', at: 100 }
  const click = {
    at: 165,
    capture: 167,
    processingStart: null,
    processingEnd: null,
  }
  expect(
    touchPhases(
      [down],
      {
        click,
        tap: null,
        upCapture: null,
        width: 393,
        scale: null,
        longTasks: [],
      },
      null,
    ),
  ).toEqual({
    tap: null,
    width: 393,
    scale: null,
    upDelay: null,
    longTaskOverlap: null,
    hold: null,
    upToClick: null,
    click: 65,
    capture: 67,
    processingStart: null,
    processingEnd: null,
    endToTaken: null,
    clickToTaken: null,
  })
  expect(
    Object.values(touchPhases([], null, null)).every((value) => value === null),
  ).toBe(true)
})

test('each round compares both cold documents and reverses their order', () => {
  expect(firstTouchPair(0)).toEqual(['first-touch', 'second-touch'])
  expect(firstTouchPair(1)).toEqual(['second-touch', 'first-touch'])
  expect(firstTouchPair(2)).toEqual(['first-touch', 'second-touch'])
})
