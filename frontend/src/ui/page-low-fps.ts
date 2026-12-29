import type { AnyRouter } from '@tanstack/react-router'
import { playingNow, reportFailure } from '@filmes/finder/failure-report'
import { watchLowFps } from '@filmes/finder/low-fps-watch'

// Which screens of the site drop frames during active scrolling, interaction,
// or navigation (#4420): in the entry beside `page-openings.ts`, with zero
// idle CPU when the screen is still or while video plays.

/** Watches active UI frame times on `router` outside video playback; returns
 * how to stop. */
export function watchLowFpsOf(router: AnyRouter) {
  const watch = watchLowFps({
    route: () => router.state.matches.at(-1)?.routeId,
    isPlaying: () => playingNow() !== undefined,
    tell: (failure) => reportFailure(failure),
  })
  const stops = [
    router.subscribe('onBeforeNavigate', () => watch.active()),
    router.subscribe('onResolved', ({ pathChanged }) => {
      if (pathChanged) watch.opened()
      watch.active()
    }),
  ]
  return () => {
    watch.stop()
    for (const stop of stops) stop()
  }
}
