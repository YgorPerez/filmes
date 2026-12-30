import {
  blockMs,
  inspectSignal,
  measurePulse,
  type Pulse,
  type Stereo,
} from './playback-signal.ts'

type Frame = { frameId: number; atMs: number; mediaMs: number; flash: boolean }
type Cue = { atMs: number; mediaMs: number; durationMs: number }
type Reference = {
  version: 1
  origin: 'first-frame'
  frames: readonly Frame[]
  tones: readonly Pulse[]
  cues: readonly Cue[]
  durationMs: number
}

export type SyncTrial = {
  action: 'play' | 'pause' | 'seek' | 'switch' | 'resume'
  atMs: number
  mediaMs: number
  durationMs: number
  uncertaintyMs: number
  original: 'verified' | 'dub' | 'unknown'
  ptBR: 'available' | 'absent' | 'unknown'
  frames: readonly Frame[]
  pcm?: Stereo
  active?: readonly Cue[]
  visible?: readonly Cue[]
}

function nearest(frames: readonly Frame[], mediaMs: number) {
  return frames.reduce<Frame | undefined>(
    (best, frame) =>
      !best ||
      Math.abs(frame.mediaMs - mediaMs) < Math.abs(best.mediaMs - mediaMs)
        ? frame
        : best,
    undefined,
  )
}

function cueTiming(
  cues: readonly Cue[] | undefined,
  expected: Cue,
  atMs: number,
  exitAtMs = atMs + expected.durationMs,
) {
  const cue = cues?.find((item) => item.mediaMs === expected.mediaMs)
  if (
    !cue ||
    !Number.isFinite(cue.atMs) ||
    !Number.isFinite(cue.durationMs) ||
    cue.durationMs <= 0
  )
    return null
  const entryMs = cue.atMs - atMs
  return { entryMs, exitMs: cue.atMs + cue.durationMs - exitAtMs }
}

/**
 * Reproduce with pnpm exec vp test run scripts/playback-sync.test.ts.
 * Supply one uninterrupted 1x window per action. atMs is monotonic from
 * the first frame, mediaMs is the requested position. Provide complete
 * 48 kHz PCM starting at atMs and captured frame IDs, including repeated
 * observations while paused. Omit PCM on capture gaps, never zero-fill.
 *
 * Use separated synthetic pulses with quiet guard bands. The detector
 * searches to the midpoint between pulses. Offsets beyond that boundary
 * are ambiguous. The 20 ms lab tolerance includes a guard for capture
 * uncertainty and block resolution. Clicks count abrupt sample edges.
 * Match visible intervals to reference cue mediaMs before calling.
 * Neither active metadata nor tones prove rendering or track identity.
 * Digital evidence cannot certify the physical display or speakers.
 */
export function playbackSync(reference: Reference, trial: SyncTrial) {
  const { action, mediaMs, atMs, durationMs, uncertaintyMs, pcm } = trial
  const paused = action === 'pause'
  const failures = new Set<string>()
  const gaps = new Set<string>()
  const toleranceMs = 20
  const frames = trial.frames.filter(
    (frame, i) =>
      frame.atMs >= atMs &&
      frame.atMs < atMs + durationMs &&
      (!i || frame.atMs > trial.frames[i - 1].atMs) &&
      Number.isFinite(frame.mediaMs) &&
      Number.isSafeInteger(frame.frameId),
  )
  if (frames.length !== trial.frames.length) gaps.add('invalid-frame')
  if (
    ![atMs, mediaMs, uncertaintyMs, durationMs].every(
      (value) => Number.isFinite(value) && value >= 0,
    ) ||
    durationMs <= 0 ||
    uncertaintyMs > toleranceMs ||
    (!paused && mediaMs + durationMs > reference.durationMs)
  )
    gaps.add('invalid-window')
  function check(value: number, reason: string, margin = uncertaintyMs) {
    if (Math.abs(value) > toleranceMs + margin) failures.add(reason)
    else if (Math.abs(value) + margin > toleranceMs)
      gaps.add('timing-uncertain')
  }

  const positionErrorMs = frames.length ? frames[0].mediaMs - mediaMs : null
  if (positionErrorMs === null) gaps.add('picture-missing')
  else check(positionErrorMs, 'position')
  if (frames.length && frames[0].atMs - atMs > toleranceMs)
    gaps.add('start-unobserved')
  if (paused) {
    if (
      frames.length < 2 ||
      frames[frames.length - 1].atMs < atMs + durationMs - toleranceMs
    )
      gaps.add('pause-coverage')
    if (
      frames.some(
        (frame) =>
          frame.frameId !== frames[0].frameId ||
          frame.mediaMs !== frames[0].mediaMs,
      )
    )
      failures.add('picture-advanced')
  }
  const signal = pcm && inspectSignal(pcm, durationMs)
  if (!signal) gaps.add('pcm-missing-or-invalid')
  else {
    if (signal.clicks) failures.add('click')
    if (signal.clippedSamples) failures.add('clipping')
    if (paused && !signal.silent) failures.add('pause-audio')
  }
  if (trial.original === 'dub') failures.add('dub')
  else if (trial.original !== 'verified') gaps.add('original-unverified')

  const inside = (event: Cue) =>
    !paused &&
    event.mediaMs >= mediaMs &&
    event.mediaMs + event.durationMs <= mediaMs + durationMs
  const flashes = reference.frames.filter(
    (frame) =>
      frame.flash &&
      frame.mediaMs >= mediaMs &&
      frame.mediaMs < mediaMs + durationMs,
  )
  function pictureAt(time: number) {
    const flash = nearest(flashes, time)
    const picture =
      flash &&
      frames.find((frame) => frame.flash && frame.frameId === flash.frameId)
    if (!flash || !picture) {
      gaps.add('flash-missing')
      return null
    }
    const errorMs = picture.atMs - atMs - (flash.mediaMs - mediaMs)
    check(errorMs, 'picture-timing')
    check(picture.mediaMs - flash.mediaMs, 'picture-position')
    return { frameId: flash.frameId, atMs: picture.atMs, errorMs }
  }
  const tones = reference.tones
    .filter(inside)
    .map((tone) => ({ ...tone, atMs: tone.mediaMs - mediaMs }))
  if (!paused && !tones.length) gaps.add('no-reference-pulse')
  const pulses = tones.map((tone, i) => {
    const picture = pictureAt(tone.mediaMs)
    const from = i
      ? (tones[i - 1].atMs + tones[i - 1].durationMs + tone.atMs) / 2
      : 0
    const until =
      i + 1 < tones.length
        ? (tone.atMs + tone.durationMs + tones[i + 1].atMs) / 2
        : durationMs
    const audio = pcm && signal ? measurePulse(pcm, tone, from, until) : null
    if (audio) {
      if (audio.swappedMs) failures.add('swapped')
      if (audio.silentMs) failures.add('silence')
      if (audio.onsetMs === null || audio.lostMs >= blockMs)
        failures.add('tone-loss')
    }
    const onsetAtMs = audio?.onsetMs == null ? null : atMs + audio.onsetMs
    const offsetMs =
      picture && onsetAtMs !== null
        ? onsetAtMs - (atMs + tone.atMs + picture.errorMs)
        : null
    if (offsetMs !== null)
      check(offsetMs, 'audio-sync', Math.max(blockMs, uncertaintyMs))
    return {
      mediaMs: tone.mediaMs,
      frameId: picture?.frameId,
      flashAtMs: picture?.atMs,
      expectedAtMs: atMs + tone.atMs,
      audio,
      onsetAtMs,
      offsetMs,
    }
  })
  const first = pulses[0]?.offsetMs
  const last = pulses.at(-1)?.offsetMs
  const driftMs =
    pulses.length > 1 &&
    pulses[0].frameId !== pulses.at(-1)?.frameId &&
    first != null &&
    last != null
      ? last - first
      : null
  if (!paused && driftMs === null) gaps.add('drift-unavailable')
  if (driftMs !== null)
    check(driftMs, 'drift', 2 * Math.max(blockMs, uncertaintyMs))

  const cues = reference.cues.filter(inside).map((cue) => {
    const expectedAtMs = atMs + cue.mediaMs - mediaMs
    const active = cueTiming(trial.active, cue, expectedAtMs)
    const picture = pictureAt(cue.mediaMs)
    const exitPicture = pictureAt(cue.mediaMs + cue.durationMs)
    const visible =
      picture && exitPicture
        ? cueTiming(
            trial.visible,
            cue,
            expectedAtMs + picture.errorMs,
            expectedAtMs + cue.durationMs + exitPicture.errorMs,
          )
        : null
    if (trial.ptBR === 'available') {
      if (!visible) gaps.add('rendering-unobserved')
      else {
        check(visible.entryMs, 'cue-entry')
        check(visible.exitMs, 'cue-exit')
      }
    }
    return { mediaMs: cue.mediaMs, expectedAtMs, active, visible }
  })
  if (!paused && trial.ptBR === 'available' && !cues.length)
    gaps.add('no-reference-cue')
  if (trial.ptBR === 'unknown') gaps.add('subtitle-availability')
  return {
    version: 1,
    origin: reference.origin,
    source: 'synthetic',
    action,
    atMs,
    mediaMs,
    durationMs,
    toleranceMs,
    uncertaintyMs,
    blockMs,
    positionErrorMs,
    original: trial.original,
    ptBR: trial.ptBR,
    signal: signal ?? null,
    pulses,
    driftMs,
    cues,
    coverage: {
      frames: frames.length,
      paired: pulses.filter((pulse) => pulse.offsetMs !== null).length,
      rendered: cues.filter((cue) => cue.visible).length,
    },
    verdict: failures.size ? 'failed' : gaps.size ? 'inconclusive' : 'passed',
    failures: [...failures],
    gaps: [...gaps],
  }
}
