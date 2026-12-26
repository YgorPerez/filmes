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
  takeBack(() => open)
  back()
  expect(router).toHaveBeenCalledTimes(1)

  open = false
  back()
  expect(router).toHaveBeenCalledTimes(2)
})
