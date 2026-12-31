// The seek bar's frames (#1948), which the Motor on this computer makes. Each
// one is read far from where the film plays, so they wait until the film can
// spare the network, and those of one source stay for the next (#3726).

import { useEffect, useEffectEvent, useState } from 'react'
import { pause } from './local-reading'
import {
  knownLocalService,
  seekThumbnails,
  type LocalService,
  type SeekThumbnail,
} from './local-service'
import { heldUntil } from './playback-recovery'
import { browserStorage } from './settings'

/** How long the player waits before asking the Motor again for the frames
 * it is still making. */
const POLL_MS = 5_000
/** How often it looks whether the film can spare the network. */
const LOOK_MS = 500
/** Seconds of film held ahead from which it can. */
const SPARE_SECONDS = 20
/** Seconds between the durations of two files of the same cut. */
const SAME_CUT = 2

type Kept = SeekThumbnail & { duration: number }

/** The frames of the files a title played, for its next one. */
export type KeptThumbnails = {
  frames: Kept[]
  keep: (duration: number, frames: SeekThumbnail[], interval: number) => void
}

/** The kept frames of a file as long as `duration`. */
const ofCut = (kept: Kept[], duration: number) =>
  kept.filter((frame) => Math.abs(frame.duration - duration) <= SAME_CUT)

/** Keeps the frames of the files of `title` (a film or an episode) that play
 * one after the other. */
export function useKeptThumbnails(title: string): KeptThumbnails {
  const [kept, setKept] = useState({ title, frames: [] as Kept[] })
  return {
    frames: kept.title === title ? kept.frames : [],
    keep: (duration, frames, interval) =>
      setKept((now) => {
        // Each new frame takes the place of the one that stood there.
        const replaced = (old: SeekThumbnail) =>
          frames.some(
            (frame) => Math.abs(frame.startTime - old.startTime) < interval / 2,
          )
        const before = now.title === title ? ofCut(now.frames, duration) : []
        return {
          title,
          frames: [
            ...before.filter((old) => !replaced(old)),
            ...frames.map((frame) => ({ ...frame, duration })),
          ].sort((a, b) => a.startTime - b.startTime),
        }
      }),
  }
}

/** Whether the film can spare the network: it holds enough ahead, or all it
 * will hold for now. The browser never says the second of a stream the page
 * feeds it (`blob:`). */
export function spares(video: HTMLVideoElement) {
  if (video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) return false
  const { buffered, currentTime, currentSrc, duration, networkState } = video
  const until = heldUntil(buffered, currentTime)
  return (
    until - currentTime >= SPARE_SECONDS ||
    until >= duration - 1 ||
    (networkState === HTMLMediaElement.NETWORK_IDLE &&
      !currentSrc.startsWith('blob:'))
  )
}

/** The seek-bar thumbnails of the file at `url`, from the Motor on this
 * computer, when this browser found it before (a torrent played through it):
 * for that torrent or a Real-Debrid link. More come as the Motor makes them.
 * Until then, those `kept` from the title's earlier files of the same cut.
 * None without the Motor: the bar shows only the time. */
export function useSeekThumbnails(
  video: HTMLVideoElement | null,
  url: string | undefined,
  duration: number,
  { frames, keep }: KeptThumbnails,
): SeekThumbnail[] {
  const length = Number.isFinite(duration) ? Math.floor(duration) : 0
  const tell = useEffectEvent(keep)
  useEffect(() => {
    if (!video || !url || length <= 0) return
    const stop = new AbortController()
    const { signal } = stop
    async function poll(service: LocalService, film: HTMLVideoElement) {
      // The Motor makes them all once asked, and takes no pause.
      while (!signal.aborted && !spares(film)) await pause(LOOK_MS, signal)
      while (!signal.aborted) {
        const sheet = await seekThumbnails(service, url as string, length)
        if (signal.aborted || !sheet) return
        tell(length, sheet.frames, sheet.interval)
        if (sheet.done) return
        await pause(POLL_MS, signal)
      }
    }
    void knownLocalService(browserStorage()).then((service) => {
      if (service) void poll(service, video)
    })
    return () => stop.abort()
  }, [video, url, length])
  return length > 0 ? ofCut(frames, length) : []
}
