import { spawnSync } from 'node:child_process'
import { truncateSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vite-plus/test'
import { tempFolder } from '../packages/engine/test/temp-folder.ts'
import {
  generateReference,
  rates,
  referenceTimeline,
  verifyReference,
} from './playback-reference.ts'

const codecs = ['ffmpeg', 'ffprobe'].every(
  (tool) => spawnSync(tool, ['-version'], { windowsHide: true }).status === 0,
)

it('anchors stereo markers to flashes without rounding the film clock', () => {
  expect(rates).toEqual([23.976, 24, 25, 30, 50, 60])
  for (const fps of rates) {
    const timeline = referenceTimeline(fps)
    expect(timeline.durationMs).toBe(fps === 23.976 ? 2002 : 2000)
    expect(
      timeline.frames.filter((frame) => frame.flash).map((frame) => frame.atMs),
    ).toEqual(timeline.tones.map((tone) => tone.atMs))
    expect(timeline.tones.map((tone) => [tone.channel, tone.hz])).toEqual([
      ['left', 440],
      ['right', 880],
    ])
    expect(timeline.frames.map((frame) => frame.mediaMs)).toEqual(
      Array.from(
        { length: Math.round(fps * 2) },
        (_, i) => (i * timeline.durationMs) / timeline.frames.length,
      ),
    )
  }
})

it.runIf(codecs).each(rates)(
  'recovers both stripes and the media clock at %s fps',
  (fps) => {
    const folder = tempFolder('reference')
    const clean = verifyReference(generateReference(folder, fps, 'clean'), fps)
    expect(clean).toMatchObject({ version: 1, verdict: 'passed', defects: [] })
    if (!('frames' in clean) || !clean.frames) throw new Error('Missing frames')
    expect(clean.maxErrorMs).toBeLessThanOrEqual(0.501)
    const frames = clean.frames
    expect(
      frames.every(
        (frame, i) =>
          frame.frameId === i &&
          frame.bottomId === i &&
          frame.atMs === frame.mediaMs &&
          (i === 0 || frame.atMs > frames[i - 1].atMs),
      ),
    ).toBe(true)
    const impaired = verifyReference(
      generateReference(folder, fps, 'impaired'),
      fps,
    )
    expect(impaired).toMatchObject({
      verdict: 'failed',
      defects: ['picture', 'audio', 'captions'],
      coverage: clean.coverage,
    })
    if (!('frames' in impaired) || !impaired.frames)
      throw new Error('Missing control frames')
    expect(
      impaired.frames
        .filter((frame) => !frame.matches)
        .map((frame) => frame.frameId),
    ).toEqual([7, 7, 7, 7])
  },
)

it.runIf(codecs)(
  'repeats the decoded report and refuses partial or missing evidence',
  () => {
    const folder = tempFolder('reference')
    const path = generateReference(folder, 23.976, 'clean')
    const copy = generateReference(tempFolder('copy'), 23.976, 'clean')
    expect(verifyReference(copy, 23.976)).toEqual(verifyReference(path, 23.976))
    truncateSync(path, 4096)
    const corrupt = join(folder, 'broken.mkv')
    writeFileSync(corrupt, 'invalid')
    for (const input of [path, corrupt, join(folder, 'missing.mkv')]) {
      expect(verifyReference(input, 23.976)).toMatchObject({
        verdict: 'inconclusive',
        reason: expect.any(String),
      })
    }
  },
)
