import { createHash } from 'node:crypto'
import { expect, it } from 'vite-plus/test'
import { imageQualityReference } from '../playback-image-quality.ts'
import { compareFidelity } from './index.ts'

const picture = imageQualityReference()
const digest = createHash('sha256').update(picture.rgb).digest('hex')
const sample = { frameId: 0, picture, syncMs: 5 }
const slot = {
  expectedId: 0,
  expectedSyncMs: 5,
  source: sample,
  captured: true,
  playback: sample,
}
const trial = {
  referenceSha256: digest,
  sourceSha256: digest,
  layer: 'software' as const,
  syncToleranceMs: 20,
  slots: [slot],
}

it('accepts an intended hold and the sync boundary without retaining pixels', () => {
  const result = compareFidelity({
    ...trial,
    slots: [slot, { ...slot, playback: { ...sample, syncMs: -15 } }],
  })
  expect(result).toMatchObject({
    layer: 'software',
    verdict: 'passed',
    coverage: { expected: 2, measured: 2 },
  })
  expect(JSON.stringify(result)).not.toContain('rgb')
})

it('separates source blur from a new digital color shift and pulse delay', () => {
  const blurred = picture.rgb.map((value, i) => {
    const x = Math.floor(i / 3) % picture.width
    const y = Math.floor(i / (3 * picture.width))
    return y >= 40 && y < 72 && x >= 62 && x < 66 ? 32 + (x - 61) * 38 : value
  })
  const source = { ...sample, picture: { ...picture, rgb: blurred } }
  const degraded = { ...slot, playback: source }
  expect(compareFidelity({ ...trial, slots: [degraded] })).toMatchObject({
    verdict: 'failed',
    observations: [{ sourceFaults: [], playbackFaults: ['blur'] }],
  })
  const rgb = blurred.map((value, i) =>
    i % 3 === 2 && value === 192 ? value - 8 : value,
  )
  const playback = { ...sample, picture: { ...picture, rgb }, syncMs: 26 }
  expect(
    compareFidelity({
      ...trial,
      layer: 'digital-output',
      slots: [{ ...slot, source, playback }],
    }),
  ).toMatchObject({
    layer: 'digital-output',
    verdict: 'failed',
    observations: [
      { sourceFaults: ['blur'], playbackFaults: ['color', 'sync'] },
    ],
  })
})

it('attributes repeated content and early audio to the first affected stage', () => {
  const delayed = { ...sample, syncMs: -30 }
  const repeated = { ...slot, expectedId: 1, playback: delayed }
  const inherited = { ...repeated, source: delayed }
  const damaged = compareFidelity({ ...trial, slots: [slot, inherited] })
  expect(damaged).toMatchObject({
    verdict: 'source',
    observations: [
      {},
      { sourceFaults: ['repeat', 'sync'], playbackFaults: [] },
    ],
  })
  const source = { ...sample, frameId: 1 }
  expect(
    compareFidelity({ ...trial, slots: [slot, { ...repeated, source }] }),
  ).toMatchObject({
    verdict: 'failed',
    observations: [{}, { playbackFaults: ['repeat', 'sync'] }],
  })
})

it('keeps missing evidence pending and ignores stale samples in gaps', () => {
  const broken = { ...picture, rgb: picture.rgb.slice(1) }
  const result = compareFidelity({
    ...trial,
    slots: [
      slot,
      { ...slot, captured: false, playback: { ...sample, syncMs: 99 } },
      { ...slot, source: { ...sample, picture: broken } },
      { ...slot, playback: undefined },
      { ...slot, playback: { ...sample, syncMs: Number.NaN } },
    ],
  })
  expect(result).toMatchObject({
    verdict: 'pending',
    coverage: { expected: 5, measured: 1 },
    observations: [
      {},
      { missing: ['capture-gap'], playbackFaults: [] },
      { missing: ['source-picture'], playbackFaults: [] },
      { missing: ['playback-picture', 'playback-sync'] },
      { missing: ['playback-sync'] },
    ],
  })
})

it('rejects damaged input, invalid reference timing and empty runs', () => {
  expect(compareFidelity({ ...trial, slots: [] }).verdict).toBe('pending')
  expect(compareFidelity({ ...trial, syncToleranceMs: -1 }).verdict).toBe(
    'pending',
  )
  const sourceSha256 = createHash('sha256')
    .update(picture.rgb.slice(1))
    .digest('hex')
  expect(compareFidelity({ ...trial, sourceSha256 })).toMatchObject({
    verdict: 'pending',
    coverage: { measured: 0 },
    observations: [{ missing: ['unverified-source'], playbackFaults: [] }],
  })
})
