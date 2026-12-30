import type { Page } from '@playwright/test'
import { labRecordings } from '../../scripts/lab-recording/index.ts'
import {
  sourceFrames,
  type Control,
} from '../../scripts/lab-integration/media.ts'
import {
  assess,
  callbackCoverage,
} from '../../scripts/lab-integration/observe.ts'
import { startLabStream } from './lab-stream'
import { filmPage } from './playback-steps'

type Recorder = ReturnType<ReturnType<typeof labRecordings>['start']>
type CaptureWindow = Window &
  typeof globalThis & {
    saveFrame: (slot: number, data: string) => Promise<void>
    captureDone?: boolean
    captureError?: boolean
    lab: {
      frames: { at: number; seconds: number; presented: number }[]
      ended?: boolean
    }
  }

async function arm(
  page: Page,
  url: string,
  run: Recorder,
  output: Map<number, Buffer>,
) {
  await page.exposeFunction('saveFrame', (slot: number, data: string) => {
    const bytes = Buffer.from(data, 'base64')
    if (
      !Number.isInteger(slot) ||
      slot < 0 ||
      slot >= 50 ||
      bytes.length !== 160 * 176 * 4 ||
      output.has(slot)
    )
      throw new Error('invalid-capture')
    run.append(Buffer.concat([Buffer.from([slot]), bytes]))
    output.set(slot, bytes)
  })
  await page.evaluate((url) => {
    const target = window as CaptureWindow
    const canvas = document.createElement('canvas')
    canvas.width = 160
    canvas.height = 176
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    const observer = new MutationObserver(() => {
      const video = document.querySelector<HTMLVideoElement>(
        'video[aria-label="Reprodução do filme"]',
      )
      if (!video) return
      observer.disconnect()
      const pending: Promise<void>[] = []
      const failure = () => {
        target.captureError = true
      }
      const observe: VideoFrameRequestCallback = (_, meta) => {
        if (video.currentSrc !== url) return failure()
        try {
          context.drawImage(video, 0, 0)
          const bytes = context.getImageData(0, 0, 160, 176).data
          let raw = ''
          for (let i = 0; i < bytes.length; i += 8192)
            raw += String.fromCharCode(...bytes.subarray(i, i + 8192))
          pending.push(
            target
              .saveFrame(Math.round(meta.mediaTime * 25), btoa(raw))
              .catch(failure),
          )
        } catch {
          // Only the capture category is safe to report.
          return failure()
        }
        video.requestVideoFrameCallback(observe)
      }
      video.requestVideoFrameCallback(observe)
      video.addEventListener(
        'ended',
        () => {
          void Promise.all(pending).then(() => {
            target.captureDone = true
          })
        },
        { once: true },
      )
    })
    observer.observe(document, {
      childList: true,
      subtree: true,
      attributeFilter: ['aria-label'],
    })
  }, url)
}

export async function playControl(
  page: Page,
  control: Control,
  phase: 'plain' | 'capture' | 'rerun' | 'live',
  ticket: number,
) {
  const source = sourceFrames(control)
  let stalls = 0
  const server = await startLabStream({
    vod: { path: source.file, contentType: 'video/mp4' },
    live: {
      init: 'e2e/fixture-hls/init.mp4',
      segments: ['e2e/fixture-hls/segment0.m4s'],
      seconds: 6,
      window: 4,
    },
    script: (_, attempt) => {
      if (control === 'clean' || attempt !== 1) return []
      stalls++
      return [{ afterBytes: 0, stallMs: 250 }]
    },
  })
  const output = new Map<number, Buffer>()
  let store: ReturnType<typeof labRecordings> | undefined
  let run: Recorder | undefined
  let stage = 'recording'
  try {
    if (phase === 'capture') {
      store = labRecordings()
      run = store.start(ticket)
    }
    stage = 'setup'
    const start = await filmPage(page)
    const url =
      phase === 'live'
        ? server.live
        : new URL('/lab-control.mp4', page.url()).href
    if (phase !== 'live')
      await page.route(url, async (route) =>
        route.fulfill({ response: await route.fetch({ url: server.vod }) }),
      )
    await page.route('**/api/tv/resolver', (route) =>
      route.fulfill({
        json: {
          fileId: 'control',
          next: 1,
          remaining: 0,
          sources: [1],
          originalAudio: ['en'],
          url,
        },
      }),
    )
    await page.route('**/api/tv/legendas', (route) =>
      route.fulfill({ json: { delay: 0, subtitles: [] } }),
    )
    if (run) await arm(page, url, run, output)
    stage = 'presentation'
    const intent = await page.evaluate(() => performance.now())
    await start.click()
    await page.waitForFunction(
      () => (window as CaptureWindow).lab.frames.length > 0,
      undefined,
      { timeout: 8000 },
    )
    stage = 'coverage'
    await page.waitForFunction(
      (phase) => {
        const target = window as CaptureWindow
        if (phase === 'capture')
          return target.captureDone || target.captureError
        if (phase !== 'live' && target.lab.ended) return true
        return (
          target.lab.frames.at(-1)!.seconds >=
          (phase === 'live' ? target.lab.frames[0].seconds + 0.25 : 1.96)
        )
      },
      phase,
      { timeout: 5000 },
    )
    const { samples, ...timing } = await page.evaluate((intent) => {
      const video = document.querySelector<HTMLVideoElement>(
        'video[aria-label="Reprodução do filme"]',
      )
      const quality = video?.getVideoPlaybackQuality()
      const { lab, captureError } = window as CaptureWindow
      return {
        samples: lab.frames,
        total: quality?.totalVideoFrames,
        dropped: quality?.droppedVideoFrames,
        startupMs: lab.frames[0].at - intent,
        lastMs: lab.frames.at(-1)!.at - intent,
        frames: lab.frames.length,
        captureError: !!captureError,
      }
    }, intent)
    const callbacks = phase === 'live' ? undefined : callbackCoverage(samples)
    stage = 'capture'
    const comparison = run ? assess(control, source, output) : undefined
    const result = timing.captureError
      ? 'capture-error'
      : timing.startupMs > 8000
        ? 'budget'
        : (comparison?.result ??
          (callbacks?.gaps.length ? 'capture-gap' : 'passed'))
    run?.finish(
      result === 'passed' || result === 'source' || result === 'playback'
        ? result
        : 'incomplete',
    )
    const summary = store?.summaries().find((row) => row.runId === run?.runId)
    const retained = run && store && [...store.replay(run.runId)]
    const replay = retained?.length
      ? assess(
          control,
          source,
          new Map(
            retained.map((block) => [block[0], Buffer.from(block.subarray(1))]),
          ),
        ).result
      : undefined
    return {
      control,
      phase,
      stalls,
      ...timing,
      callbacks,
      result,
      comparison,
      summary,
      replay,
      sha256: phase === 'live' ? undefined : source.sourceSha256,
    }
  } catch (error) {
    return {
      control,
      phase,
      stage,
      result:
        error instanceof Error && error.name === 'TimeoutError'
          ? 'timeout'
          : 'runner-error',
      runId: run?.runId,
    }
  } finally {
    try {
      store?.close()
    } finally {
      await server.close()
    }
  }
}
