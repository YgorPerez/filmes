// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { useInSight } from './near-end'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('asks when it came on screen among changes told in one call (#4139)', () => {
  let tell: (entries: { isIntersecting: boolean }[]) => void = () => {}
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(told: typeof tell) {
        tell = told
      }
      observe() {}
      disconnect() {}
    },
  )
  const ask = vi.fn<() => void>()
  const End = () => <div ref={useInSight(ask)} />
  render(<End />)
  tell([{ isIntersecting: false }])
  expect(ask).not.toHaveBeenCalled()
  tell([{ isIntersecting: false }, { isIntersecting: true }])
  expect(ask).toHaveBeenCalledOnce()
})
