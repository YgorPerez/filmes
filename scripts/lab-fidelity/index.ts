import { imageQualityReport } from '../playback-image-quality.ts'

type Sample = {
  frameId: number
  picture: { width: number; height: number; rgb: Uint8Array }
  // Paired pulse onset minus flash onset on the same clock.
  syncMs?: number
}

type Slot = {
  expectedId: number
  expectedSyncMs?: number
  source?: Sample
  captured: boolean
  playback?: Sample
}

type Trial = {
  referenceSha256: string
  sourceSha256: string
  layer: 'software' | 'digital-output'
  syncToleranceMs: number
  slots: readonly Slot[]
}

function inspect(sample: Sample | undefined) {
  if (!sample?.picture) return
  const { picture, frameId } = sample
  const report = imageQualityReport({
    encoded: picture,
    colorSpace: 'srgb',
    frames: [{ picture, frameId, mediaMs: 0, atMs: 0 }],
  })
  const { checks } = report.observations[0]
  if (!checks.length) return
  return checks
    .filter((check) => check.failed)
    .map(({ metric, error }) =>
      metric === 'sharpness' && error < 0 ? 'blur' : metric,
    )
}

function faults(
  sample: Sample,
  metrics: string[],
  slot: Slot,
  previousId: number | undefined,
  tolerance: number,
) {
  const issues = [...metrics]
  if (sample.frameId !== slot.expectedId)
    issues.push(sample.frameId === previousId ? 'repeat' : 'unexpected-frame')
  if (
    slot.expectedSyncMs !== undefined &&
    sample.syncMs !== undefined &&
    Number.isFinite(sample.syncMs) &&
    Math.abs(sample.syncMs - slot.expectedSyncMs) > tolerance
  )
    issues.push('sync')
  return issues
}

function summarize(issues: string[]) {
  const names = issues.map((metric) =>
    ['red', 'green', 'blue'].includes(metric) ? 'color' : metric,
  )
  return [...new Set(names)]
}

// Reproduce with pnpm exec vp test run scripts/lab-fidelity/index.test.ts.
// One slot per scheduled observation of the sRGB calibration chart, including
// missed captures. IDs come from decoded content, never callback sequence.
// Start a new trial at a discontinuity. Digest values come from the pinned
// library manifest and the actual input bytes, respectively.
export function compareFidelity(trial: Trial) {
  const { slots, syncToleranceMs, referenceSha256, sourceSha256 } = trial
  const verified =
    /^[a-f0-9]{64}$/.test(referenceSha256) && referenceSha256 === sourceSha256
  const observations = slots.map((slot, index) => {
    const { source, playback, expectedId, expectedSyncMs } = slot
    const missing: string[] = []
    const sourceFaults: string[] = []
    const playbackFaults: string[] = []
    const result = { index, missing, sourceFaults, playbackFaults }
    if (!verified) missing.push('unverified-source')
    if (
      !Number.isSafeInteger(expectedId) ||
      expectedId < 0 ||
      (expectedSyncMs !== undefined &&
        (!Number.isFinite(expectedSyncMs) ||
          !Number.isFinite(syncToleranceMs) ||
          syncToleranceMs < 0))
    )
      missing.push('invalid-reference')
    if (!slot.captured) missing.push('capture-gap')
    const input = inspect(source)
    const output = slot.captured && inspect(playback)
    if (!input) missing.push('source-picture')
    if (slot.captured && !output) missing.push('playback-picture')
    if (expectedSyncMs !== undefined) {
      if (!Number.isFinite(source?.syncMs)) missing.push('source-sync')
      if (slot.captured && !Number.isFinite(playback?.syncMs))
        missing.push('playback-sync')
    }
    if (!verified || !source || !input || missing.includes('invalid-reference'))
      return result

    const previous = slots[index - 1]
    const original = faults(
      source,
      input,
      slot,
      previous?.source?.frameId,
      syncToleranceMs,
    )
    sourceFaults.push(...summarize(original))
    if (missing.length || !playback || !output) return result
    const observed = faults(
      playback,
      output,
      slot,
      previous?.captured ? previous.playback?.frameId : undefined,
      syncToleranceMs,
    )
    const added = observed.filter((fault) => {
      if (fault === 'repeat' || fault === 'unexpected-frame')
        return playback.frameId !== source.frameId
      return !original.includes(fault)
    })
    playbackFaults.push(...summarize(added))
    return result
  })
  const measured = observations.filter((item) => !item.missing.length).length
  let verdict: 'passed' | 'pending' | 'source' | 'failed' = 'passed'
  if (!measured || measured < slots.length) verdict = 'pending'
  else if (observations.some((item) => item.playbackFaults.length))
    verdict = 'failed'
  else if (observations.some((item) => item.sourceFaults.length))
    verdict = 'source'
  return {
    version: 1,
    layer: trial.layer,
    verdict,
    coverage: { expected: slots.length, measured },
    observations,
  }
}
