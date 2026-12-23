// @vitest-environment happy-dom
import { expect, it, vi } from 'vite-plus/test'
import { onOpenVoting, openVoting } from './vote-sides'

it('opens a Votar pressed before the page listens, once and for its Session alone', () => {
  openVoting('s-1')

  const other = vi.fn()
  const open = vi.fn()
  const stops = [onOpenVoting('s-2', other), onOpenVoting('s-1', open)]
  expect(other).not.toHaveBeenCalled()
  expect(open).toHaveBeenCalledTimes(1)

  openVoting('s-1')
  expect(open).toHaveBeenCalledTimes(2)
  for (const stop of stops) stop()

  const again = vi.fn()
  onOpenVoting('s-1', again)()
  expect(again).not.toHaveBeenCalled()
})
