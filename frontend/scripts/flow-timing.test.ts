import { expect, test } from 'vite-plus/test'
import { flowAnswer, isAmbiguous } from './flow-timing.ts'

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
