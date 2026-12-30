/** How long a page that never rests makes what waits for it wait. */
const LONGEST_WAIT_MS = 2000

/** Runs `then` once the browser rests; gives what cancels it. */
export function whenRests(then: () => void) {
  // Safari has no `requestIdleCallback`.
  if (!('requestIdleCallback' in window)) {
    const timer = setTimeout(then, 200)
    return () => clearTimeout(timer)
  }
  const idle = requestIdleCallback(then, { timeout: LONGEST_WAIT_MS })
  return () => cancelIdleCallback(idle)
}
