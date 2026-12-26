import { expect, it } from 'vite-plus/test'
import { busyCores, localWorkers } from './local-workers.ts'

const machine = { ci: false, cores: 16, load: 0, freeBytes: 64 * 2 ** 30 }

it('an idle machine gives the most asked, or every core but one', () => {
  expect(localWorkers(1, 8, machine)).toBe(8)
  expect(localWorkers(1, undefined, machine)).toBe(15)
})

it('busy cores and taken memory leave fewer', () => {
  expect(localWorkers(1, 8, { ...machine, load: 12.5 })).toBe(3)
  expect(localWorkers(2, 8, { ...machine, freeBytes: 9 * 2 ** 30 })).toBe(4)
})

it('an overloaded machine still gives one', () => {
  expect(localWorkers(1, 8, { ...machine, load: 250, freeBytes: 0 })).toBe(1)
})

it('CI keeps its own number', () => {
  const ci = { ...machine, ci: true, load: 250 }
  expect(localWorkers(1, 2, ci)).toBe(2)
  expect(localWorkers(1, undefined, ci)).toBeUndefined()
})

it('counts the cores busy between two readings', () => {
  const core = (user: number, idle: number) => ({
    times: { user, nice: 0, sys: 0, idle, irq: 0 },
  })
  expect(
    busyCores([core(100, 100), core(0, 50)], [core(200, 100), core(50, 100)]),
  ).toBe(1.5)
})
