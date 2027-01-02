import { digitalCapture } from '../frontend/scripts/digital-capture.ts'
import { browserCadence, cadence } from './frame-cadence.ts'
import {
  imageQualityReference,
  imageQualityReport,
} from './playback-image-quality.ts'
import { playbackMotion } from './playback-motion.ts'
import { referenceSamples, referenceTimeline } from './playback-reference.ts'
import { playbackSync } from './playback-sync.ts'

const timeline = referenceTimeline(25)
const clean = referenceSamples(timeline, 'clean')

function plane(frame: Buffer) {
  // The moving bar and both counters are grayscale in BGR0.
  return Uint8Array.from({ length: 160 * 96 }, (_, i) => frame[i * 4])
}

function capture(planes: Uint8Array[], audio: Buffer, interrupted: boolean) {
  return digitalCapture(
    {
      device: 'browser',
      synthetic: true,
      permission: true,
      protectedSurface: false,
      expectedPid: 1,
      audio: 'tab',
      picture: 'tab',
      exclusive: true,
      tracksReleased: true,
      tab: { expected: 1, audio: 1, picture: 1 },
    },
    {
      version: 1,
      clock: 'monotonic-ms',
      pid: 1,
      seekToMs: 800,
      closedAtMs: 2000,
      events: ['play', 'pause', 'seek', 'resume', 'stop', 'exit'].map(
        (kind, i) => ({ kind, atMs: [0, 400, 600, 800, 2000, 2040][i] }),
      ),
      frames: planes.map((pixels, i) => ({
        atMs: i * 40,
        pixels: pixels.subarray(0, 160 * 90),
      })),
      audio: [
        {
          atMs: 0,
          channels: 2,
          sampleRate: 48000,
          format: 's16le',
          pcm: interrupted ? audio.subarray(0, audio.length / 2) : audio,
        },
      ],
    },
  )
}

export function controlReport(control: 'clean' | 'impaired' | 'interrupted') {
  const impaired = control === 'impaired'
  const interrupted = control === 'interrupted'
  const samples = impaired ? referenceSamples(timeline, 'impaired') : clean
  const planes = samples.frames.map(plane)
  const frames = timeline.frames.map((stamp, i) => {
    const pixels = planes[i]
    let frameId = 0
    for (let bit = 0; bit < 8; bit++)
      if (pixels[bit * 20 + 10] > 127) frameId |= 1 << bit
    return { ...stamp, frameId, flash: pixels[64 * 160] > 127 }
  })
  const channel = (offset: number) =>
    Float32Array.from(
      { length: samples.audio.length / 4 },
      (_, i) => samples.audio.readInt16LE(i * 4 + offset) / 32768,
    )
  const cues = samples.cues
  const sync = playbackSync(timeline, {
    action: 'play',
    atMs: 0,
    mediaMs: 0,
    durationMs: timeline.durationMs,
    uncertaintyMs: 5,
    original: 'verified',
    ptBR: 'available',
    frames,
    active: cues,
    visible: interrupted ? undefined : cues,
    pcm: interrupted ? undefined : { left: channel(0), right: channel(2) },
  })
  // Independent detector targets at one common reference timestamp.
  const stamp = timeline.frames[20]
  const previous = plane(clean.frames[19]).slice(32 * 160, 64 * 160)
  const current = planes[20].slice(32 * 160, 64 * 160)
  const observed = current.slice()
  if (impaired) observed.set(previous.subarray(0, 16 * 160))
  const picture = imageQualityReference()
  if (impaired) picture.rgb.fill(0)
  return {
    control,
    cadence: cadence({ fps: timeline.fps, frames }),
    // Inject a scheduling delay without changing the encoded media clock.
    jitter: browserCadence(
      frames.map(({ atMs, frameId, mediaMs }, i) => ({
        atMs: atMs + (i >= 5 ? 120 : 0),
        mediaMs,
        frameId,
        bottomId: frameId,
      })),
      timeline.frames.map(({ mediaMs, frameId }) => ({
        mediaMs,
        frameId: impaired && frameId >= 8 && frameId < 12 ? 7 : frameId,
      })),
    ),
    sync,
    capture: capture(planes, samples.audio, interrupted),
    motion: playbackMotion({
      width: 160,
      height: 32,
      samples: [
        {
          ...stamp,
          current,
          previous,
          observed: interrupted ? undefined : observed,
        },
      ],
    }),
    quality: imageQualityReport({
      encoded: { width: 160, height: 96 },
      colorSpace: 'srgb',
      frames: [{ ...stamp, picture: interrupted ? undefined : picture }],
    }),
  }
}

export function inspectionControls() {
  const frames = [0, 1999].map((atMs) => ({ ...timeline.frames[0], atMs }))
  const silence = new Float32Array(96000)
  const pause = playbackSync(timeline, {
    action: 'pause',
    atMs: 0,
    mediaMs: 0,
    durationMs: 2000,
    uncertaintyMs: 5,
    original: 'verified',
    ptBR: 'absent',
    frames,
    pcm: { left: silence, right: silence },
  })
  // Reject a mislabeled candidate in analysis, without playing a dubbed track.
  const rejected = playbackSync(timeline, {
    action: 'switch',
    atMs: 0,
    mediaMs: 0,
    durationMs: 2000,
    uncertaintyMs: 5,
    original: 'dub',
    ptBR: 'absent',
    frames: timeline.frames,
  })
  return { pause, rejected }
}
