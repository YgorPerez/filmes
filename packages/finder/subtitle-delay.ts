/** The subtitle delay (#1943): how much later than the file says the
 * subtitles show, in ms, saved per file so every device shows the same. The
 * Android player keeps the same steps and cap (TitlePlayback.kt). */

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
  { start: number; end: number; at: number; ratio: number }
>()

/** Moves every loaded cue of the element's subtitle tracks to `delay` from
 * its own time: the file's own tracks and the server's alike, none before the
 * film starts. Call it again when a track loads its cues; a cue already at
 * `delay` stays. */
export function applyDelay(
  tracks: TextTrackList,
  delay: number,
  fit?: { track: TextTrack; ratio: number; offset: number },
) {
  for (const track of Array.from(tracks)) {
    if (track.kind !== 'subtitles' && track.kind !== 'captions') continue
    const correction = fit?.track === track ? fit : undefined
    const ratio = correction?.ratio ?? 1
    const at = delay + (correction?.offset ?? 0)
    for (const cue of Array.from(track.cues ?? [])) {
      const times = own.get(cue) ?? {
        start: cue.startTime,
        end: cue.endTime,
        at: 0,
        ratio: 1,
      }
      if (times.at === at && times.ratio === ratio) continue
      const move = (time: number) =>
        Math.max(0, (time * 1000 * ratio + at) / 1000)
      cue.startTime = move(times.start)
      cue.endTime = move(times.end)
      own.set(cue, { ...times, at, ratio })
    }
  }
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
