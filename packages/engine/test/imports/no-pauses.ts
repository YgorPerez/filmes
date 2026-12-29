import { vi } from 'vite-plus/test'

const { setTimeout: realTimeout } = globalThis

/** The pauses of the engine between two requests, and before it tries one
 * again, take no time; what gives up on a slow answer waits as ever. Until
 * `vi.unstubAllGlobals`. */
export const skipsPauses = () =>
  void vi.stubGlobal(
    'setTimeout',
    Object.assign(
      ((run: () => void, ms = 0) =>
        realTimeout(run, ms < 5000 ? 0 : ms)) as typeof setTimeout,
      realTimeout,
    ),
  )
