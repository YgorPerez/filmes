import {
  CandidatePace,
  compareCaptions,
  type PreviewEvidence,
} from './slow-file.ts'
import { entersMoving } from './playback-start-watch.ts'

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
  continuousAudio?: boolean
  track?: (element: HTMLVideoElement) => TextTrack | undefined
}

function captionsAt(track: TextTrack, atMs: number) {
  const cues = Array.from(track.cues ?? [])
    .filter((cue) => cue.startTime * 1000 <= atMs && cue.endTime * 1000 > atMs)
    .map((cue) => ({
      start: Math.round(cue.startTime * 1000),
      end: Math.round(cue.endTime * 1000),
      text: (cue as VTTCue).text ?? '',
    }))
  return { language: track.language, cues }
}

/** Between two lines there is nothing to compare: a later frame has one. */
const showsLine = ({ cues }: { cues: unknown[] }) => cues.length > 0

/** Another voice than the film's, whatever else one of them lacks. */
const speaksOther = ({ role, language }: PreviewEvidence, original: string) =>
  (role !== '' && role !== 'original') ||
  (language !== '' && language !== original)

/** Nothing of it was read this time, and another time may bring it. */
const isUnread = (said: PreviewEvidence | null) => !said?.samples.length

/** What a file lacks in its header it lacks for good. */
const lacksProof = (said: PreviewEvidence | null) =>
  Boolean(said && (!said.edition.trim() || !said.role))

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
  let rejected = false
  /** What these two files are, whenever they are compared: one of another
   * voice, or that nothing will prove. What only failed now is no outcome. */
  let outcome: 'voice' | 'unproven' | undefined
  let ready = false
  let promoted = false
  const frames: (number | undefined)[] = []
  /** What each of the two said, once both did. */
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
  const timer = setTimeout(stop, 2500)
  work.signal.addEventListener('abort', () => {
    clearTimeout(timer)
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
  function listen(
    target: EventTarget | undefined,
    name: string,
    handler = stop,
  ) {
    if (!target?.addEventListener) return
    target.addEventListener(name, handler)
    work.signal.addEventListener('abort', () =>
      target.removeEventListener(name, handler),
    )
  }
  for (const [index, element] of elements.entries()) {
    listen(element, 'emptied')
    listen(element.textTracks, 'change')
    listen((element as { audioTracks?: EventTarget }).audioTracks, 'change')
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
  listen(film, 'seeking')
  listen(film, 'pause')
  listen(film, 'ratechange', () => {
    if (film.playbackRate !== speed) stop()
  })
  const at = Math.round(start * 1000)
  const play = () =>
    video.play().catch((error: unknown) => {
      if (work.signal.aborted) throw error
      return video.play()
    })
  void Promise.all([
    // A player may refuse once, as when something else interrupts it.
    play().catch(() => {
      if (work.signal.aborted) return
      console.warn('alignment_preview_play_failed')
      rejected = true
      stop()
    }),
    read(film, at, work.signal).then((said) => {
      if (work.signal.aborted) return said
      if (lacksProof(said)) outcome = 'unproven'
      if (outcome || isUnread(said)) stop()
      return said
    }),
    read(video, at, work.signal),
  ]).then(
    ([, first, next]) => {
      if (work.signal.aborted) return
      evidence = [first, next]
      if (next && speaksOther(next, original)) outcome = 'voice'
      else if (lacksProof(next) || (next && next.edition !== first?.edition))
        outcome = 'unproven'
      if (outcome || isUnread(next)) stop()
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
    get rejected() {
      return rejected
    },
    promote(current: Alignment) {
      if (film !== current.film || original !== current.original) return false
      if (outcome) return outcome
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
        if (!file || (current.continuousAudio && !file.continuousPcm))
          return null
        const track = selected(element)
        if (track === null || tracks[index] !== track) return null
        if (!track) return file
        if (!track.cues) return null
        return { ...file, captions: captionsAt(track, atMs) }
      })
      const [here, there] = pair
      if (here?.captions && !showsLine(here.captions)) return
      if (check(place, here!, there!) !== 'aligned') {
        // One that does not even match itself, as in silence or a black picture,
        // proves nothing of the other. Nor do lines that did not come.
        const sure = [here!, there!].every(
          (each) => check(place, each, each) === 'aligned',
        )
        if (!sure || Boolean(here?.captions) !== Boolean(there?.captions))
          return false
        return 'unproven'
      }
      // A displayed frame can lag behind both media clocks. Recheck the
      // actual lines at each playhead immediately before transferring sound.
      const now = film.currentTime * 1000
      const [active, next] = tracks
      if (active?.cues && next?.cues) {
        const line = captionsAt(active, now)
        if (!showsLine(line)) return
        const other = captionsAt(next, video.currentTime * 1000)
        if (compareCaptions(now, line, other) !== 'aligned') return 'unproven'
      }
      const muted = film.muted
      video.volume = film.volume
      film.muted = true
      video.muted = muted
      promotedVideos.add(video)
      entersMoving(video)
      promoted = true
      stop()
      return true
    },
  }
}
