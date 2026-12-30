// #5613. One-second payloads on a virtual clock. A cold route spends two
// round trips preparing. Warm keeps the route, never the media buffer.
// node frontend/scripts/compare-routes.ts (FFmpeg and ffprobe on PATH).
import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { startOutcome } from '../../packages/finder/playback-start.ts'

type Clip = { height: number; original: boolean; bytes: readonly number[] }
type Link = {
  bytesPerSecond: number
  latencyMs: number
  proxyBytesPerSecond: number
}

function simulate(
  clip: Clip,
  preparationMs: number,
  latencyMs: number,
  speed: number,
  conversionMs = 0,
) {
  const rate = speed / 1000
  const firstByteMs = preparationMs + conversionMs + latencyMs
  const [first, ...rest] = clip.bytes
  const ready = firstByteMs + first / rate
  const { startMs } = startOutcome([
    { type: 'started', trigger: 'play', at: 0 },
    { type: 'picture', moving: true, at: ready },
    { type: 'sound', state: 'playing', at: ready },
  ])
  let transferred = first
  let arrival = ready
  let playing = ready
  let waits = 0
  let waitMs = 0
  for (const bytes of rest) {
    transferred += bytes
    arrival = firstByteMs + transferred / rate
    playing += 1000
    if (arrival > playing) {
      waits++
      waitMs += arrival - playing
      playing = arrival
    }
  }
  // Continuous transfer, no buffer cap. Exclude the initial burst (#5598).
  const bytes = Math.max(0, transferred - speed)
  const activeMs = bytes / rate
  return {
    height: clip.height,
    payloadBytes: transferred,
    preparationMs,
    conversionMs,
    firstByteMs,
    movingWithAudioMs: startMs,
    bytes,
    activeMs,
    lastArrivalMs: arrival,
    bytesPerSecond:
      activeMs >= 1000 ? Math.round((bytes * 1000) / activeMs) : null,
    waits,
    waitMs,
    transformed: false,
    comparable: activeMs >= 1000,
    reason: activeMs >= 1000 ? null : 'short-sample',
  }
}

type Conversion = Clip & { conversionMs: number }

function mismatch(input: Clip, output: Clip) {
  if (!output.original) return 'track'
  if (!output.height || input.height !== output.height) return 'quality'
  if (input.bytes.length !== output.bytes.length) return 'duration'
  if (
    !output.bytes.length ||
    output.bytes.some((size) => !Number.isSafeInteger(size) || size <= 0)
  )
    return 'missing-media'
  return null
}

export function compareRoutes(
  input: Clip,
  converted: Conversion | null,
  link: Link,
) {
  const invalid = mismatch(input, input)
  if (invalid) throw new Error(invalid)
  if (
    Object.values(link).some((value) => !Number.isFinite(value) || value <= 0)
  )
    throw new Error('invalid-link')
  const reason = converted && mismatch(input, converted)
  const { latencyMs, bytesPerSecond, proxyBytesPerSecond } = link
  const relay = Math.min(bytesPerSecond, proxyBytesPerSecond)
  return (['cold', 'warm'] as const).map((cache) => {
    const preparation = cache === 'cold' ? latencyMs * 2 : 0
    return {
      cache,
      evidence: 'simulation',
      observedPlayback: false,
      direct: simulate(input, preparation, latencyMs, bytesPerSecond),
      proxy: simulate(input, preparation, latencyMs * 2, relay),
      converted:
        converted && !reason
          ? {
              ...simulate(
                converted,
                preparation,
                latencyMs * 2,
                relay,
                cache === 'cold' ? converted.conversionMs : 0,
              ),
              transformed: true,
              comparable: false,
              reason: 'reencoded',
            }
          : {
              comparable: false,
              transformed: !!converted,
              height: converted?.height,
              reason: reason ?? 'unsupported',
            },
    }
  })
}

// Only the committed synthetic clip (e2e/sustained-clip.ts). Stream 1 is
// its original by construction. Inspect silently before mapping that stream.
// Charge all packet payloads, including unused tracks on unmodified routes.
// The comparison window excludes encoder padding after the last whole second.
function inspect(input: Buffer): Clip {
  const data = execFileSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-protocol_whitelist',
      'pipe',
      '-show_entries',
      'stream=index,codec_name,height:stream_tags=language:packet=pts_time,size,stream_index',
      '-of',
      'json',
      'pipe:0',
    ],
    { input, maxBuffer: 4_000_000, windowsHide: true },
  )
  return probeClip(JSON.parse(data.toString()))
}

function fields(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function streamOf(value: unknown, index: number) {
  if (
    !fields(value) ||
    value.index !== index ||
    typeof value.codec_name !== 'string'
  )
    throw new Error('invalid-probe')
  const { height, tags } = value
  if (tags !== undefined && !fields(tags)) throw new Error('invalid-probe')
  return { codec: value.codec_name, height, language: tags?.language }
}

function packetOf(value: unknown, count: number) {
  if (!fields(value)) throw new Error('invalid-probe')
  const { stream_index: index, pts_time: time, size } = value
  if (
    typeof index !== 'number' ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= count
  )
    throw new Error('invalid-probe')
  return { index, time: decimal(time), size: payload(size) }
}

function decimal(value: unknown) {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    !Number.isFinite(Number(value))
  )
    throw new Error('invalid-probe')
  return Number(value)
}

function payload(value: unknown) {
  const size = decimal(value)
  if (!Number.isSafeInteger(size) || size <= 0) throw new Error('invalid-probe')
  return size
}

function probeData(value: unknown) {
  if (
    !fields(value) ||
    !Array.isArray(value.streams) ||
    !Array.isArray(value.packets)
  )
    throw new Error('invalid-probe')
  return { streams: value.streams.map(streamOf), packets: value.packets }
}

export function probeClip(value: unknown): Clip {
  const { streams, packets } = probeData(value)
  const [video, audio] = streams
  if (!video || typeof video.height !== 'number' || !audio)
    throw new Error('invalid-probe')
  const bytes = secondsOf(packets, streams.length)
  return {
    height: video.codec === 'h264' ? video.height : 0,
    original: audio.codec === 'aac' && audio.language === 'eng',
    bytes,
  }
}

function secondsOf(packets: unknown[], count: number) {
  const seconds = Array.from({ length: 60 }, () => ({
    size: 0,
    frames: 0,
    audio: false,
  }))
  for (const packet of packets) {
    const { time, size, index } = packetOf(packet, count)
    const second = seconds[Math.floor(time)]
    if (!second) continue
    second.size += size
    if (index === 0) second.frames++
    if (index === 1) second.audio = true
  }
  return seconds.map((second) =>
    second.frames >= 2 && second.audio ? second.size : 0,
  )
}

function convert(input: Buffer): Conversion | null {
  const start = performance.now()
  const result = spawnSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-protocol_whitelist',
      'pipe',
      '-i',
      'pipe:0',
      '-map',
      '0:v:0',
      '-map',
      '0:1',
      '-c:a',
      'copy',
      '-c:v',
      'libx264',
      '-threads',
      '1',
      '-crf',
      '23',
      '-f',
      'matroska',
      'pipe:1',
    ],
    { input, maxBuffer: 4_000_000, windowsHide: true },
  )
  const conversionMs = Math.round(performance.now() - start)
  if (result.status !== 0 || result.error) {
    console.error('conversion', result.status ?? result.error?.name ?? 'signal')
    return null
  }
  return { ...inspect(result.stdout), conversionMs }
}

if (import.meta.main) {
  const file = readFileSync(new URL('../e2e/sustained.mkv', import.meta.url))
  const input = inspect(file)
  const invalid = mismatch(input, input)
  if (invalid) throw new Error(invalid)
  const converted = convert(file)
  for (const proxyBytesPerSecond of [40_000, 15_000]) {
    const link = { bytesPerSecond: 40_000, latencyMs: 50, proxyBytesPerSecond }
    console.log(
      JSON.stringify({
        positionMs: 0,
        seconds: 60,
        originalStream: 1,
        video: 'h264',
        audio: 'aac',
        link,
        runs: compareRoutes(input, converted, link),
      }),
    )
  }
}
