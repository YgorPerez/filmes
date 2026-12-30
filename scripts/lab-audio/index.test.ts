import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import { join } from 'node:path'
import { afterAll, expect, it } from 'vite-plus/test'
import { inspectAudio, writeAudioLibrary } from './index.ts'

const root = tempFolder('lab-audio', afterAll)
const manifest = writeAudioLibrary(root)

function read(index: number) {
  return readFileSync(join(root, manifest[index].path))
}

function segment(index: number) {
  const wave = read(index)
  const data = wave.subarray(68)
  return {
    rate: wave.readUInt32LE(24),
    pcm: new Int16Array(data.buffer, data.byteOffset, data.length / 2),
    original: 'verified',
    ptBR: 'absent',
  } as const
}

it('writes reproducible, attributed controls with a 5.1 back channel mask', () => {
  expect(manifest).toHaveLength(5)
  expect(writeAudioLibrary(root)).toEqual(manifest)
  for (const [index, entry] of manifest.entries()) {
    const bytes = read(index)
    expect(entry).toMatchObject({
      bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      license: 'CC0-1.0',
      source: 'synthetic:lab-audio-v1',
    })
  }
  for (const index of [0, 1, 2]) {
    const bytes = read(index)
    expect(bytes.readUInt16LE(22)).toBe(6)
    expect(bytes.readUInt32LE(40)).toBe(63)
  }
})

it('keeps original audio through a rate switch without optional PT-BR', () => {
  const result = inspectAudio([segment(0), segment(1)])
  expect(result).toMatchObject({
    verdict: 'passed',
    driftMs: 0,
    evidence: 'decoded-pcm',
    speakers: 'unobserved',
  })
  for (const part of result.segments) {
    expect(part?.markers.map((marker) => marker.heard)).toEqual([
      ['FL'],
      ['FR'],
      ['FC'],
      ['LFE'],
      ['BL'],
      ['BR'],
    ])
  }
})

it('detects a rear channel swap without reporting silence', () => {
  const second = segment(1)
  const pcm = second.pcm
  for (let i = 4; i < pcm.length; i += 6) {
    const backLeft = pcm[i]
    pcm[i] = pcm[i + 1]
    pcm[i + 1] = backLeft
  }
  expect(inspectAudio([segment(0), second]).failures).toEqual(['channel-order'])
})

it('measures progressive drift and the center dropout against the clean twin', () => {
  const result = inspectAudio([segment(0), segment(2)])
  expect(result.driftMs).toBe(40)
  expect(result.segments[1]?.markers[2]).toMatchObject({
    offsetMs: 20,
    lostMs: 30,
  })
  expect(result.failures).toEqual(['dropout', 'audio-sync', 'drift'])
})

it('checks both subtitle edges on the common timeline across the switch', () => {
  expect(read(3).toString()).toContain('00:00:00.200 --> 00:00:00.700')
  expect(read(4).toString()).toContain('00:00:01.350 --> 00:00:01.850')
  const result = inspectAudio([
    { ...segment(0), ptBR: 'available', visible: { startMs: 200, endMs: 700 } },
    {
      ...segment(1),
      ptBR: 'available',
      visible: { startMs: 1350, endMs: 1850 },
    },
  ])
  expect(result.segments.map((part) => part?.offsets)).toEqual([
    { entryMs: 0, exitMs: 0 },
    { entryMs: 150, exitMs: 150 },
  ])
  expect(result.failures).toEqual(['cue-entry', 'cue-exit'])
})

it('rejects a dub even when the decoded signal matches and flags a missed switch', () => {
  expect(
    inspectAudio([segment(0), { ...segment(1), original: 'dub' }]).failures,
  ).toEqual(['dub'])
  expect(inspectAudio([segment(0), segment(0)]).failures).toEqual([
    'sample-rate',
  ])
})

it('leaves missing evidence pending without inferring silence or track identity', () => {
  expect(
    inspectAudio([
      { ...segment(0), pcm: segment(0).pcm.subarray(6), original: 'unknown' },
      { ...segment(1), ptBR: 'available' },
    ]),
  ).toMatchObject({
    verdict: 'inconclusive',
    driftMs: null,
    failures: [],
    gaps: ['original-unverified', 'incomplete-pcm', 'rendering-unobserved'],
  })
})
