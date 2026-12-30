// Structural input at the same boundary as Motor v1 analyze(), after decoding.
type Timed = { atMs: number }
type Trial = {
  version: number
  clock: string
  pid: number
  seekToMs: number
  closedAtMs: number
  events: (Timed & { kind: string })[]
  frames: (Timed & { pixels: Uint8Array })[]
  audio: (Timed & {
    format: string
    channels: number
    sampleRate: number
    discontinuity?: boolean
    pcm: Uint8Array
  })[]
}

const capabilities = {
  windows: { audio: 'process-tree', picture: 'client-area' },
  browser: { audio: 'tab', picture: 'tab' },
  android: { reason: 'projection-and-playback-permission-required' },
  cast: { reason: 'receiver-output-unavailable' },
} as const

// Supplied by the isolated observer independently of the manifest.
type Observation = {
  device: keyof typeof capabilities
  synthetic: boolean
  permission: boolean
  protectedSurface: boolean
  expectedPid: number
  audio: string
  picture: string
  exclusive: boolean
  tracksReleased: boolean
  tab?: { expected: number; audio: number; picture: number }
}

const limits = { pictureGapMs: 250, audioErrorMs: 1, teardownMs: 3000 }
const controls = ['play', 'pause', 'seek', 'resume', 'stop', 'exit']

function timeline(t: Trial) {
  return (
    t.version === 1 &&
    t.clock === 'monotonic-ms' &&
    Number.isFinite(t.seekToMs) &&
    t.seekToMs >= 0 &&
    t.events.length === controls.length &&
    t.events.every(
      ({ kind, atMs }, i) =>
        kind === controls[i] &&
        Number.isFinite(atMs) &&
        atMs >= 0 &&
        (i === 0 || atMs > t.events[i - 1].atMs),
    ) &&
    Number.isFinite(t.closedAtMs)
  )
}

function validPicture(
  frame: Trial['frames'][number],
  previous: number,
  first: boolean,
) {
  return (
    Number.isFinite(frame.atMs) &&
    (first ? frame.atMs >= previous : frame.atMs > previous) &&
    frame.pixels instanceof Uint8Array &&
    frame.pixels.length === 160 * 90
  )
}

function pictures(t: Trial, play: number, stop: number) {
  let previous = play
  let maxGapMs = 0
  for (const [i, frame] of t.frames.entries()) {
    const { atMs } = frame
    if (!validPicture(frame, previous, i === 0)) {
      return { reason: 'invalid-picture' }
    }
    if (atMs > t.closedAtMs) return { reason: 'picture-after-close' }
    maxGapMs = Math.max(maxGapMs, Math.min(stop, atMs) - previous)
    previous = atMs
  }
  maxGapMs = Math.max(maxGapMs, stop - previous)
  return {
    count: t.frames.length,
    maxGapMs,
    reason:
      !t.frames.length ||
      t.frames[0].atMs >= stop ||
      maxGapMs > limits.pictureGapMs
        ? 'picture-gap'
        : null,
  }
}

type Packet = Trial['audio'][number]

function validFormat({ sampleRate, channels }: Packet) {
  return (
    Number.isInteger(sampleRate) &&
    sampleRate >= 8000 &&
    sampleRate <= 192000 &&
    Number.isInteger(channels) &&
    channels >= 1 &&
    channels <= 8
  )
}

function sameFormat(block: Packet, first: Packet) {
  return (
    block.format === 's16le' &&
    block.channels === first.channels &&
    block.sampleRate === first.sampleRate
  )
}

function validPacket({ pcm, channels, atMs }: Packet, previous: number) {
  return (
    pcm instanceof Uint8Array &&
    pcm.length > 0 &&
    pcm.length % (channels * 2) === 0 &&
    Number.isFinite(atMs) &&
    atMs >= 0 &&
    atMs > previous
  )
}

function sound(t: Trial, play: number, stop: number) {
  const first = t.audio[0]
  if (!first) return { reason: 'audio-gap' }
  if (!validFormat(first)) return { reason: 'invalid-format' }
  const { sampleRate, channels } = first
  let samples = 0
  let maxErrorMs = 0
  let previous = -Infinity
  let endMs = first.atMs
  for (const block of t.audio) {
    if (!sameFormat(block, first) || !validPacket(block, previous))
      return { reason: 'invalid-packet' }
    if (block.discontinuity) return { reason: 'audio-discontinuity' }
    // Anchor to the first packet so small per-packet errors cannot accumulate.
    const expected = first.atMs + (samples * 1000) / sampleRate
    maxErrorMs = Math.max(
      maxErrorMs,
      Math.abs(block.atMs - expected),
      Math.abs(block.atMs - endMs),
    )
    previous = block.atMs
    const count = block.pcm.length / (channels * 2)
    samples += count
    endMs = block.atMs + (count * 1000) / sampleRate
    if (endMs > t.closedAtMs + limits.audioErrorMs)
      return { reason: 'audio-after-close' }
  }

  maxErrorMs = Math.max(maxErrorMs, first.atMs - play, stop - endMs)
  return {
    samples,
    endMs,
    maxErrorMs,
    reason: maxErrorMs > limits.audioErrorMs ? 'audio-gap' : null,
  }
}

export function digitalCapture(o: Observation, trial?: Trial) {
  const { device } = o
  const capability = capabilities[device]
  const base = { version: 1, device, capability, limits }
  const reject = (reason: string, verdict = 'unsupported') => ({
    ...base,
    verdict,
    reason,
  })
  if ('reason' in capability) return reject(capability.reason)
  if (o.synthetic !== true) return reject('synthetic-only')
  if (o.permission !== true) return reject('permission-required')
  if (o.protectedSurface !== false) return reject('protected-surface')
  if (
    o.exclusive !== true ||
    o.audio !== capability.audio ||
    o.picture !== capability.picture
  )
    return reject('unisolated-output')
  if (device === 'browser') {
    const tab = o.tab
    if (
      !tab ||
      !Number.isSafeInteger(tab.expected) ||
      tab.expected < 0 ||
      tab.audio !== tab.expected ||
      tab.picture !== tab.expected
    )
      return reject('foreign-tab')
  }
  if (!trial) return reject('missing-capture', 'inconclusive')
  if (
    !Number.isSafeInteger(o.expectedPid) ||
    o.expectedPid <= 0 ||
    trial.pid !== o.expectedPid
  )
    return reject('foreign-process', 'failed')
  if (!timeline(trial)) return reject('invalid-timeline', 'inconclusive')

  const [play, , , , stop, exit] = trial.events.map((event) => event.atMs)
  const closeMs = trial.closedAtMs - stop
  const exitMs = exit - stop
  const picture = pictures(trial, play, stop)
  const audio = sound(trial, play, stop)
  const cleaned =
    audio.reason !== 'audio-after-close' &&
    picture.reason !== 'picture-after-close' &&
    o.tracksReleased === true &&
    closeMs >= 0 &&
    Math.max(closeMs, exitMs) <= limits.teardownMs
  const reason = cleaned
    ? (picture.reason ?? audio.reason)
    : 'cleanup-incomplete'
  return {
    ...base,
    source: 'synthetic',
    origin: 'observer-start',
    clock: 'monotonic-ms',
    play,
    stop,
    seekToMs: trial.seekToMs,
    closeMs,
    exitMs,
    cleaned,
    picture,
    audio,
    verdict: !cleaned ? 'failed' : reason ? 'inconclusive' : 'passed',
    reason,
  }
}
