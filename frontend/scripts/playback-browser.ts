import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, type Page } from 'playwright'
import { browserCadence } from '../../scripts/frame-cadence.ts'
import {
  generateReference,
  referenceTimeline,
  verifyReference,
} from '../../scripts/playback-reference.ts'

import { measurePulse, inspectSignal } from '../../scripts/playback-signal.ts'

// Decode the same WebM independently. No AudioDestination or playback tap.
async function decodedAudio(page: Page, bytes: string) {
  const data = await page.evaluate(async (encoded) => {
    const context = new OfflineAudioContext(2, 96000, 48000)
    try {
      const buffer = await context.decodeAudioData(
        Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)).buffer,
      )
      if (buffer.numberOfChannels !== 2)
        return { reason: 'channel-count' } as const
      return {
        left: Array.from(buffer.getChannelData(0)),
        right: Array.from(buffer.getChannelData(1)),
      }
    } catch (error) {
      return {
        reason:
          error instanceof DOMException ? 'decode-error' : 'web-audio-error',
      } as const
    }
  }, bytes)
  const source = 'offline-web-audio'
  if ('reason' in data)
    return { source, verdict: 'inconclusive', reason: data.reason }
  const pcm = {
    left: Float32Array.from(data.left),
    right: Float32Array.from(data.right),
  }
  const reference = referenceTimeline(25)
  const samples = pcm.left.length
  const expectedSamples = reference.durationMs * 48
  const signal = inspectSignal(pcm, samples / 48)
  if (!signal)
    return {
      source,
      samples,
      verdict: 'inconclusive',
      reason: 'incomplete-pcm',
    }
  const pulses = reference.tones.map((tone, i) => ({
    expectedMs: tone.atMs,
    channel: tone.channel,
    ...measurePulse(pcm, tone, i * 1000, (i + 1) * 1000),
  }))
  const failed = pulses.some(
    (p) =>
      p.onsetMs === null ||
      Math.abs(p.onsetMs - p.expectedMs) > 20 ||
      p.lostMs > 5 ||
      p.swappedMs > 0,
  )
  const complete = samples === expectedSamples
  const markersCovered = samples >= 48 * 1700
  return {
    source,
    samples,
    expectedSamples,
    signal,
    pulses,
    coverage: complete ? 'complete' : 'partial',
    markerVerdict: !markersCovered
      ? 'inconclusive'
      : failed
        ? 'failed'
        : 'passed',
    verdict: !complete ? 'inconclusive' : failed ? 'failed' : 'passed',
  }
}

async function observe(page: Page, bytes: string, sample: boolean) {
  return page.evaluate(
    async ({ bytes, sample }) => {
      const video = document.createElement('video')
      video.muted = true
      video.src = 'data:video/webm;base64,' + bytes
      document.body.replaceChildren(video)
      const canvas = document.createElement('canvas')
      canvas.width = 160
      canvas.height = 96
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!
      const frames: {
        atMs: number
        mediaMs: number
        frameId: number
        bottomId: number
      }[] = []
      let readMs = 0
      const origin = performance.now()
      function read(_: number, meta: VideoFrameCallbackMetadata) {
        const start = performance.now()
        ctx.drawImage(video, 0, 0)
        const pixels = ctx.getImageData(0, 0, 160, 96).data
        function counter(y: number) {
          let id = 0
          for (let bit = 0; bit < 8; bit++)
            if (pixels[(160 * y + bit * 20 + 10) * 4] > 127) id |= 1 << bit
          return id
        }
        frames.push({
          atMs: start - origin,
          mediaMs: meta.mediaTime * 1000,
          frameId: counter(4),
          bottomId: counter(92),
        })
        readMs += performance.now() - start
        video.requestVideoFrameCallback(read)
      }
      if (sample) video.requestVideoFrameCallback(read)
      const ended = new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout')), 8000)
        video.onended = () => {
          clearTimeout(timer)
          resolve()
        }
        video.onerror = () => {
          clearTimeout(timer)
          reject(new Error('media'))
        }
      })
      await Promise.all([video.play(), ended])
      const quality = video.getVideoPlaybackQuality()
      return {
        frames,
        readMs,
        elapsedMs: performance.now() - origin,
        total: quality.totalVideoFrames,
        dropped: quality.droppedVideoFrames,
        height: video.videoHeight,
      }
    },
    { bytes, sample },
  )
}

async function trial(
  page: Page,
  folder: string,
  control: 'clean' | 'impaired',
) {
  const path = generateReference(folder, 25, control)
  const source = verifyReference(path, 25)
  if (
    !('frames' in source) ||
    !source.frames ||
    source.verdict !== (control === 'clean' ? 'passed' : 'failed')
  )
    throw new Error('reference')
  const webm = path + '.webm'
  const conversion = spawnSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      path,
      '-sn',
      '-c:v',
      'libvpx-vp9',
      '-lossless',
      '1',
      '-c:a',
      'libopus',
      webm,
    ],
    { windowsHide: true },
  )
  if (conversion.status !== 0) throw new Error('conversion')
  const bytes = readFileSync(webm).toString('base64')
  const baseline = await observe(page, bytes, false)
  const { frames, ...instrumented } = await observe(page, bytes, true)
  const expected = source.frames
  const audio = await decodedAudio(page, bytes)
  return {
    control,
    sourceVerdict: source.verdict,
    expected: expected.length,
    observed: frames.length,
    baseline,
    instrumented,
    firstMs: frames[0]?.atMs ?? null,
    audio,
    ...browserCadence(frames, expected),
    observations: frames,
  }
}

async function run() {
  const folder = mkdtempSync(join(tmpdir(), 'playback-'))
  try {
    const browser = await chromium.launch({ headless: true })
    try {
      const page = await browser.newPage()
      const clean = await trial(page, folder, 'clean')
      const impaired = await trial(page, folder, 'impaired')
      return {
        version: 2,
        build: browser.version(),
        source: 'headless-canvas',
        origin: 'play-intent',
        unit: 'ms',
        audio: 'muted',
        physical: 'unsupported',
        clean,
        impaired,
      }
    } finally {
      await browser.close()
    }
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

if (import.meta.main)
  run()
    .then((report) => console.log(JSON.stringify(report)))
    .catch((error: unknown) => {
      const reasons = ['timeout', 'media', 'reference', 'conversion']
      const reason =
        error instanceof Error && reasons.includes(error.message)
          ? error.message
          : 'browser-or-codec'
      console.error(JSON.stringify({ verdict: 'inconclusive', reason }))
      process.exitCode = 1
    })
