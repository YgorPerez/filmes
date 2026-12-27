import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { pacedSave } from './paced-save'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

it('a slider that passes a hundred steps saves once, where it stops', async () => {
  const saved: number[] = []
  const save = pacedSave(async (value: number) => {
    saved.push(value)
  })
  for (let step = 1; step <= 100; step++) {
    save(step)
    await vi.advanceTimersByTimeAsync(30)
  }
  expect(saved).toEqual([])
  await vi.runAllTimersAsync()
  expect(saved).toEqual([100])
  save(7)
  await vi.runAllTimersAsync()
  expect(saved).toEqual([100, 7])
})

it('a change while a save is on its way waits for it, and the older answer never comes last', async () => {
  const answer = Promise.withResolvers<void>()
  const order: string[] = []
  const save = pacedSave(async (value: string) => {
    order.push('sent ' + value)
    if (value === 'first') await answer.promise
    order.push('kept ' + value)
  })
  save('first')
  await vi.runAllTimersAsync()
  save('second')
  await vi.runAllTimersAsync()
  expect(order).toEqual(['sent first'])
  answer.resolve()
  await vi.runAllTimersAsync()
  expect(order).toEqual([
    'sent first',
    'kept first',
    'sent second',
    'kept second',
  ])
})
