// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { reveal, revealFailure } from './player-frame'

afterEach(() => {
  document.documentElement.scrollTop = 0
  document.body.replaceChildren()
})

/** A player that came into view with the page at `top`, and what failed in its place. */
function failedAfter(top: number) {
  document.body.innerHTML = '<div data-whole><p></p></div>'
  const frame = document.querySelector('p')!
  frame.scrollIntoView = () => {
    document.documentElement.scrollTop = top
  }
  reveal(frame)
  const seen = vi.fn<() => void>()
  frame.scrollIntoView = seen
  return { frame, seen }
}

it('what failed comes into view in the place of the player (#4647)', () => {
  const { frame, seen } = failedAfter(392)
  revealFailure(frame)
  expect(seen).toHaveBeenCalledOnce()
})

it('what failed does not bring her back from what she reads under it (#3941)', () => {
  const { frame, seen } = failedAfter(392)
  document.documentElement.scrollTop = 900
  revealFailure(frame)
  expect(seen).not.toHaveBeenCalled()
})
