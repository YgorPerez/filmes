import { expect, it } from 'vite-plus/test'
import { playbackSync, type SyncTrial } from './playback-sync.ts'

const frames = [0, 100, 400].map((mediaMs, frameId) => ({
  atMs: mediaMs,
  mediaMs,
  frameId,
  flash: frameId > 0,
}))
const cue = { atMs: 150, mediaMs: 150, durationMs: 200 }
const reference = {
  version: 1,
  origin: 'first-frame',
  durationMs: 600,
  frames,
  tones: [
    { atMs: 100, mediaMs: 100, durationMs: 80, hz: 1000, channel: 'left' },
    { atMs: 400, mediaMs: 400, durationMs: 80, hz: 500, channel: 'right' },
  ],
  cues: [cue],
} as const

function record(offsets = [0, 0]) {
  const pcm = {
    left: new Float32Array(600 * 48),
    right: new Float32Array(600 * 48),
  }
  for (const [index, tone] of reference.tones.entries()) {
    const start = (tone.atMs + offsets[index]) * 48
    for (let i = 0; i < tone.durationMs * 48; i++) {
      pcm[tone.channel][start + i] =
        0.4 * Math.sin((2 * Math.PI * tone.hz * i) / 48000)
    }
  }
  return pcm
}

function report(changes: Partial<SyncTrial> = {}) {
  return playbackSync(reference, {
    action: 'play',
    atMs: 1000,
    mediaMs: 0,
    durationMs: 600,
    uncertaintyMs: 5,
    original: 'verified',
    ptBR: 'available',
    pcm: record(),
    frames: frames.map((frame) => ({ ...frame, atMs: 1000 + frame.atMs })),
    active: [{ ...cue, atMs: 1150 }],
    visible: [{ ...cue, atMs: 1150 }],
    ...changes,
  })
}

it('pairs both clean pulses without counting the quiet gaps as faults', () => {
  expect(report()).toMatchObject({
    verdict: 'passed',
    failures: [],
    gaps: [],
    driftMs: 0,
    coverage: { paired: 2, rendered: 1 },
    signal: { clicks: 0, clippedSamples: 0 },
    pulses: [
      { onsetAtMs: 1100, offsetMs: 0 },
      { onsetAtMs: 1400, offsetMs: 0 },
    ],
  })
})

it('measures signed onset, accumulated drift and both visible edges independently of active cues', () => {
  const result = report({
    pcm: record([-30, 45]),
    visible: [{ ...cue, atMs: 1185, durationMs: 130 }],
  })
  expect(result).toMatchObject({
    verdict: 'failed',
    driftMs: 75,
    pulses: [{ offsetMs: -30 }, { offsetMs: 45 }],
    cues: [
      {
        active: { entryMs: 0, exitMs: 0 },
        visible: { entryMs: 35, exitMs: -35 },
      },
    ],
  })
  expect(result.failures).toEqual([
    'audio-sync',
    'drift',
    'cue-entry',
    'cue-exit',
  ])
  expect(report({ pcm: record([20, 20]) }).verdict).toBe('inconclusive')
})

it('separates silence, wrong frequency, transposed channels and impulsive overload', () => {
  const pcm = record()
  pcm.left.fill(0, 120 * 48, 150 * 48)
  expect(report({ pcm }).pulses[0].audio).toMatchObject({
    silentMs: 30,
    lostMs: 30,
  })
  pcm.left.fill(0.2, 100 * 48, 180 * 48)
  expect(report({ pcm }).failures).toEqual(['tone-loss'])
  const { left, right } = record()
  expect(report({ pcm: { left: right, right: left } }).failures).toEqual([
    'swapped',
  ])
  left[10] = 1
  expect(report({ pcm: { left, right } })).toMatchObject({
    signal: { clicks: 2, clippedSamples: 1 },
    failures: ['click', 'clipping'],
  })
})

it('does not treat missing or corrupt capture as silence, or metadata as visible text', () => {
  const pcm = record()
  pcm.right[3] = NaN
  for (const input of [
    undefined,
    pcm,
    { ...record(), right: new Float32Array(20) },
  ]) {
    expect(
      report({ pcm: input, frames: [], visible: undefined }),
    ).toMatchObject({
      verdict: 'inconclusive',
      failures: [],
      signal: null,
      driftMs: null,
      cues: [{ active: { entryMs: 0 }, visible: null }],
      coverage: { paired: 0, rendered: 0 },
    })
  }
  expect(report({ visible: [] }).gaps).toEqual(['rendering-unobserved'])
})

it('requires original track evidence through a switch and continues without optional PT-BR', () => {
  const change = {
    action: 'switch',
    ptBR: 'absent',
    active: [],
    visible: [],
  } as const
  expect(report(change).verdict).toBe('passed')
  expect(report({ ...change, original: 'unknown' }).verdict).toBe(
    'inconclusive',
  )
  expect(report({ ...change, original: 'dub' }).failures).toEqual(['dub'])
})

it('checks seek position independently of tone timing', () => {
  expect(
    report({
      action: 'seek',
      frames: [{ ...frames[0], atMs: 1000, mediaMs: 80 }],
    }),
  ).toMatchObject({
    verdict: 'failed',
    positionErrorMs: 80,
    failures: ['position'],
  })
})

it('requires silent samples and a stationary picture throughout pause', () => {
  const pause = {
    action: 'pause',
    frames: [1000, 1599].map((atMs) => ({ ...frames[0], atMs })),
  } as const
  const pcm = record()
  pcm.left.fill(0)
  pcm.right.fill(0)
  expect(report({ ...pause, pcm }).verdict).toBe('passed')
  expect(report(pause).failures).toEqual(['pause-audio'])
  expect(report({ action: 'pause', pcm }).failures).toEqual([
    'picture-advanced',
  ])
})

it('uses the captured flash clock for both sound and visible cues', () => {
  const delayed = frames.map((frame) => ({
    ...frame,
    atMs: 1000 + frame.atMs + (frame.flash ? 40 : 0),
  }))
  expect(report({ frames: delayed })).toMatchObject({
    failures: ['picture-timing', 'audio-sync', 'cue-entry', 'cue-exit'],
    pulses: [{ offsetMs: -40 }, { offsetMs: -40 }],
    driftMs: 0,
    cues: [{ active: { entryMs: 0 }, visible: { entryMs: -40, exitMs: -40 } }],
  })
})

it('rebases a successful seek without moving the reference clock', () => {
  const pcm = record()
  expect(
    report({
      action: 'seek',
      mediaMs: 100,
      durationMs: 500,
      pcm: { left: pcm.left.slice(4800), right: pcm.right.slice(4800) },
      frames: frames
        .slice(1)
        .map((frame) => ({ ...frame, atMs: 900 + frame.mediaMs })),
      active: [],
      visible: [{ ...cue, atMs: 1050 }],
    }),
  ).toMatchObject({
    verdict: 'passed',
    positionErrorMs: 0,
    pulses: [{ onsetAtMs: 1000 }, { onsetAtMs: 1300 }],
  })
})
