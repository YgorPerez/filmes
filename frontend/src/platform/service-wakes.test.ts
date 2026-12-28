import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { serviceWakes } from './service-wakes'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

const use = () => {
  const busy = { on: false }
  const sync = vi.fn<Parameters<typeof serviceWakes>[0]>(async () => ({
    busy: busy.on,
  }))
  return { busy, sync, wake: serviceWakes(sync) }
}

test('the changes of one sitting go together, and the next ones wait their turn', async () => {
  const { sync, wake } = use()
  wake(['vera'], 'written')
  await vi.advanceTimersByTimeAsync(10_000)
  wake(['vera', 'bruno'], 'written')
  expect(sync).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(20_000)
  expect(sync.mock.calls).toEqual([
    [{ person: 'vera', changed: true }],
    [{ person: 'bruno', changed: true }],
  ])
  wake(['vera'], 'written')
  await vi.advanceTimersByTimeAsync(90_000)
  expect(sync).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(30_000)
  expect(sync).toHaveBeenCalledTimes(3)
  await vi.advanceTimersByTimeAsync(3_600_000)
  expect(sync).toHaveBeenCalledTimes(3)
})

test('a Sessão asks for a whole sync, and one another run held tries again', async () => {
  const { busy, sync, wake } = use()
  busy.on = true
  wake(['vera'], 'session')
  wake(['vera'], 'written')
  await vi.advanceTimersByTimeAsync(20_000)
  expect(sync.mock.calls).toEqual([[{ person: 'vera', asked: true }]])
  busy.on = false
  await vi.advanceTimersByTimeAsync(3_600_000)
  expect(sync).toHaveBeenCalledTimes(2)
})
