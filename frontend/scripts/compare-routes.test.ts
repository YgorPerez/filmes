import { expect, test } from 'vite-plus/test'
import { compareRoutes, probeClip } from './compare-routes.ts'

const clip = { height: 180, original: true, bytes: [1000, 1000, 1000] }
const link = { bytesPerSecond: 1000, latencyMs: 50, proxyBytesPerSecond: 500 }

test('one cold and warm pair isolates a slow relay after the first second', () => {
  const [cold, warm] = compareRoutes(clip, null, link)
  expect(cold.direct).toMatchObject({
    preparationMs: 100,
    firstByteMs: 150,
    movingWithAudioMs: 1150,
    bytesPerSecond: 1000,
    waitMs: 0,
    waits: 0,
    transformed: false,
  })
  expect(cold.proxy).toMatchObject({
    bytesPerSecond: 500,
    waitMs: 2000,
    waits: 2,
    transformed: false,
  })
  expect(warm.direct).toMatchObject({
    preparationMs: 0,
    movingWithAudioMs: 1050,
  })
  expect(warm.proxy.bytesPerSecond).toBe(500)
  expect(cold.converted).toMatchObject({ reason: 'unsupported' })
  expect(cold).toMatchObject({
    cache: 'cold',
    evidence: 'simulation',
    observedPlayback: false,
  })
  expect(warm.cache).toBe('warm')
})

test('cold conversion costs time, warm reuses the result and neither is a byte copy', () => {
  const output = { ...clip, bytes: [800, 800, 800], conversionMs: 350 }
  const [cold, warm] = compareRoutes(clip, output, link)
  expect(cold.converted).toMatchObject({
    transformed: true,
    comparable: false,
    reason: 'reencoded',
    conversionMs: 350,
    height: 180,
    firstByteMs: 550,
    movingWithAudioMs: 2150,
    bytesPerSecond: 500,
    activeMs: 3800,
    bytes: 1900,
  })
  expect(warm.converted).toMatchObject({ conversionMs: 0, firstByteMs: 100 })
  expect(
    compareRoutes(clip, null, { ...link, bytesPerSecond: 2000 })[0].direct
      .bytesPerSecond,
  ).toBeNull()
})

test('a changed output cannot silently replace the fixed original', () => {
  for (const [change, reason] of [
    [{ height: 120 }, 'quality'],
    [{ original: false }, 'track'],
    [{ bytes: [1000] }, 'duration'],
    [{ bytes: [1000, 0, 1000] }, 'missing-media'],
  ] as const) {
    const output = { ...clip, conversionMs: 10, ...change }
    const [cold] = compareRoutes(clip, output, link)
    expect(cold.converted).toMatchObject({
      comparable: false,
      reason,
      transformed: true,
    })
    expect(cold.converted).not.toHaveProperty('movingWithAudioMs')
    expect(cold.direct.height).toBe(180)
  }
})

test('metadata alone and an unconfirmed original cannot start a comparison', () => {
  expect(() => compareRoutes({ ...clip, bytes: [] }, null, link)).toThrow(
    'missing-media',
  )
  expect(() => compareRoutes({ ...clip, original: false }, null, link)).toThrow(
    'track',
  )
})

test('cold setup does not change the payload counted after the burst', () => {
  const output = { ...clip, bytes: [5794, 74209], conversionMs: 1155 }
  const runs = compareRoutes({ ...clip, bytes: [40000, 40000] }, output, {
    bytesPerSecond: 40000,
    proxyBytesPerSecond: 40000,
    latencyMs: 50,
  })
  for (const run of runs) expect(run.converted).toMatchObject({ bytes: 40003 })
})

test('invalid probe data cannot supply a bitrate or certify the original', () => {
  const streams = [
    { index: 0, codec_name: 'h264', height: 180 },
    { index: 1, codec_name: 'aac', tags: { language: 'eng' } },
  ]
  const packet = { stream_index: 0, size: '100', pts_time: '0.01' }
  const packets = [packet, packet, { ...packet, stream_index: 1 }]
  expect(probeClip({ streams, packets }).bytes[0]).toBe(300)
  for (const invalid of [
    null,
    { streams },
    { streams: [null], packets },
    { streams: [streams[0], { ...streams[1], tags: 'eng' }], packets },
    { streams, packets: [{ ...packet, size: '-1' }] },
    { streams, packets: [{ ...packet, pts_time: 'unknown' }] },
    { streams, packets: [{ ...packet, stream_index: 3 }] },
  ])
    expect(() => probeClip(invalid)).toThrow('invalid-probe')
})
