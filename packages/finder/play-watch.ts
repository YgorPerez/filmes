// What a play does that raises no error (#2926): where its seeks land and
// which tracks it turns to. The player reports what is not what was asked.

import type { FailureStep } from './failure-report'

/** The element says it just before it gets another stream of its file. A
 * `play()` of that same moment still counts: the browser drops its `play`
 * event with the old stream (#3502). */
export const STREAM_CHANGES = 'streamchange'

/** Seconds between where a seek was to land and where it did. */
const FAR = 5

/** Tells the seeks and track changes of `video`. `resuming` holds where the
 * player itself is sending it, which the browser may have cut to 0. */
export function watchPlay(
  video: HTMLVideoElement,
  resuming: { current?: number },
  note: (step: Omit<FailureStep, 'ago'>) => void,
  failed: (
    code:
      | 'seek_elsewhere'
      | 'subtitle_failed'
      | 'subtitle_parse'
      | 'subtitle_missing'
      | 'subtitle_render',
    track?: TextTrack,
  ) => void,
) {
  const stop = new AbortController()
  const on = (
    target: EventTarget | undefined,
    name: string,
    hear: (event: Event) => void,
  ) =>
    target?.addEventListener(name, hear, { signal: stop.signal, capture: true })

  let last = 0
  let seek: { to: number; lost: boolean; at: number } | undefined
  on(video, 'timeupdate', () => {
    if (video.seeking) return
    last = video.currentTime
    const to = resuming.current
    resuming.current = undefined
    // It plays without having gone where the player sent it.
    if (to !== undefined && Math.abs(last - to) > FAR) {
      note({ step: 'seek', reason: 'elsewhere', position: last })
      failed('seek_elsewhere')
    }
  })
  on(video, 'emptied', () => {
    seek = undefined
    last = 0
  })
  on(video, 'seeking', () => {
    const { seekable, duration, currentTime } = video
    // A file that takes no seek is sent to its start by any.
    const fixed = seekable?.length === 1 && seekable.end(0) === 0
    const to = resuming.current ?? currentTime
    seek = {
      to: Number.isFinite(duration) ? Math.min(to, duration) : to,
      lost: resuming.current === undefined && fixed && last > FAR,
      at: performance.now(),
    }
    resuming.current = undefined
    note({ step: 'seek', reason: 'asked', position: seek.to })
  })
  on(video, 'seeked', () => {
    if (!seek) return
    const { to, lost, at } = seek
    seek = undefined
    const position = video.currentTime
    const elsewhere = lost || Math.abs(position - to) > FAR
    note({
      step: 'seek',
      reason: elsewhere ? 'elsewhere' : 'landed',
      duration: Math.round(performance.now() - at),
      position,
    })
    if (elsewhere) failed('seek_elsewhere')
  })

  const { audioTracks, textTracks } = video as HTMLVideoElement & {
    audioTracks?: EventTarget &
      ArrayLike<{ enabled: boolean; language: string }>
  }
  const turned = (kind: string, language: () => string | undefined) => {
    let before = language()
    return () => {
      const now = language()
      if (now === before) return
      before = now
      note({ step: 'track', reason: kind, language: now ?? 'off' })
    }
  }
  on(
    audioTracks,
    'change',
    turned(
      'audio',
      () => Array.from(audioTracks ?? []).find((t) => t.enabled)?.language,
    ),
  )
  on(
    textTracks,
    'change',
    turned(
      'subtitle',
      () => Array.from(textTracks).find((t) => t.mode === 'showing')?.language,
    ),
  )
  // A subtitle's own error does not bubble, but the capture passes here. A
  // subtitle inside an HLS film has no file: Video.js writes its cues to a
  // `<track>` without `src`, and the browser says `error` as soon as it shows.
  on(video, 'error', ({ target }) => {
    if (
      target instanceof HTMLTrackElement &&
      target.hasAttribute('src') &&
      target.track.mode === 'showing'
    )
      failed('subtitle_failed', target.track)
  })
  on(video, 'load', ({ target }) => {
    if (
      target instanceof HTMLTrackElement &&
      target.track.mode === 'showing' &&
      target.track.cues?.length === 0
    )
      failed('subtitle_parse', target.track)
  })
  on(video, 'subtitle-missing', (event) => {
    const track = (event as CustomEvent<TextTrack>).detail
    if (track?.mode === 'showing') failed('subtitle_missing', track)
  })
  // It is asked for until it comes: a step of the play, no failure.
  on(video, 'subtitle-late', (event) => {
    const { detail } = event as CustomEvent<string>
    note({ step: 'track', reason: 'subtitle_late_' + detail })
  })
  on(video, 'subtitle-render-error', (event) => {
    const track = (event as CustomEvent<TextTrack>).detail
    if (track?.mode === 'showing') failed('subtitle_render', track)
  })
  return () => stop.abort()
}
