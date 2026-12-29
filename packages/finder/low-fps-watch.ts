import type { LowFps, PageFailure } from './failure-report.ts'

// Sustained UI frame drops outside the video player (#4420): measures frame
// durations only during active interaction, scrolling, or navigation windows
// (>= 2 s), ignoring idle frames, hidden tabs, and single-frame gaps > 500 ms.
// Emits at most one `page/low_fps` report per route per session when 1% low
// FPS drops below 30.

/** Below this 1% low FPS, the screen is considered sluggish. */
export const LOW_FPS_THRESHOLD = 30
/** Minimum accumulated active frame time before judging a window. */
export const MIN_WINDOW_MS = 2_000
/** Single-frame gaps longer than this (tab switch, suspend, idle) are ignored. */
export const MAX_GAP_MS = 500
/** How long rAF keeps sampling after each interaction or navigation event. */
export const ACTIVE_MS = 1_500
/** A frame that comes later than this after the one before it is late: one and
 * a half of a 60 Hz screen, as no browser says its own rate. */
const LATE_MS = 25

const INTERACTION_EVENTS = [
  'wheel',
  'pointerdown',
  'pointermove',
  'touchstart',
  'touchmove',
  'keydown',
] as const

const round1 = (n: number) => Math.round(n * 10) / 10

/** Computes 1% low FPS, mean FPS, worst frame time (ms), and window ms. */
function computeFps(
  frames: readonly number[],
  windowMs: number,
): Omit<LowFps, 'launch' | 'open'> {
  const sorted = [...frames].sort((a, b) => a - b)
  const p99Index = Math.max(0, Math.ceil(sorted.length * 0.99) - 1)
  const p99 = sorted[p99Index]!
  const worst = sorted[sorted.length - 1]!
  const totalMs = frames.reduce((sum, dt) => sum + dt, 0)
  return {
    low: round1(1000 / p99),
    mean: totalMs > 0 ? Math.round((frames.length * 1000) / totalMs) : 0,
    worst: Math.round(worst),
    ms: Math.round(windowMs),
    frames: frames.length,
    late: frames.filter((dt) => dt > LATE_MS).length,
  }
}

/** Pure active-window frame monitor. Feeds frame timestamps while active and
 * emits `page/low_fps` at most once per route per session. Its clock begins as
 * the page is launched, and the first screen was `opened` at that time. */
export function lowFpsWatch({
  opened,
  tell,
}: {
  opened: number
  tell: (failure: PageFailure) => void
}) {
  const reported = new Set<string>()
  let currentRoute: string | undefined
  let frames: number[] = []
  let windowMs = 0
  let last: number | undefined
  let openedAt = opened

  function resetWindow() {
    frames = []
    windowMs = 0
  }

  function evaluate(now: number) {
    if (!currentRoute || windowMs < MIN_WINDOW_MS || frames.length === 0) return
    const fps = computeFps(frames, windowMs)
    const route = currentRoute
    resetWindow()
    if (fps.low < LOW_FPS_THRESHOLD && !reported.has(route)) {
      reported.add(route)
      const launch = Math.round(now)
      const open = Math.round(now - openedAt)
      tell({
        operation: 'page',
        code: 'low_fps',
        route,
        fps: { ...fps, launch, open },
      })
    }
  }

  function pause() {
    resetWindow()
    last = undefined
  }

  function leave() {
    evaluate(last ?? 0)
    resetWindow()
    last = undefined
  }

  function frame(now: number, route: string | undefined, active = true) {
    if (!active || !route) return pause()
    if (route !== currentRoute) {
      leave()
      if (currentRoute) openedAt = now
      currentRoute = route
    }
    if (reported.has(route)) return pause()
    if (last === undefined) {
      last = now
      return
    }
    const dt = now - last
    last = now
    if (dt <= 0 || dt > MAX_GAP_MS) return
    frames.push(dt)
    windowMs += dt
    if (windowMs >= MIN_WINDOW_MS) evaluate(now)
  }

  return {
    frame,
    pause,
    leave,
    /** A screen opened at `now`, of the same route or of another. */
    opened(now: number) {
      openedAt = now
    },
  }
}

/** Drives `lowFpsWatch` from browser interaction events via rAF, stopping rAF
 * completely when idle, hidden, or playing video (zero idle CPU). */
export function watchLowFps({
  route,
  isPlaying,
  tell,
  activeMs = ACTIVE_MS,
}: {
  route: () => string | undefined
  isPlaying: () => boolean
  tell: (failure: PageFailure) => void
  activeMs?: number
}) {
  const watch = lowFpsWatch({ opened: performance.now(), tell })
  let activeUntil = 0
  let rafId: number | undefined

  function cancel() {
    if (rafId !== undefined) {
      cancelAnimationFrame(rafId)
      rafId = undefined
    }
  }

  function tick(now: number) {
    rafId = undefined
    if (document.hidden || isPlaying() || now > activeUntil) {
      watch.pause()
      return
    }
    watch.frame(now, route(), true)
    rafId = requestAnimationFrame(tick)
  }

  function active() {
    if (document.hidden || isPlaying()) return
    activeUntil = performance.now() + activeMs
    if (rafId === undefined) rafId = requestAnimationFrame(tick)
  }

  function visibility() {
    if (!document.hidden) return
    cancel()
    watch.pause()
  }

  function leave() {
    cancel()
    watch.leave()
  }

  const passive = { passive: true } as const
  const capturePassive = { capture: true, passive: true } as const
  window.addEventListener('scroll', active, capturePassive)
  for (const event of INTERACTION_EVENTS)
    window.addEventListener(event, active, passive)
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('pagehide', leave)

  return {
    /** Marks a navigation or programmatic animation window as active. */
    active,
    /** Another screen is there from now on. */
    opened: () => watch.opened(performance.now()),
    stop() {
      leave()
      window.removeEventListener('scroll', active, true)
      for (const event of INTERACTION_EVENTS)
        window.removeEventListener(event, active)
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', leave)
    },
  }
}
