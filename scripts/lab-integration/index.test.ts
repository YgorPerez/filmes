import { writeAudioLibrary } from '../lab-audio/index.ts'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import { labRecordings } from '../lab-recording/index.ts'
import { expect, it } from 'vite-plus/test'
import { imageQualityReference } from '../playback-image-quality.ts'
import { profiles, videoId, videoTimeline } from '../lab-video/index.ts'
import { evaluateControl, regression } from './index.ts'
import { checkInventory, controls, profile, type Control } from './media.ts'
import { assess, callbackCoverage } from './observe.ts'

function fixture(control: Control) {
  const { rgb } = imageQualityReference()
  const chart = Buffer.alloc(160 * 176 * 4)
  for (let i = 0; i < 128 * 80; i++) {
    const offset = 4 * ((96 + Math.floor(i / 128)) * 160 + (i % 128))
    chart.set(rgb.subarray(i * 3, i * 3 + 3), offset)
  }
  const frames = videoTimeline(profile, control).map(
    ({ top, bottom, damage }) => {
      const frame = Buffer.from(chart)
      for (let bit = 0; bit < 8; bit++) {
        const x = 20 * bit + 10
        if (top & (1 << bit)) frame[4 * (4 * 160 + x)] = 255
        if (bottom & (1 << bit)) frame[4 * (92 * 160 + x)] = 255
      }
      if (damage) frame[4 * (76 * 160 + 80)] = 255
      return frame
    },
  )
  return {
    file: '',
    frames,
    sourceSha256: 'a'.repeat(64),
    referenceSha256: 'a'.repeat(64),
  }
}

it('keeps missing media slots even with 50 callbacks and no browser drops', () => {
  const frames = Array.from({ length: 50 }, (_, index) => ({
    seconds: index / 25,
    presented: index + 1,
  }))
  expect(callbackCoverage(frames)).toMatchObject({ gaps: [], jumps: [] })
  frames[1].seconds = 0
  expect(callbackCoverage(frames)).toMatchObject({ gaps: [1], repeats: 1 })
  const partial = frames.slice(1, -1).filter((f) => f.presented !== 3)
  expect(callbackCoverage(partial)).toEqual({
    gaps: [1, 2, 49],
    first: 0,
    last: 48,
    repeats: 0,
    jumps: [
      { slot: 0, presented: 2, skipped: 1 },
      { slot: 3, presented: 4, skipped: 1 },
    ],
  })
})

it('separates encoded faults, lost samples and additional rendered damage', () => {
  const source = fixture('impaired')
  const output = new Map(source.frames.entries())
  const expected = assess('impaired', source, output)
  expect(expected).toMatchObject({
    result: 'source',
    sourceFaults: [8, 9, 10, 11, 20, 32],
    added: [],
  })
  expect(JSON.stringify(expected)).not.toContain('rgb')
  output.set(16, source.frames[15])
  expect(assess('impaired', source, output)).toMatchObject({
    result: 'playback',
    renderFaults: [16],
  })
  output.delete(0)
  expect(assess('impaired', source, output)).toMatchObject({
    result: 'capture-gap',
    gaps: [0],
  })
  expect(assess('clean', source, output).result).toBe('source-error')
})

it('requires retained observed output and a plain rerun for the impaired control', () => {
  const rows = ['live', 'plain', 'rerun', 'capture'].map((phase) => ({
    control: 'impaired',
    phase,
    startupMs: 400,
    lastMs: 2360,
    frames: 50,
    callbacks: { gaps: [] },
    stalls: 1,
    result: phase === 'capture' ? 'source' : 'passed',
    summary: { bytes: 5632050, removal: null },
    replay: 'source',
  }))
  expect(evaluateControl(rows, 'impaired')).toBe('passed')
  expect(
    evaluateControl(
      rows.filter((row) => row.phase !== 'rerun'),
      'impaired',
    ),
  ).toBe('incomplete')
  const missing = rows.map((row) =>
    row.phase === 'plain' ? { ...row, callbacks: { gaps: [1] } } : row,
  )
  expect(evaluateControl(missing, 'impaired')).toBe('incomplete')
  rows[3].replay = 'capture-gap'
  expect(evaluateControl(rows, 'impaired')).toBe('incomplete')
})

it('does not replace missing build comparisons with short controls', async () => {
  expect(await regression([])).toBe('incomplete')
})

it('keeps the report after resolving a ticket with observed output', () => {
  const store = labRecordings(tempFolder('lab-integrated'))
  try {
    const run = store.start(5736)
    const source = fixture('impaired')
    for (const [index, frame] of source.frames.entries())
      run.append(Buffer.concat([Buffer.from([index]), frame]))
    run.finish('source')
    const blocks = [...store.replay(run.runId)]
    expect(blocks[0][0]).toBe(0)
    expect(blocks).toHaveLength(50)
    store.maintain([5736])
    expect([...store.replay(run.runId)]).toEqual([])
    expect(store.summaries()).toMatchObject([
      {
        runId: run.runId,
        result: 'source',
        removal: 'resolved',
        bytes: 5632050,
      },
    ])
  } finally {
    store.close()
  }
})

it('requires both twins of each video profile and all audio and subtitle files', () => {
  const audio = writeAudioLibrary(tempFolder('lab-inventory'))
  const ids = [
    ...controls,
    ...profiles.flatMap((p) => controls.map((c) => videoId(p, c))),
  ]
  const entries = [
    ...audio,
    ...ids.map((id) => ({ ...audio[0], id, path: id + '.mp4' })),
  ]
  expect(checkInventory(entries)).toMatchObject({
    videos: 20,
    audio: 5,
    derived: 2,
  })
  for (const omitted of entries)
    expect(() => checkInventory(entries.filter((e) => e !== omitted))).toThrow(
      'missing-control',
    )
})
