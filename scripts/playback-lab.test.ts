import { expect, it } from 'vite-plus/test'
import { playbackLab } from './playback-lab.ts'

const report = playbackLab(
  'PHONE,false,380,0,-1\nPHONE,true,380,4,-1\nFIRE_TV,true,private-name,4,32',
)

it('calibrates the digital controls and dates the injected defects', () => {
  const { clean, impaired, falseAlarms } = report.calibration
  expect(falseAlarms).toBe(0)
  for (const key of ['cadence', 'motion', 'quality', 'sync'] as const) {
    expect(clean[key].verdict).toBe('passed')
    expect(impaired[key].verdict).toBe('failed')
  }
  expect(clean.capture.verdict).toBe('passed')
  expect(impaired.capture.verdict).toBe('passed')
  expect(impaired.cadence.incidents[0]).toEqual({
    kind: 'freeze',
    atMs: 320,
    durationMs: 160,
  })
  expect(impaired.motion.frames[0]).toMatchObject({
    reason: 'split',
    splitRow: 16,
  })
  expect(impaired.sync.failures).toContain('tone-loss')
  expect(impaired.sync.cues[0].visible?.entryMs).toBe(150)
})

it('keeps interruptions, missing builds and incomplete callbacks out of comparisons', () => {
  const { interrupted } = report.calibration
  for (const key of ['motion', 'quality', 'sync', 'capture'] as const)
    expect(interrupted[key].verdict).toBe('inconclusive')
  expect(interrupted.capture.reason).toBe('audio-gap')
  expect(report.callbacks.android.map((row) => row.verdict)).toEqual([
    'passed',
    'inconclusive',
    'inconclusive',
  ])
  expect(report.clients).toHaveLength(9)
  expect(
    report.clients.every((row) => row.coverageMs === 0 && row.build === null),
  ).toBe(true)
  expect(report.comparisons.pairs).toHaveLength(8)
  expect(report.comparisons.pairs.every((pair) => !pair.comparable)).toBe(true)
  expect(JSON.stringify(report)).not.toMatch(
    /private-name|synthetic-only|https?:|"pixels"|"pcm"|"rgb"|Atenção/,
  )
})

it('continues with original audio after cancellation without crediting the stale callback', () => {
  expect(report.calibration.inspection.pause.verdict).toBe('passed')
  expect(report.calibration.inspection.rejected.failures).toContain('dub')
  for (const { actions, coverage } of report.callbacks.web) {
    expect(coverage).toEqual({ requested: 7, observed: 6 })
    expect(actions.map((row) => row.reason)).toEqual([
      'frame',
      'pause',
      'seeked',
      'frame',
      'cancelled',
      'frame',
      'emptied',
    ])
    expect(actions[4].observed).toBeUndefined()
    expect(actions[5]).toMatchObject({
      verdict: 'passed',
      audio: 'original',
      ptBR: 'absent',
      errorMs: 0,
      observed: { frameId: 20 },
    })
  }
})

it('separates the fixed quality gate from both timing budgets', () => {
  const [clean, changed, late] = report.calibration.policy.pairs
  expect(clean.comparable).toBe(true)
  expect(changed.reason).toBe('quality')
  expect(late.first.start.verdict).toBe('failed')
  expect(late.first.windows[0].verdict).toBe('failed')
})

it('keeps a delayed callback visible without attributing its hold to clean content', () => {
  const { clean, impaired } = report.calibration
  for (const { jitter } of [clean, impaired]) {
    expect(jitter.callback.incidents).toEqual([
      { kind: 'freeze', atMs: 200, durationMs: 120 },
    ])
    expect(jitter.calibration).toBe('passed')
  }
  expect(clean.jitter.content).toMatchObject({
    repeated: 0,
    incidents: [],
    verdict: 'passed',
  })
  expect(impaired.jitter.content).toMatchObject({
    repeated: 4,
    dropped: 4,
    incidents: [
      { kind: 'freeze', atMs: 320, durationMs: 160 },
      { kind: 'drop', frames: 4 },
    ],
  })
})
