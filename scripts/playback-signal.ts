// Normalized stereo PCM. Five milliseconds resolves a short pulse while
// retaining several cycles of the synthetic reference tones.
export const blockMs = 5
const samples = 48 * blockMs

export type Stereo = { left: Float32Array; right: Float32Array }
export type Pulse = {
  mediaMs: number
  atMs: number
  durationMs: number
  channel: keyof Stereo
  hz: number
}

export function inspectSignal(pcm: Stereo, durationMs: number) {
  const length = Math.round(durationMs * 48)
  if (length <= 0 || pcm.left.length !== length || pcm.right.length !== length)
    return null
  let clicks = 0
  let clippedSamples = 0
  let audible = 0
  for (const channel of [pcm.left, pcm.right]) {
    for (const [i, sample] of channel.entries()) {
      if (!Number.isFinite(sample)) return null
      if (Math.abs(sample) >= 0.999) clippedSamples++
      if (Math.abs(sample) > 0.01) audible++
      if (i && Math.abs(sample - channel[i - 1]) > 0.7) clicks++
    }
  }
  return { clicks, clippedSamples, silent: audible === 0 }
}

// Project onto both phases so a capture need not start at a zero crossing.
function magnitude(channel: Float32Array, start: number, hz: number) {
  let sine = 0
  let cosine = 0
  const step = (2 * Math.PI * hz) / 48000
  for (let i = 0; i < samples; i++) {
    const value = channel[start + i]
    sine += value * Math.sin(i * step)
    cosine += value * Math.cos(i * step)
  }
  return (2 * Math.hypot(sine, cosine)) / samples
}

export function measurePulse(
  pcm: Stereo,
  pulse: Pulse,
  fromMs: number,
  untilMs: number,
) {
  let onsetMs: number | null = null
  let presentMs = 0
  let swappedMs = 0
  let silentMs = 0
  const other = pulse.channel === 'left' ? 'right' : 'left'
  const end = Math.min(pcm.left.length, Math.round(untilMs * 48))
  for (let i = Math.round(fromMs * 48); i + samples <= end; i += samples) {
    const expected = magnitude(pcm[pulse.channel], i, pulse.hz)
    const opposite = magnitude(pcm[other], i, pulse.hz)
    if (Math.max(expected, opposite) >= 0.08) {
      onsetMs ??= i / 48
      presentMs += blockMs
      if (opposite > expected * 2) swappedMs += blockMs
    }
  }
  const start = Math.round((onsetMs ?? pulse.atMs) * 48)
  const stop = Math.min(end, start + Math.round(pulse.durationMs * 48))
  for (let i = start; i + samples <= stop; i += samples) {
    if (
      [pcm.left, pcm.right].every((channel) =>
        channel
          .subarray(i, i + samples)
          .every((value) => Math.abs(value) <= 0.01),
      )
    )
      silentMs += blockMs
  }
  return {
    onsetMs,
    silentMs,
    swappedMs,
    lostMs: Math.max(0, pulse.durationMs - presentMs),
  }
}
