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
  const {
    streams,
    packets,
  }: {
    streams: {
      index: number
      codec_name: string
      height?: number
      tags?: { language?: string }
    }[]
    packets: { pts_time: string; size: string; stream_index: number }[]
  } = JSON.parse(data.toString())
  const [video, audio] = streams
  const seconds = Array.from({ length: 60 }, () => ({
    size: 0,
    frames: 0,
    audio: false,
  }))
  for (const packet of packets) {
    const second = seconds[Math.floor(Number(packet.pts_time))]
    if (!second) continue
    second.size += Number(packet.size)
    if (packet.stream_index === 0) second.frames++
    if (packet.stream_index === 1) second.audio = true
  }
  return {
    height: video?.codec_name === 'h264' ? (video.height ?? 0) : 0,
    original:
      audio?.index === 1 &&
      audio.codec_name === 'aac' &&
      audio.tags?.language === 'eng',
    bytes: seconds.map((second) =>
      second.frames >= 2 && second.audio ? second.size : 0,
    ),
  }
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
