import { watchConnection } from './playback-outcome.ts'
import { CandidatePace, type PreviewEvidence } from './slow-file.ts'

export type ReadAlignment = ((
  video: HTMLVideoElement,
  atMs: number,
  signal: AbortSignal,
) => Promise<PreviewEvidence | null>) & {
  allowed?: (video: HTMLVideoElement, atMs: number) => boolean
}

const promotedVideos = new WeakSet<HTMLVideoElement>()

/** A running preview already owns the clock. Do not seek back to the last
 * periodic checkpoint when React attaches its foreground controls. */
export const continuesPlaying = (video: HTMLVideoElement) =>
  promotedVideos.delete(video)

export type Alignment = {
  film: HTMLVideoElement
  original: string
  read: ReadAlignment
  track?: (element: HTMLVideoElement) => TextTrack | undefined
}

// Only the foreground owns progress and sound. Keep the second decoder muted
// until both elements actually present the same frame in the decoded window.
export function alignedPlayback(
  { film, original, read, track }: Alignment,
  video: HTMLVideoElement,
  signal: AbortSignal,
  revisit?: () => void,
) {
  const work = new AbortController()
  const stop = () => work.abort()
  signal.addEventListener('abort', stop, { once: true })
  const start = film.currentTime
  const speed = film.playbackRate
  const urls = [film.currentSrc, video.currentSrc]
  let ready = false
  let promoted = false
  const frames: (number | undefined)[] = []
  let evidence: (PreviewEvidence | null)[] = []
  const elements = [film, video]
  const selected = (element: HTMLVideoElement) => {
    if (track) return track(element)
    const visible = Array.from(element.textTracks ?? []).filter(
      (item) => item.mode === 'showing',
    )
    return visible.length > 1 ? null : visible[0]
  }
  const tracks = elements.map(selected)
  const disconnect = watchConnection(stop)
  const timer = setTimeout(stop, 2500)
  work.signal.addEventListener('abort', () => {
    clearTimeout(timer)
    disconnect()
    signal.removeEventListener('abort', stop)
    if (!promoted) {
      video.pause()
      video.playbackRate = speed
    }
    evidence = []
  })
  video.muted = true
  video.playbackRate = speed
  if (video.currentTime !== start) video.currentTime = start
  for (const [index, element] of elements.entries()) {
    const options = { signal: work.signal }
    element.addEventListener('emptied', stop, options)
    element.addEventListener(
      'ratechange',
      () => {
        if (element === film && element.playbackRate !== speed) stop()
      },
      options,
    )
    element.textTracks?.addEventListener('change', stop, options)
    const audio = (element as { audioTracks?: EventTarget }).audioTracks
    audio?.addEventListener?.('change', stop, options)
    const frame: VideoFrameRequestCallback = (_, metadata) => {
      if (work.signal.aborted) return
      frames[index] = Math.round(metadata.mediaTime * 1000)
      // Seeking starts two independent media clocks a few ms apart. Correct
      // only the muted clock, then require a match at normal speed.
      if (element === video) {
        const drift = film.currentTime - video.currentTime
        const rate =
          Math.abs(drift) < 0.001
            ? speed
            : speed + Math.max(-0.25, Math.min(0.25, drift * 4))
        if (video.playbackRate !== rate) video.playbackRate = rate
      }
      id = element.requestVideoFrameCallback(frame)
    }
    let id = element.requestVideoFrameCallback(frame)
    work.signal.addEventListener('abort', () =>
      element.cancelVideoFrameCallback(id),
    )
  }
  film.addEventListener('seeking', stop, { signal: work.signal })
  film.addEventListener('pause', stop, { signal: work.signal })
  const at = Math.round(start * 1000)
  void Promise.all([
    video.play(),
    read(film, at, work.signal),
    read(video, at, work.signal),
  ]).then(
    ([, first, next]) => {
      if (work.signal.aborted) return
      evidence = [first, next]
      if (!first || !next) stop()
      else ready = true
    },
    () => {
      if (!work.signal.aborted) console.warn('alignment_decode_failed')
      stop()
    },
  )
  if (revisit && typeof requestAnimationFrame === 'function') {
    const check = () => {
      if (work.signal.aborted) return
      if (ready && !video.seeking) revisit()
      if (!work.signal.aborted) id = requestAnimationFrame(check)
    }
    let id = requestAnimationFrame(check)
    work.signal.addEventListener('abort', () => cancelAnimationFrame(id))
  }
  return {
    stop,
    take(current: Alignment) {
      if (film !== current.film || original !== current.original) return false
      if (work.signal.aborted) return false
      if (film.currentTime - start > 2) return false
      const [atMs, other] = frames
      if (
        Math.abs(film.currentTime - video.currentTime) <= 0.001 &&
        video.playbackRate !== speed
      )
        video.playbackRate = speed
      if (!ready || atMs === undefined || other === undefined) return
      if (
        atMs !== other ||
        atMs <= at ||
        Math.abs(film.currentTime * 1000 - atMs) > 250 ||
        Math.abs(film.currentTime - video.currentTime) > 0.001
      )
        return
      if (
        !video.muted ||
        elements.some(
          (element, i) =>
            element.currentSrc !== urls[i] ||
            element.paused ||
            element.ended ||
            element.seeking ||
            element.error ||
            element.playbackRate !== speed ||
            element.readyState < HTMLMediaElement.HAVE_FUTURE_DATA,
        )
      )
        return false
      const place = { atMs, original, revision: 0, network: '', extraBytes: 0 }
      const check = new CandidatePace().preview(place)
      const pair = elements.map((element, index) => {
        const file = evidence[index]
        if (!file) return null
        const track = selected(element)
        if (track === null || tracks[index] !== track) return null
        if (!track) return file
        if (!track.cues) return null
        const cues = Array.from(track.cues)
          .filter(
            (cue) => cue.startTime * 1000 <= atMs && cue.endTime * 1000 > atMs,
          )
          .map((cue) => ({
            start: Math.round(cue.startTime * 1000),
            end: Math.round(cue.endTime * 1000),
            text: (cue as VTTCue).text ?? '',
          }))
        return { ...file, captions: { language: track.language, cues } }
      })
      if (check(place, pair[0]!, pair[1]!) !== 'aligned') return false
      const muted = film.muted
      video.volume = film.volume
      film.muted = true
      video.muted = muted
      promotedVideos.add(video)
      promoted = true
      stop()
      return true
    },
  }
}
