// What sits over the web player's picture besides its controls: "Pular
// resumo" and "Pular abertura" from the episode's Marcadores (#1946), up even
// while the controls fade, as a streaming service shows them, and the page's
// next-episode countdown, from where the credits start or, without a credits
// marker, at the end. In a narrow picture the skip is in the top bar, in the title's place.
import {
  useCallback,
  useEffect,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import type { EpisodeMarkers } from '@filmes/finder/web-player'
import { episodeLength, episodeSeconds } from '@filmes/finder/media-reading'
import { movesByItself } from '@filmes/finder/playback-start-watch'
import { episodeSkips, inCredits, skipAt } from '@filmes/finder/skip-markers'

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
  source,
  onSkip,
}: {
  label: string
  source?: string
  onSkip: () => void
}) {
  return (
    <button
      type="button"
      data-skip
      data-source={source}
      aria-description={source ? 'Fonte: ' + source : undefined}
      onClick={onSkip}
      className="absolute top-3 right-28 z-30 min-h-11 rounded-sm bg-scrim/50 px-3 @lg:top-auto @lg:right-4 @lg:bottom-32 @lg:px-5 text-control-m text-fg transition-colors hover:bg-scrim focus-visible:outline-2 focus-visible:outline-fg"
    >
      {label}
    </button>
  )
}

function useAutoSkip(
  video: HTMLVideoElement | null,
  markers: ReturnType<typeof episodeSkips> | undefined,
  autoSkip: boolean,
) {
  useEffect(() => {
    if (!autoSkip || !video || !markers) return
    const advance = () => {
      if (video.paused) return
      const segment = skipAt(markers, video.currentTime)
      if (!segment) return
      movesByItself(video)
      jump(video, segment.to)
    }
    // Markers can arrive after playback starts, or cover the very first frame.
    advance()
    video.addEventListener('playing', advance)
    video.addEventListener('timeupdate', advance)
    return () => {
      video.removeEventListener('playing', advance)
      video.removeEventListener('timeupdate', advance)
    }
  }, [video, markers, autoSkip])
}

/** The skip on offer at the video's time, and the countdown (`children`)
 * once the credits start or the episode ended. */
export function OverPicture({
  video,
  runtime,
  markers: candidates,
  autoSkip,
  ended,
  children,
}: {
  video: HTMLVideoElement | null
  runtime?: number | null
  markers?: EpisodeMarkers
  autoSkip: boolean
  ended?: boolean
  children?: ReactNode
}) {
  const time = useMediaTime(video)
  const short = video && episodeLength(video, runtime)
  const markers = short
    ? undefined
    : episodeSkips(
        candidates,
        video ? (episodeSeconds(video, runtime) ?? 0) : 0,
      )
  const skip = !autoSkip && video && skipAt(markers, time)
  useAutoSkip(video, markers, autoSkip)
  const countdown = children && !short && (ended || inCredits(markers, time))
  return (
    <>
      {skip && (
        <SkipButton
          label={skip.label}
          source={skip.source}
          onSkip={() => jump(video, skip.to)}
        />
      )}
      {/* Only what is drawn takes a tap: beside it are the controls. */}
      {countdown && (
        <div
          className="pointer-events-none absolute inset-x-2 z-30 overflow-y-auto *:pointer-events-auto @lg:right-4 @lg:left-auto @lg:w-[22rem]"
          style={{
            bottom: 'clamp(0.5rem, 100% - 16rem, 8rem)',
            maxHeight: 'min(15.5rem, 100% - 1rem)',
          }}
        >
          {children}
        </div>
      )}
    </>
  )
}
