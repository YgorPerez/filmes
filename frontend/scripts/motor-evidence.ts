// Synthetic 10 s fixture only. Times share the observer's monotonic clock.
type Audio = {
  atMs: number
  sampleRate: number
  channels: number
  format: string
  discontinuity?: boolean
  pcm: Buffer
}
type Frame = { atMs: number; pixels: Buffer }
type Capture = {
  version: number
  clock: string
  pid: number
  events: { kind: string; atMs: number }[]
  audio: Audio[]
  frames: Frame[]
  closedAtMs: number
  seekToMs: number
}

// Project each channel onto the 440 Hz sine/cosine pair. A peak meter
// alone also accepts noise, a different track, or a stuck DC level.
function spectrum(samples: Float32Array, rate: number) {
  let power = 0,
    sin = 0,
    cos = 0
  for (const [i, value] of samples.entries()) {
    const angle = (2 * Math.PI * 440 * i) / rate
    sin += value * Math.sin(angle)
    cos += value * Math.cos(angle)
    power += value * value
  }
  return {
    rms: Math.sqrt(power / samples.length),
    fraction: power
      ? (2 * (sin * sin + cos * cos)) / (samples.length * power)
      : 0,
  }
}

function copyAudio(block: Audio, tracks: Float32Array[], offset: number) {
  const channels = tracks.length
  for (const [c, track] of tracks.entries()) {
    const firstSample = Math.max(0, -offset)
    const limit = Math.min(
      track.length - offset,
      block.pcm.length / (2 * channels),
    )
    for (let i = firstSample; i < limit; i++) {
      if (!Number.isNaN(track[i + offset])) return false
      track[i + offset] = block.pcm.readInt16LE(2 * (i * channels + c)) / 32768
    }
  }
  return true
}

// Align packet timestamps within one millisecond without changing PCM.
function packetOffset(ms: number, rate: number, next?: number) {
  const observed = Math.round((ms * rate) / 1000)
  return next !== undefined && Math.abs(observed - next) <= rate / 1000
    ? next
    : observed
}

function interrupted(block: Audio, offset: number, length: number) {
  return block.discontinuity && offset >= 0 && offset < length
}

function alignAudio(
  audio: Audio[],
  tracks: Float32Array[],
  from: number,
  rate: number,
) {
  const channels = tracks.length
  const length = tracks[0].length
  let next: number | undefined
  for (const block of audio) {
    if (block.sampleRate !== rate || block.channels !== channels)
      return { ok: false, reason: 'format changed' }
    const offset = packetOffset(block.atMs - from, rate, next)
    if (interrupted(block, offset, length))
      return { ok: false, reason: 'audio discontinuity' }
    next = offset + block.pcm.length / (2 * channels)
    if (!copyAudio(block, tracks, offset))
      return { ok: false, reason: 'overlapping audio' }
  }
}

function sound(audio: Audio[], from: number, to: number, moving: boolean) {
  const first = audio[0]
  if (!first) return { ok: false, reason: 'missing audio' }
  const { sampleRate: rate, channels } = first
  const size = Math.round(rate / 10)
  const count = Math.floor((to - from) / 100)
  const tracks = Array.from({ length: channels }, () =>
    new Float32Array(size * count).fill(NaN),
  )
  const failure = alignAudio(audio, tracks, from, rate)
  if (failure) return failure
  let good = 0,
    missing = 0
  for (let i = 0; i < count; i++) {
    const levels = tracks.map((t) =>
      spectrum(t.subarray(i * size, (i + 1) * size), rate),
    )
    if (levels.some((l) => !Number.isFinite(l.rms))) missing++
    else if (
      moving
        ? levels.some((l) => l.rms > 0.001 && l.fraction > 0.8)
        : levels.every((l) => l.rms < 0.001)
    )
      good++
  }
  return { ok: good === count && count >= 3, good, missing, count }
}

// Ignore the progress stripe and caption area when checking motion.
function changed(a: Frame, b: Frame) {
  let different = 0
  for (let i = 160 * 12; i < 160 * 68; i++)
    if (Math.abs(a.pixels[i] - b.pixels[i]) > 20) different++
  return different > 40
}

function position(frame: Frame) {
  const row = frame.pixels.subarray(640, 800)
  const edge = row.findIndex((v) => v < 128)
  if (edge < 0 || row.subarray(edge).some((v) => v > 160)) return NaN
  return (edge * 10000) / 160
}

function picture(frames: Frame[], from: number, to: number, moving: boolean) {
  const range = frames.filter((f) => f.atMs >= from && f.atMs < to)
  const times = [from, ...range.map((f) => f.atMs), to]
  const gap = Math.max(...times.slice(1).map((v, i) => v - times[i]))
  const changes = range.slice(1).filter((f, i) => changed(range[i], f)).length
  const positions = range.map(position)
  const start = positions[0],
    end = positions.at(-1) ?? NaN
  const advance = end - start
  const span = times[times.length - 2] - times[1]
  const motion = moving
    ? changes >= 2 && advance > 0 && Math.abs(advance - span) < 250
    : changes === 0 && Math.max(...positions) - Math.min(...positions) <= 65
  return {
    ok:
      range.length >= 3 &&
      gap <= 250 &&
      positions.every(Number.isFinite) &&
      motion,
    start,
    end,
    changes,
    gap,
  }
}

function validBlock(b: Audio) {
  return (
    b.format === 's16le' &&
    Number.isInteger(b.sampleRate) &&
    b.sampleRate >= 8000 &&
    b.sampleRate <= 192000 &&
    Number.isInteger(b.channels) &&
    b.channels >= 1 &&
    b.channels <= 8 &&
    b.pcm.length % (2 * b.channels) === 0 &&
    Number.isFinite(b.atMs)
  )
}

const actions = ['play', 'pause', 'seek', 'resume', 'stop', 'exit']
function valid(t: Capture) {
  return (
    t.version === 1 &&
    t.clock === 'monotonic-ms' &&
    Number.isInteger(t.pid) &&
    t.pid > 0 &&
    t.events.length === actions.length &&
    t.events.every(
      (e, i) =>
        e.kind === actions[i] &&
        Number.isFinite(e.atMs) &&
        e.atMs >= 0 &&
        e.atMs < 120000 &&
        (!i || e.atMs > t.events[i - 1].atMs),
    ) &&
    t.frames.every(
      (f, i) =>
        f.pixels.length === 14400 &&
        Number.isFinite(f.atMs) &&
        (!i || f.atMs > t.frames[i - 1].atMs),
    ) &&
    t.audio.every(validBlock)
  )
}

export function analyze(t: Capture) {
  if (!valid(t)) return { passed: false, reason: 'invalid capture' }
  const phases = t.events.slice(0, 4).map(({ kind, atMs }, i) => {
    const to = t.events[i + 1].atMs - 50
    // Startup includes process launch. Score the final steady second.
    const from = i === 0 ? Math.max(atMs + 300, to - 1000) : atMs + 300
    if (to - from < 300) return { kind, ok: false }
    const moving = i === 0 || i === 3
    const video = picture(t.frames, from, to, moving)
    const audio = sound(t.audio, from, to, moving)
    return { kind, video, audio, ok: video.ok && audio.ok }
  })
  const [, pause, seek, resume] = phases
  const target = seek.video?.start ?? NaN
  const jump = Math.abs(target - (pause.video?.end ?? NaN))
  const resumed = (resume.video?.start ?? NaN) - target
  const seekOk =
    Number.isFinite(t.seekToMs) &&
    Math.abs(target - t.seekToMs) <= 250 &&
    jump > 500 &&
    resumed >= 0 &&
    resumed < 800
  const stop = t.events[4].atMs,
    exit = t.events[5].atMs
  const closed =
    Number.isFinite(t.closedAtMs) &&
    t.closedAtMs >= stop &&
    !t.frames.some((f) => f.atMs > t.closedAtMs) &&
    t.closedAtMs - stop <= 3000 &&
    exit - stop <= 3000
  // A closed window alone cannot disprove lingering process audio.
  const trailingTone = t.audio.some((block) => {
    const sinceStop = Math.max(
      0,
      Math.ceil(((stop + 250 - block.atMs) * block.sampleRate) / 1000),
    )
    for (let i = sinceStop * block.channels * 2; i < block.pcm.length; i += 2) {
      if (Math.abs(block.pcm.readInt16LE(i)) > 32) return true
    }
    return false
  })
  return {
    passed: phases.every((p) => p.ok) && seekOk && closed && !trailingTone,
    trailingTone,
    phases,
    seekOk,
    closed,
  }
}

type FileRef = { path: string }
type Manifest = Omit<Capture, 'audio' | 'frames'> & {
  frames: (FileRef & { atMs: number })[]
  audio: (FileRef & Omit<Capture['audio'][number], 'pcm'>)[]
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function timedFile(value: unknown): value is FileRef & { atMs: number } {
  return (
    record(value) &&
    typeof value.atMs === 'number' &&
    typeof value.path === 'string'
  )
}

function audioFile(value: unknown) {
  return (
    record(value) &&
    value.format === 's16le' &&
    typeof value.channels === 'number' &&
    typeof value.sampleRate === 'number' &&
    (value.discontinuity === undefined ||
      typeof value.discontinuity === 'boolean') &&
    timedFile(value)
  )
}

function captureHeader(value: Record<string, unknown>) {
  return (
    value.version === 1 &&
    value.clock === 'monotonic-ms' &&
    typeof value.pid === 'number' &&
    typeof value.seekToMs === 'number' &&
    typeof value.closedAtMs === 'number'
  )
}

function manifest(value: unknown): value is Manifest {
  return (
    record(value) &&
    captureHeader(value) &&
    Array.isArray(value.events) &&
    value.events.every(
      (event: unknown) =>
        record(event) &&
        typeof event.kind === 'string' &&
        typeof event.atMs === 'number',
    ) &&
    Array.isArray(value.audio) &&
    value.audio.every(audioFile) &&
    Array.isArray(value.frames) &&
    value.frames.every(timedFile)
  )
}

export function readManifest(json: string) {
  const value = JSON.parse(json)
  if (!manifest(value)) throw new Error('invalid Motor capture manifest')
  return value
}
