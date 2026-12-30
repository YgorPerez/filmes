import type { SyncTrial } from '../playback-sync.ts'
import {
  channels,
  cueStarts,
  frequencies,
  rates,
  writeAudioLibrary,
} from './fixture.ts'

export { writeAudioLibrary }

// Each window starts at the corresponding second on the media clock.
// Supply interleaved signed 16-bit samples before downmixing or resampling.
type Window = Pick<SyncTrial, 'original' | 'ptBR'> & {
  rate: number
  pcm?: Int16Array
  visible?: { startMs: number; endMs: number }
}

// A 10 ms block contains whole cycles of every marker, including LFE.
// Projection rejects unrelated tones even in the right time slot.
function detect(pcm: Int16Array, block: number, slot: number) {
  const step = (2 * Math.PI * frequencies[slot]) / (100 * block)
  const energy = channels.map(() => [] as number[])
  for (let frame = 0; frame < 16; frame++) {
    const start = (16 * slot + frame) * block
    for (const [channel, hits] of energy.entries()) {
      let sine = 0
      let cosine = 0
      for (let i = 0; i < block; i++) {
        const sample = pcm[(start + i) * channels.length + channel]
        sine += sample * Math.sin(step * i)
        cosine += sample * Math.cos(step * i)
      }
      if (Math.hypot(sine, cosine) > 3000 * block) hits.push(frame)
    }
  }
  const heard = channels.filter((_, i) => energy[i].length > 0)
  const hits =
    heard.length === 1 ? energy[channels.indexOf(heard[0])] : energy[slot]
  return {
    expected: channels[slot],
    heard,
    offsetMs: hits.length ? (hits[0] - 4) * 10 : null,
    lostMs: Math.max(0, 7 - hits.length) * 10,
  }
}

function cueOffsets(
  window: Window,
  i: number,
  failures: Set<string>,
  gaps: Set<string>,
) {
  const cue = window.visible
  let offsets = null
  if (window.ptBR === 'unknown') gaps.add('subtitle-availability')
  if (window.ptBR === 'available') {
    if (
      !cue ||
      !Number.isFinite(cue.startMs) ||
      !Number.isFinite(cue.endMs) ||
      cue.endMs <= cue.startMs
    )
      gaps.add('rendering-unobserved')
    else {
      offsets = {
        entryMs: cue.startMs - cueStarts[i],
        exitMs: cue.endMs - cueStarts[i] - 500,
      }
      if (Math.abs(offsets.entryMs) > 20) failures.add('cue-entry')
      if (Math.abs(offsets.exitMs) > 20) failures.add('cue-exit')
    }
  }
  return offsets
}

export function inspectAudio(windows: readonly Window[]) {
  const failures = new Set<string>()
  const gaps = new Set<string>()
  const segments = rates.map((rate, i) => {
    const window = windows[i]
    if (!window) {
      gaps.add('missing-window')
      return null
    }
    if (window.original === 'dub') failures.add('dub')
    else if (window.original !== 'verified') gaps.add('original-unverified')
    const offsets = cueOffsets(window, i, failures, gaps)
    const pcm = window.pcm
    if (window.rate !== rate) failures.add('sample-rate')
    if (!pcm || pcm.length !== window.rate * channels.length) {
      gaps.add('incomplete-pcm')
      return { offsets, markers: [] }
    }
    const markers =
      window.rate === rate
        ? channels.map((_, slot) => detect(pcm, rate / 100, slot))
        : []
    for (const marker of markers) {
      if (marker.heard.some((name) => name !== marker.expected))
        failures.add('channel-order')
      if (marker.lostMs) failures.add('dropout')
      if (marker.offsetMs !== null && Math.abs(marker.offsetMs) > 20)
        failures.add('audio-sync')
    }
    return { offsets, markers }
  })
  const first = segments[0]?.markers[0]?.offsetMs
  const last = segments[1]?.markers.at(-1)?.offsetMs
  const driftMs = first == null || last == null ? null : last - first
  if (driftMs !== null && Math.abs(driftMs) > 20) failures.add('drift')
  return {
    evidence: 'decoded-pcm',
    speakers: 'unobserved',
    segments,
    driftMs,
    verdict: failures.size ? 'failed' : gaps.size ? 'inconclusive' : 'passed',
    failures: [...failures],
    gaps: [...gaps],
  }
}

if (import.meta.main) {
  const root = process.argv[2]
  if (!root) throw new Error('Expected an output directory')
  console.log(JSON.stringify(writeAudioLibrary(root), null, 2))
}
