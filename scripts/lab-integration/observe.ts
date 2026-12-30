import { compareFidelity } from '../lab-fidelity/index.ts'
import { videoTimeline } from '../lab-video/index.ts'
import { profile, type Control, type sourceFrames } from './media.ts'

// Media time identifies a slot even when the encoded picture repeats.
export function callbackCoverage(
  frames: { seconds: number; presented: number }[],
) {
  const slots = frames.map((frame) => Math.round(frame.seconds * profile.fps))
  const seen = new Set(slots)
  const gaps = videoTimeline(profile, 'clean')
    .map((_, index) => index)
    .filter((index) => !seen.has(index))
  return {
    gaps,
    repeats: slots.length - seen.size,
    first: slots[0],
    last: slots.at(-1),
    jumps: frames.flatMap(({ presented }, index) => {
      const skipped = presented - (frames[index - 1]?.presented ?? 0) - 1
      return skipped > 0 ? [{ slot: slots[index], presented, skipped }] : []
    }),
  }
}

function sample(frame: Buffer) {
  if (frame.length !== 160 * 176 * 4) return
  function counter(row: number) {
    let result = 0
    for (let bit = 0; bit < 8; bit++)
      if (frame[4 * (160 * row + 20 * bit + 10)] > 127) result |= 1 << bit
    return result
  }
  const rgb = Buffer.alloc(128 * 80 * 3)
  for (let y = 0; y < 80; y++)
    for (let x = 0; x < 128; x++) {
      const offset = 4 * ((96 + y) * 160 + x)
      frame.copy(rgb, 3 * (y * 128 + x), offset, offset + 3)
    }
  const at = (x: number) => frame[4 * (76 * 160 + x)] > 127
  return {
    frameId: counter(4),
    bottom: counter(92),
    damage: at(80) !== at(40),
    picture: { rgb, width: 128, height: 80 },
  }
}

export function assess(
  control: Control,
  source: ReturnType<typeof sourceFrames>,
  output: Map<number, Buffer>,
) {
  const plan = videoTimeline(profile, control)
  const sourceFaults: number[] = []
  const renderFaults: number[] = []
  const uncalibrated: number[] = []
  const slots = plan.map(({ top, bottom, damage }, expectedId) => {
    const input = sample(source.frames[expectedId])
    const block = output.get(expectedId)
    const playback = block && sample(block)
    if (
      input?.frameId !== top ||
      input.bottom !== bottom ||
      input.damage !== damage
    )
      uncalibrated.push(expectedId)
    if (
      input &&
      (input.frameId !== expectedId ||
        input.bottom !== expectedId ||
        input.damage)
    )
      sourceFaults.push(expectedId)
    if (
      input &&
      playback &&
      (input.bottom !== playback.bottom ||
        input.damage !== playback.damage ||
        input.frameId !== playback.frameId)
    )
      renderFaults.push(expectedId)
    return { expectedId, source: input, captured: !!playback, playback }
  })
  const { verdict, coverage, observations } = compareFidelity({
    referenceSha256: source.referenceSha256,
    sourceSha256: source.sourceSha256,
    layer: 'software',
    syncToleranceMs: 20,
    slots,
  })
  const gaps = observations.filter((o) => o.missing.length).map((o) => o.index)
  const chartFaults = observations.filter((o) =>
    o.sourceFaults.some((f) => !['repeat', 'unexpected-frame'].includes(f)),
  )
  const added = observations.filter((o) => o.playbackFaults.length)
  const result =
    uncalibrated.length || chartFaults.length
      ? 'source-error'
      : verdict === 'pending'
        ? 'capture-gap'
        : renderFaults.length || added.length
          ? 'playback'
          : sourceFaults.length
            ? 'source'
            : 'passed'
  return {
    result,
    coverage,
    gaps,
    sourceFaults,
    uncalibrated,
    renderFaults,
    chartFaults,
    added,
  } as const
}
