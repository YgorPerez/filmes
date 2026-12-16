// What sits over the web player's picture besides its controls: "Pular
// resumo" and "Pular abertura" from the episode's Marcadores (#1946), bottom
// right and up even while the controls fade, as a streaming service shows
// them, and the page's next-episode countdown, from where the credits start
// or, without a credits marker, at the end.
import { useCallback, useSyncExternalStore, type ReactNode } from 'react'
import type { EpisodeMarkers } from '@filmes/finder/web-player'
import { inCredits, skipAt } from '@filmes/finder/skip-markers'

/** The video's time, as it plays and as it seeks. */
function useMediaTime(video: HTMLVideoElement | null) {
  const subscribe = useCallback(
    (changed: () => void) => {
      video?.addEventListener('timeupdate', changed)
      video?.addEventListener('seeked', changed)
      return () => {
        video?.removeEventListener('timeupdate', changed)
        video?.removeEventListener('seeked', changed)
      }
    },
    [video],
  )
  return useSyncExternalStore(
    subscribe,
    () => video?.currentTime ?? 0,
    () => 0,
  )
}

function jump(video: HTMLVideoElement, to: number) {
  video.currentTime = to
}

/** The button, on its own. */
export function SkipButton({
  label,
  onSkip,
}: {
  label: string
  onSkip: () => void
}) {
  return (
    <button
      type="button"
      onClick={onSkip}
      className="absolute right-4 bottom-28 z-20 min-h-11 rounded-sm border border-fg/70 bg-scrim/70 px-5 text-control-m text-fg transition-colors hover:bg-fg hover:text-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fg @lg:right-6 @lg:bottom-36"
    >
      {label}
    </button>
  )
}

/** The skip on offer at the video's time, and the countdown (`children`)
 * once the credits start or the episode ended. */
export function OverPicture({
  video,
  markers,
  ended,
  children,
}: {
  video: HTMLVideoElement | null
  markers?: EpisodeMarkers
  ended?: boolean
  children?: ReactNode
}) {
  const time = useMediaTime(video)
  const skip = video && skipAt(markers, time)
  const countdown = children && (ended || inCredits(markers, time))
  return (
    <>
      {skip && (
        <SkipButton label={skip.label} onSkip={() => jump(video, skip.to)} />
      )}
      {countdown && (
        <div className="absolute right-4 bottom-32 z-30 w-[22rem] max-w-[calc(100%-2rem)]">
          {children}
        </div>
      )}
    </>
  )
}
