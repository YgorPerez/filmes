// @vitest-environment happy-dom

import { expect, test, vi } from 'vite-plus/test'
import { takeBack } from './back-first'

// `back-first.ts` is loaded before this one, as before the router.
const router = vi.fn<() => void>()
window.addEventListener('popstate', router)

const back = () => window.dispatchEvent(new PopStateEvent('popstate'))

test('the router hears only the Back that nobody takes', () => {
  back()
  expect(router).toHaveBeenCalledTimes(1)

  let open = true
  const after = vi.fn<() => boolean>(() => false)
  const stop = takeBack(() => open)
  const stopAfter = takeBack(after)
  back()
  expect(router).toHaveBeenCalledTimes(1)
  expect(after).not.toHaveBeenCalled()

  open = false
  back()
  expect(router).toHaveBeenCalledTimes(2)
  expect(after).toHaveBeenCalledTimes(1)

  stop()
  stopAfter()
  open = true
  back()
  expect(router).toHaveBeenCalledTimes(3)
})
