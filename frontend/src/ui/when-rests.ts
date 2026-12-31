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

/** How long the page stands still before it counts as at rest. */
const STILL_MS = 200

/** Runs `then` once, when the page has stopped scrolling and the browser rests; gives what cancels it. A scroll that
 * comes before starts the wait again. */
export function whenStill(then: () => void) {
  let cancel = () => {}
  const stop = () => {
    cancel()
    removeEventListener('scroll', wait)
  }
  const wait = () => {
    cancel()
    const timer = setTimeout(() => {
      cancel = whenRests(() => {
        stop()
        then()
      })
    }, STILL_MS)
    cancel = () => clearTimeout(timer)
  }
  addEventListener('scroll', wait, { passive: true })
  wait()
  return stop
}
