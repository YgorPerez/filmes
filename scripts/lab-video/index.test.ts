import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vite-plus/test'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import {
  generateVideoPack,
  parseProbe,
  profiles,
  verifyVideo,
  videoTimeline,
} from './index.ts'

const fixture = { height: 180, fps: '24-60', hdr: false } as const
const tools = ['ffmpeg', 'ffprobe'].every(
  (tool) => spawnSync(tool, ['-version'], { windowsHide: true }).status === 0,
)

it('pairs each resolution and clock with SDR and PQ and an unimpaired twin', () => {
  expect(new Set(profiles.map((p) => p.height))).toEqual(
    new Set([720, 1080, 1440, 2160]),
  )
  for (const profile of profiles) {
    expect(profiles).toContainEqual({ ...profile, hdr: !profile.hdr })
    const clean = videoTimeline(profile, 'clean')
    const impaired = videoTimeline(profile, 'impaired')
    expect(
      clean.every((f, i) => f.top === i && f.bottom === i && !f.damage),
    ).toBe(true)
    expect(impaired.map((f) => f.atMs)).toEqual(clean.map((f) => f.atMs))
    expect(impaired.flatMap((f, i) => (f.top !== i ? [i] : []))).toEqual([
      8, 9, 10, 11,
    ])
    expect(impaired.filter((f) => f.top !== f.bottom)).toEqual([
      { ...clean[20], bottom: 19 },
    ])
    expect(impaired.filter((f) => f.damage)).toEqual([
      { ...clean[32], damage: true },
    ])
  }
  const frames = videoTimeline(fixture, 'clean')
  expect(frames).toHaveLength(84)
  expect(frames[23].atMs).toBeCloseTo(1000 - 1000 / 24)
  expect(frames[24].atMs).toBe(1000)
  expect(frames[25].atMs).toBeCloseTo(1000 + 1000 / 60)
})

it.runIf(tools)(
  'decodes both twins, rejects swapped controls and reproduces the manifest',
  () => {
    const folder = tempFolder('video')
    const selection = [fixture, { ...fixture, hdr: true }]
    const pack = generateVideoPack(folder, selection)
    expect(generateVideoPack(tempFolder('repeat'), selection)).toEqual(pack)
    const encoders = spawnSync('ffmpeg', ['-encoders'], {
      windowsHide: true,
      encoding: 'utf8',
    }).stdout.split(/\s+/)
    for (const profile of selection) {
      const codec = profile.hdr ? 'libx265' : 'libx264'
      expect(pack.unavailable.includes(codec)).toBe(!encoders.includes(codec))
      if (!encoders.includes(codec)) continue
      if (profile.hdr && pack.unavailable.includes('zscale')) continue
      const twins = pack.entries.filter((e) =>
        e.id.includes(profile.hdr ? '-pq-' : '-sdr-'),
      )
      expect(twins).toHaveLength(2)
      for (const entry of twins) {
        const file = join(folder, entry.path)
        const data = readFileSync(file)
        expect(entry).toEqual({
          id: entry.id,
          path: entry.id + '.mp4',
          sha256: createHash('sha256').update(data).digest('hex'),
          bytes: data.length,
          license: 'AGPL-3.0-only',
          source: 'scripts/playback-reference.ts#v1',
        })
        expect(() =>
          verifyVideo(
            file,
            profile,
            entry.id.endsWith('-clean') ? 'impaired' : 'clean',
          ),
        ).toThrow('video-counter 8')
      }
    }
  },
)

it('requires a video stream and finite decimal probe timestamps', () => {
  const probe = {
    streams: [{ width: 160 }],
    frames: [{ pts_time: '0.040000' }],
  }
  expect(parseProbe(probe)).toEqual({ stream: { width: 160 }, times: [40] })
  for (const value of [
    null,
    {},
    { ...probe, streams: [null] },
    { ...probe, frames: [] },
    { ...probe, frames: '1' },
  ])
    expect(() => parseProbe(value)).toThrow('video-probe')
  for (const pts_time of [null, 0, '', ' ', 'Infinity', '0x10'])
    expect(() => parseProbe({ ...probe, frames: [{ pts_time }] })).toThrow(
      'video-clock',
    )
})
