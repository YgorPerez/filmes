// What a test says of where a page's pieces are: happy-dom has no layout, so
// nothing there is ever near the screen.
import { act } from '@testing-library/react'
import { vi } from 'vite-plus/test'

type Tell = (entries: { isIntersecting: boolean }[]) => void

/** Stands in for the browser's `IntersectionObserver`; what it returns tells
 * every piece that waits whether it is near. `vi.unstubAllGlobals` ends it. */
export function stubSight() {
  const tells = new Set<Tell>()
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      tell: Tell
      constructor(tell: Tell) {
        this.tell = tell
      }
      observe() {
        tells.add(this.tell)
      }
      disconnect() {
        tells.delete(this.tell)
      }
    },
  )
  return (near: boolean) =>
    act(async () => {
      for (const tell of tells) tell([{ isIntersecting: near }])
    })
}
