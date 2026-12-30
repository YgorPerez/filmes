import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, type Page } from 'playwright'
import { cadence } from '../../scripts/frame-cadence.ts'
import {
  generateReference,
  verifyReference,
} from '../../scripts/playback-reference.ts'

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
  const complete =
    frames.length === expected.length &&
    frames.every(
      (frame, i) =>
        Math.abs(frame.mediaMs - expected[i].mediaMs) <= 10 &&
        frame.frameId === expected[i].frameId &&
        frame.bottomId === frame.frameId,
    )
  return {
    control,
    sourceVerdict: source.verdict,
    expected: expected.length,
    observed: frames.length,
    baseline,
    instrumented,
    firstMs: frames[0]?.atMs ?? null,
    coverage: complete ? 'matched' : 'inconclusive',
    cadence: complete ? cadence({ fps: 25, frames }) : null,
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
        version: 1,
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
