import { expect, it } from 'vite-plus/test'
import { analyze, readManifest } from './motor-evidence.ts'

function markerPosition(i: number) {
  if (i < 15) return i
  if (i < 30) return 15
  return i < 45 ? 40 : i - 5
}

function trial(hz = 440) {
  const events = ['play', 'pause', 'seek', 'resume', 'stop', 'exit'].map(
    (kind, i) => ({ kind, atMs: i * 1500 }),
  )
  const audio = Buffer.alloc(6000 * 16)
  const frames = Array.from({ length: 60 }, (_, i) => {
    const moving = i < 15 || i >= 45
    const position = markerPosition(i)
    const pixels = Buffer.alloc(14400, moving ? (i % 2) * 120 : 0)
    pixels.fill(0, 0, 1440)
    for (let y = 0; y < 9; y++)
      pixels.fill(255, y * 160, y * 160 + Math.round(position * 1.6))
    if (moving)
      for (let j = i * 800; j < (i + 1) * 800; j++)
        audio.writeInt16LE(
          Math.round(3000 * Math.sin((2 * Math.PI * hz * j) / 8000)),
          2 * j,
        )
    return { atMs: i * 100, pixels }
  })
  return {
    version: 1,
    clock: 'monotonic-ms',
    pid: 23,
    events,
    seekToMs: 4000,
    closedAtMs: 6100,
    frames,
    audio: [
      { atMs: 0, sampleRate: 8000, channels: 1, format: 's16le', pcm: audio },
    ],
  }
}
it('measures a synthetic play, pause, seek, resume and close', () => {
  expect(analyze(trial()).passed).toBe(true)
})
it('rejects another tone at the same volume', () => {
  expect(analyze(trial(880)).passed).toBe(false)
})
it.each([
  'silent',
  'gap',
  'frozen',
  'drift',
  'missed seek',
  'no close',
  'noise on pause',
  'late exit',
  'missing event',
])('rejects %s', (fault) => {
  const t = trial()
  if (fault === 'silent') t.audio[0].pcm.fill(0)
  if (fault === 'gap') t.frames.splice(20, 8)
  if (fault === 'frozen')
    for (const frame of t.frames) frame.pixels.fill(0, 1440)
  if (fault === 'drift') t.frames[23].pixels.fill(255, 1440)
  if (fault === 'missed seek')
    t.frames.slice(30, 45).forEach((f) => f.pixels.set(t.frames[20].pixels))
  if (fault === 'no close') t.closedAtMs = NaN
  if (fault === 'noise on pause')
    t.audio[0].pcm.copy(t.audio[0].pcm, 32000, 0, 8000)
  if (fault === 'late exit') t.events[5].atMs = 20000
  if (fault === 'missing event') t.events.splice(2, 1)
  expect(analyze(t).passed).toBe(false)
})

it('does not interpret missing PCM during pause as silence', () => {
  const t = trial()
  const b = t.audio[0]
  t.audio = [
    { ...b, pcm: b.pcm.subarray(0, 24000) },
    { ...b, atMs: 4500, pcm: b.pcm.subarray(72000) },
  ]
  expect(analyze(t).passed).toBe(false)
})
it('rejects duplicated audio instead of overwriting evidence', () => {
  const t = trial()
  t.audio.push(t.audio[0])
  expect(analyze(t).passed).toBe(false)
})
it('reads two-channel continuous chunks without averaging channels', () => {
  const t = trial()
  const b = t.audio[0]
  const pcm = Buffer.alloc(b.pcm.length * 2)
  for (let i = 0; i < b.pcm.length; i += 2)
    pcm.writeInt16LE(b.pcm.readInt16LE(i), i * 2 + 2)
  t.audio = [0, 3000].map((atMs) => ({
    ...b,
    channels: 2,
    atMs,
    pcm: pcm.subarray(atMs * 32, (atMs + 3000) * 32),
  }))
  expect(analyze(t).passed).toBe(true)
})

it('aligns slight timestamp jitter without hiding a dropped packet', () => {
  const t = trial()
  const b = t.audio[0]
  const packets = Array.from({ length: 600 }, (_, i) => ({
    ...b,
    atMs: i * 10 + (i % 2) * 0.15,
    pcm: b.pcm.subarray(i * 160, (i + 1) * 160),
  }))
  t.audio = packets
  expect(analyze(t).passed).toBe(true)
  Object.assign(packets[190], { discontinuity: true })
  expect(analyze(t).passed).toBe(false)
  packets.splice(190, 1)
  expect(analyze(t).passed).toBe(false)
})
it('detects process audio that continues after stop', () => {
  const t = trial()
  const b = t.audio[0]
  t.audio.push({ ...b, atMs: 6300, pcm: b.pcm.subarray(0, 1600) })
  expect(analyze(t).passed).toBe(false)
})

it('checks manifest fields before opening any capture file', () => {
  const t = trial()
  const data = {
    ...t,
    frames: [{ atMs: 1, path: 'frame.png' }],
    audio: [
      {
        atMs: 0,
        path: 'tone.raw',
        channels: 2,
        sampleRate: 44100,
        format: 's16le',
      },
    ],
  }
  expect(readManifest(JSON.stringify(data))).toEqual(data)
  for (const bad of [
    null,
    { ...data, frames: [{ atMs: 3 }] },
    { ...data, audio: [{ ...data.audio[0], channels: '2' }] },
    { ...data, events: [null] },
  ]) {
    expect(() => readManifest(JSON.stringify(bad))).toThrow(
      'invalid Motor capture manifest',
    )
  }
})
