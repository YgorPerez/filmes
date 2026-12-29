// @vitest-environment happy-dom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { useLongPress } from './long-press'

afterEach(cleanup)

function card() {
  const menu = vi.fn<(target?: EventTarget) => void>()
  const follow = vi.fn<() => void>()
  function Card() {
    return (
      <div {...useLongPress(menu, menu)}>
        <a href="#film" onClick={follow}>
          Film
        </a>
      </div>
    )
  }
  const link = render(<Card />).getByRole('link')
  return { link, menu, follow }
}

test.each([{ key: 'ContextMenu' }, { key: 'F10', shiftKey: true }])(
  '$key opens the menu once even when repeated',
  (shortcut) => {
    const { link, menu, follow } = card()
    expect(fireEvent.keyDown(link, shortcut)).toBe(false)
    expect(fireEvent.keyDown(link, { ...shortcut, repeat: true })).toBe(false)
    expect(menu).toHaveBeenCalledExactlyOnceWith(link)
    expect(follow).not.toHaveBeenCalled()
  },
)

test('a short Enter follows the link on release, unless focus moved', () => {
  const { link, menu, follow } = card()
  const enter = { key: 'Enter' }
  expect(fireEvent.keyDown(link, { ...enter, ctrlKey: true })).toBe(true)
  expect(fireEvent.keyDown(link, enter)).toBe(false)
  fireEvent.blur(link)
  fireEvent.keyUp(link, enter)
  expect(follow).not.toHaveBeenCalled()
  fireEvent.keyDown(link, enter)
  fireEvent.keyDown(link, { ...enter, repeat: true })
  expect(follow).not.toHaveBeenCalled()
  fireEvent.keyUp(link, enter)
  expect(follow).toHaveBeenCalledOnce()
  expect(menu).not.toHaveBeenCalled()
})

test('holding Enter opens the menu and consumes the release', () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    const { link, menu, follow } = card()
    const enter = { key: 'Enter' }
    fireEvent.keyDown(link, enter)
    vi.advanceTimersByTime(500)
    expect(menu).toHaveBeenCalledExactlyOnceWith(link)
    fireEvent.keyUp(link, enter)
    expect(follow).not.toHaveBeenCalled()
  } finally {
    vi.useRealTimers()
  }
})
