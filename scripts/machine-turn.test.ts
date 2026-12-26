import { expect, it } from 'vite-plus/test'
import { turnsFor } from './machine-turn.ts'

it('the memory of the machine says how many runs it takes', () => {
  expect(turnsFor(13, 28.5 * 2 ** 30)).toBe(2)
  expect(turnsFor(13, 62 * 2 ** 30)).toBe(4)
})

it('a small machine still takes one', () => {
  expect(turnsFor(13, 8 * 2 ** 30)).toBe(1)
})
