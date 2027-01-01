import { shownAt, type SubtitleFit } from './subtitle-fit.ts'

/** The subtitle delay (#1943): how much later than the file says the
 * subtitles show, in ms, saved per file so every device shows the same. The
 * Android player keeps the same steps and cap (TitlePlayback.kt). */

/** Source numbers and release names can repeat across different cuts.
 * Keep the same key when a late subtitle lookup supplies the hash. */
export function subtitleDelayKey(fileId: string | undefined, address: string) {
  return fileId || address
}

/** One press of − or + in the panel. */
export const DELAY_STEP = 100
/** One nudge from the player controls (#2642), for a scene that is off. */
export const NUDGE_STEP = 500
/** The most it moves either way. */
export const MAX_DELAY = 10_000

/** The delay after one `step` `by` (±1): within the cap. */
export const steppedDelay = (delay: number, by: -1 | 1, step = DELAY_STEP) =>
  Math.max(-MAX_DELAY, Math.min(MAX_DELAY, delay + by * step))

/** "0,0 s", "+0,3 s", "−1,2 s", as the Android panel says it. */
export function delayLabel(delay: number) {
  const seconds = Math.abs(delay / 1000).toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })
  return (delay > 0 ? '+' : delay < 0 ? '−' : '') + seconds + ' s'
}

/** Each moved cue's own times, as the file gave them. */
const own = new WeakMap<
  TextTrackCue,
  { start: number; end: number; delay: number; fit?: SubtitleFit }
>()

/** Moves every loaded cue of the element's subtitle tracks to `delay` from
 * its own time: the file's own tracks and the server's alike, none before the
 * film starts. Call it again when a track loads its cues; a cue already at
 * `delay` stays. */
export function applyDelay(
  tracks: TextTrackList,
  delay: number,
  fit?: SubtitleFit & { track: TextTrack },
) {
  for (const track of Array.from(tracks)) {
    if (track.kind !== 'subtitles' && track.kind !== 'captions') continue
    const correction = fit?.track === track ? fit : undefined
    for (const cue of Array.from(track.cues ?? [])) {
      const times = own.get(cue) ?? {
        start: cue.startTime,
        end: cue.endTime,
        delay: 0,
      }
      if (times.delay === delay && times.fit === correction) continue
      const { start, end } = moved(times, delay, correction)
      cue.startTime = start
      cue.endTime = end
      own.set(cue, { ...times, delay, fit: correction })
    }
  }
}

/** A line goes whole with the piece it starts in, and its length changes only
 * by the rate. One of a scene the film lacks has no length, so it never shows. */
function moved(
  { start, end }: { start: number; end: number },
  delay: number,
  fit: SubtitleFit = { ratio: 1, offset: 0 },
) {
  const { ratio, offset } = fit
  const shown = shownAt(fit, start * 1000)
  const from = (shown ?? start * 1000 * ratio + offset) + delay
  const length = shown === null ? 0 : (end - start) * 1000 * ratio
  return {
    start: Math.max(0, from / 1000),
    end: Math.max(0, (from + length) / 1000),
  }
}

/** Runs `change` with no line cut short (#5457): now when `track` shows none,
 * else as the ones on the screen go. What it returns gives the change up. */
export function betweenLines(
  video: HTMLVideoElement,
  track: TextTrack | undefined,
  change: () => void,
) {
  const showing = () => cuesAt(track, video.currentTime).shown
  const held = showing()
  if (!held.length) {
    change()
    return () => undefined
  }
  const check = () => {
    const now = showing()
    if (held.some((cue) => now.indexOf(cue) >= 0)) return
    cancel()
    change()
  }
  // The browser of a 2020 TV takes no `signal` here.
  const cancel = () => {
    track!.removeEventListener('cuechange', check)
    video.removeEventListener('timeupdate', check)
    video.removeEventListener('seeked', check)
  }
  track!.addEventListener('cuechange', check)
  video.addEventListener('timeupdate', check)
  video.addEventListener('seeked', check)
  return cancel
}

// Embedded and text-aligned cues have no original provider file to fit.
export function cueIntervals(track: TextTrack) {
  const pairs: number[][] = []
  let end = 0
  for (const cue of Array.from(track.cues ?? [])) {
    const times = own.get(cue)
    const start = Math.round((times?.start ?? cue.startTime) * 1000)
    const until = Math.round((times?.end ?? cue.endTime) * 1000)
    if (start < end || until <= start) continue
    pairs.push([start, until])
    end = until
  }
  return pairs
}

/** The cues `track` shows at `time`, and when the next change is. */
export function cuesAt(track: TextTrack | undefined, time: number) {
  const shown: VTTCue[] = []
  let next = Infinity
  for (const cue of Array.from(track?.cues ?? []) as VTTCue[]) {
    if (cue.startTime > time) next = Math.min(next, cue.startTime)
    else if (cue.endTime > time) {
      shown.push(cue)
      next = Math.min(next, cue.endTime)
    }
  }
  return { shown, next }
}

export function isDialogue(cue: VTTCue) {
  if (
    cue.vertical ||
    (cue.position !== 'auto' && Math.abs(cue.position - 50) >= 2)
  )
    return false
  if (cue.line === 'auto') return true
  return cue.snapToLines ? cue.line >= -3 && cue.line <= -1 : cue.line >= 75
}

/** Require half a second of uninterrupted playback within one known
 * dialogue cue, after synchronization. A selection says nothing about output. */
export function watchDialogue(
  video: HTMLVideoElement,
  absent: () => VTTCue | undefined,
  missing: () => void,
) {
  let previous: VTTCue | undefined
  let start = 0
  let end = 0
  let since = 0
  let last = 0
  const reset = () => {
    previous = undefined
  }
  const check = () => {
    const now = video.currentTime
    if (video.paused || video.ended || video.seeking || video.readyState < 3)
      return reset()
    const cue = absent()
    if (!cue?.text?.trim() || now < cue.startTime || now >= cue.endTime)
      return reset()
    if (
      previous !== cue ||
      cue.startTime !== start ||
      cue.endTime !== end ||
      now < last ||
      now - last > 0.5
    ) {
      previous = cue
      start = cue.startTime
      end = cue.endTime
      since = now
    }
    last = now
    if (now - since >= 0.5) {
      since = Infinity
      missing()
    }
  }
  const breaks = ['seeking', 'waiting', 'pause', 'emptied']
  for (const name of breaks) video.addEventListener(name, reset)
  video.addEventListener('timeupdate', check)
  return () => {
    for (const name of breaks) video.removeEventListener(name, reset)
    video.removeEventListener('timeupdate', check)
  }
}
