import 'fake-indexeddb/auto'
import { vi } from 'vite-plus/test'

/** Leave setImmediate to IndexedDB so its transactions can finish while the player is paused. */
export function playbackClock() {
  vi.useFakeTimers({
    toFake: [
      'Date',
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
      'performance',
      'requestAnimationFrame',
      'cancelAnimationFrame',
    ],
  })
}
