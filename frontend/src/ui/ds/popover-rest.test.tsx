// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { Popover } from './popover'

const asked = vi.hoisted(() => ({ parts: 0 }))
vi.mock('./overlay-parts', () => {
  asked.parts++
  return {
    LoadedPopover: ({ startOpen }: { startOpen: boolean }) =>
      startOpen ? 'the panel' : 'closed',
  }
})

const preload = vi.fn<() => Promise<void>>(async () => {})
const menu = (
  <Popover
    label="Perfil"
    trigger="B"
    triggerClassName=""
    preload={preload}
    atRest
  >
    the panel
  </Popover>
)
/** Happy DOM lays nothing out: whether the trigger is on the screen. */
const shown = (is: boolean) =>
  vi
    .spyOn(HTMLElement.prototype, 'getClientRects')
    .mockReturnValue((is ? [new DOMRect()] : []) as unknown as DOMRectList)

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  preload.mockClear()
})

const pass = (ms: number) =>
  act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

// The page keeps what it loaded: the ones that bring nothing come first.
it('brings nothing for a trigger the phone hides, nor to a page left before it rests', async () => {
  shown(false)
  render(menu)
  await pass(5000)
  cleanup()
  shown(true)
  render(menu).unmount()
  await pass(5000)
  expect(preload).not.toHaveBeenCalled()
  expect(asked.parts).toBe(0)
})

it('has the menu’s files before she reaches for it, and opens it with no wait for its fade (#4841)', async () => {
  shown(true)
  render(menu)
  await pass(500)
  await vi.dynamicImportSettled()
  expect(preload).toHaveBeenCalledOnce()
  expect(asked.parts).toBe(1)
  // Another page draws the light trigger again: whole and closed, its first
  // opening would wait for the fade.
  cleanup()
  render(menu)
  fireEvent.click(screen.getByRole('button', { name: 'Perfil' }))
  await pass(0)
  expect(screen.getByText('the panel')).toBeTruthy()
  expect(asked.parts).toBe(1)
})
