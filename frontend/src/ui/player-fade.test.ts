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

test('the controls stay while a finger drags the bar, and fade after it', () => {
  vi.useFakeTimers()
  const frame = document.createElement('div')
  const bar = frame.appendChild(document.createElement('div'))
  let idle = false
  const dispose = fadeControls(
    frame,
    { requestControlsLock: () => () => {}, toggleControls: () => {} },
    (hidden) => {
      idle = hidden
    },
  )
  bar.dataset.dragging = ''
  vi.advanceTimersByTime(12_000)
  expect(idle).toBe(false)
  bar.dispatchEvent(
    new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }),
  )
  delete bar.dataset.dragging
  expect(idle).toBe(false)
  vi.advanceTimersByTime(5000)
  expect(idle).toBe(true)

  // A finger on the faded bar brings them back as it drags.
  const move = () =>
    bar.dispatchEvent(
      new PointerEvent('pointermove', { bubbles: true, pointerType: 'touch' }),
    )
  move()
  expect(idle).toBe(true)
  bar.dataset.dragging = ''
  move()
  expect(idle).toBe(false)
  dispose()
})

test('a tap on the seek bar keeps the controls, and one on the picture hides them', () => {
  vi.useFakeTimers()
  const frame = document.createElement('div')
  frame.innerHTML =
    '<div data-seek-bar><div data-track></div><div role="slider"></div></div>'
  const idles: boolean[] = []
  const dispose = fadeControls(
    frame,
    { requestControlsLock: () => () => {}, toggleControls: () => {} },
    (hidden) => idles.push(hidden),
  )
  const tap = (on: Element) =>
    on.dispatchEvent(
      new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }),
    )
  tap(frame.querySelector('[data-track]')!)
  expect(idles).not.toContain(true)
  tap(frame)
  expect(idles.at(-1)).toBe(true)
  dispose()
})
