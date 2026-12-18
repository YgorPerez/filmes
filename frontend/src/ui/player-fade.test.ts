// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { fadeControls } from './player-fade'

afterEach(() => {
  vi.useRealTimers()
})

test('a key starts a fresh five seconds before the controls fade', () => {
  vi.useFakeTimers()
  const frame = document.createElement('div')
  const store = {
    requestControlsLock: () => () => {},
    toggleControls: vi.fn<() => void>(),
  }
  let idle = false
  const dispose = fadeControls(frame, store, (hidden) => {
    idle = hidden
  })
  vi.advanceTimersByTime(2000)
  frame.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }))
  vi.advanceTimersByTime(4999)
  expect(idle).toBe(false)
  vi.advanceTimersByTime(1)
  expect(idle).toBe(true)
  expect(store.toggleControls).toHaveBeenCalledWith(false)
  dispose()
})
