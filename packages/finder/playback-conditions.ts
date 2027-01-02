import { observedRate } from './media-reading.ts'
import { measure, measuring } from './playback-start-guard.ts'
import type { Conditions } from './playback-start.ts'
import { startClock } from './start-intent.ts'

function movement() {
  let previous: number | undefined
  return (value?: number) => {
    const before = previous
    previous = Number.isFinite(value) ? value : undefined
    return before === undefined || previous === undefined || previous < before
      ? null
      : previous > before
  }
}

function reserve(video: HTMLVideoElement) {
  const ranges = video.buffered
  const at = video.currentTime
  if (!ranges || !Number.isFinite(at)) return null
  for (let i = 0; i < ranges.length; i++) {
    if (ranges.start(i) <= at && ranges.end(i) >= at) {
      const ms = Math.round((ranges.end(i) - at) * 1000)
      return ms <= 604_800_000 ? ms : null
    }
  }
  return 0
}

function selected(video: HTMLVideoElement) {
  // ASS is drawn outside TextTrackList. Only the presence of the selection matters.
  if (video.hasAttribute('data-styled-language')) return true
  if (!video.textTracks) return null
  for (let i = 0; i < video.textTracks.length; i++) {
    const track = video.textTracks[i]!
    // Finder draws hidden subtitle tracks itself.
    if (
      (track.kind === 'subtitles' || track.kind === 'captions') &&
      track.mode !== 'disabled'
    )
      return true
  }
  return false
}

function throughput(video: HTMLVideoElement) {
  const rate = observedRate(video)
  return rate !== null && rate >= 0 && rate <= 10_000_000_000
    ? Math.round(rate)
    : null
}

function atRisk(
  video: HTMLVideoElement,
  reserveMs: number | null,
  moving: boolean | null,
) {
  if (video.paused) return false
  return (
    video.readyState < 3 ||
    (reserveMs !== null && reserveMs < 3000) ||
    moving === false
  )
}

/** A risk is told each second for this long, and then as a quiet film until it
 * ends: three minutes of it filled the whole timeline (#6272). */
const RISK_MS = 30_000

// As in PlaybackTimeline.kt, defer the summary while earlier ticks could still
// precede it. Once an ordinal is reported it cannot be moved or reused.
// A quiet film is summed up each 10 s in the minute after its start or a risk,
// then each 60 s: every report carries the whole timeline, and at 10 s it lost
// the start after 29 minutes (#6272).
export function observeConditions(
  video: HTMLVideoElement & { webkitAudioDecodedByteCount?: number },
  record: (event: Conditions) => void,
) {
  const audio = movement()
  const picture = movement()
  let last = -Infinity
  let detailedUntil = startClock() + 5000
  const recent: Conditions[] = []
  let summary: Conditions | undefined
  const finish = () => {
    if (summary) record(summary)
    summary = undefined
    recent.length = 0
  }
  const drain = () => {
    summary = undefined
    for (const sample of recent) record(sample)
    recent.length = 0
  }
  const detail = () => {
    drain()
    detailedUntil = startClock() + 5000
  }
  let started = false
  let riskSince: number | undefined
  const tick = measuring(() => {
    const at = startClock()
    const reserveMs = measure(() => reserve(video)) ?? null
    const audioAdvancing = audio(
      measure(() => video.webkitAudioDecodedByteCount),
    )
    const videoAdvancing = picture(
      measure(() => {
        const quality = video.getVideoPlaybackQuality?.()
        return quality && quality.totalVideoFrames - quality.droppedVideoFrames
      }),
    )
    if (!video.paused) started = true
    if (!started || atRisk(video, reserveMs, videoAdvancing)) {
      riskSince ??= at
      if (at - riskSince < RISK_MS) detail()
    } else if (riskSince !== undefined) {
      if (at - riskSince >= RISK_MS) detail()
      riskSince = undefined
    }
    const sample: Conditions = {
      type: 'conditions',
      at,
      reserveMs,
      audioAdvancing,
      videoAdvancing,
      bytesPerSecond: measure(() => throughput(video)) ?? null,
      subtitles: measure(() => selected(video)) ?? null,
    }
    if (at <= detailedUntil) {
      record(sample)
      last = at
      return
    }
    if (at - last >= (at - detailedUntil < 60000 ? 10000 : 60000)) {
      // A throttled timer may skip a whole interval.
      if (summary) finish()
      summary = sample
      last = at
    }
    recent.push(sample)
    if (recent.length > (summary ? 5 : 4)) recent.shift()
    if (summary && recent[0] === summary) {
      record(summary)
      recent.shift()
      summary = undefined
    }
  })
  const timer = setInterval(tick, 1000)
  return {
    drain,
    detail,
    finish,
    stop: () => {
      clearInterval(timer)
      // Detaching can interrupt a continuing play. Normal exits already
      // committed just the summary via finish() before their terminal event.
      drain()
    },
  }
}
