// @vitest-environment happy-dom
// The drags themselves are in finder-player-seek.stories.tsx.
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { useSeekDrag } from './seek-drag'

afterEach(cleanup)

it('ignores a release of no press by an event that names no pointer (failure 90)', () => {
  const seek = vi.fn<() => void>()
  const errors: unknown[] = []
  const failed = (event: ErrorEvent) => {
    event.preventDefault()
    errors.push(event.error)
  }
  window.addEventListener('error', failed)
  function Bar() {
    const { bar } = useSeekDrag(100)
    const film = { currentTime: 10, duration: 100, disabled: false }
    return <div data-testid="bar" {...bar({ onPointerDown: seek }, film)} />
  }
  const bar = render(<Bar />).getByTestId('bar')
  // A script's event of this type may be a plain one, with no `pointerId`.
  bar.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }))
  window.removeEventListener('error', failed)
  expect(errors).toEqual([])
  expect(seek).not.toHaveBeenCalled()
})
