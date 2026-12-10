import { expect, test } from 'vite-plus/test'
import { attemptLimit } from './attempt-limit'

const MINUTE = 60_000
const limit = () => attemptLimit({ max: 5, windowMs: MINUTE, waitMs: MINUTE })

test('five wrong attempts in a minute make the client wait a minute', () => {
  const brake = limit()
  for (let s = 0; s < 4; s++) brake.wrong('a', s * 1000)
  expect(brake.waiting('a', 4000)).toBe(false)
  brake.wrong('a', 4000)

  expect(brake.waiting('a', 5000)).toBe(true)
  expect(brake.waiting('b', 5000)).toBe(false)
  expect(brake.waiting('a', 4000 + MINUTE - 1)).toBe(true)
  expect(brake.waiting('a', 4000 + MINUTE)).toBe(false)
  expect(brake.waitLeft('a', 5000)).toBe(MINUTE - 1000)
  expect(brake.waitLeft('a', 4000 + MINUTE)).toBe(0)
})

test('wrong attempts spread over more than a minute never make it wait', () => {
  const brake = limit()
  for (let n = 0; n < 10; n++) {
    brake.wrong('a', n * 15_000)
    expect(brake.waiting('a', n * 15_000)).toBe(false)
  }
})
