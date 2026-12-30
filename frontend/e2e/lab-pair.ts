import { readFileSync } from 'node:fs'
import type { Browser, Page } from '@playwright/test'
import { resourceSampling } from '../../scripts/lab-integration/sampling.ts'
import { labRecordings } from '../../scripts/lab-recording/index.ts'
import { filmPage } from './playback-steps'
import { startLabStream } from './lab-stream'

async function resources(browser: Browser) {
  const cdp = await browser.newBrowserCDPSession()
  const totals = new Map<number, number>()
  let cpu = 0
  let peakMemoryMiB = 0
  let last = performance.now()
  const sampling = resourceSampling(last)
  async function sample() {
    const { processInfo } = await cdp.send('SystemInfo.getProcessInfo')
    let rss = 0
    for (const { id, cpuTime } of processInfo) {
      const status = readFileSync('/proc/' + id + '/status', 'utf8')
      const kib = Number(/^VmRSS:\s+(\d+) kB/mu.exec(status)?.[1])
      if (!Number.isFinite(kib)) throw new Error('memory-sample')
      rss += kib
      cpu += cpuTime - (totals.get(id) ?? 0)
      totals.set(id, cpuTime)
    }
    peakMemoryMiB = Math.max(peakMemoryMiB, rss / 1024)
    const now = performance.now()
    sampling.read(now)
    last = now
  }
  async function attempt() {
    try {
      await sample()
    } catch {
      // A process can exit between CDP enumeration and the RSS read.
      // Only report the missed reading, never the process or path.
      sampling.missed(performance.now())
    }
  }
  await attempt()
  const initialFailure = sampling.failure()
  if (initialFailure) {
    await cdp.detach()
    throw new Error(initialFailure)
  }
  const start = last
  let pending = Promise.resolve()
  const timer = setInterval(() => {
    pending = pending.then(attempt)
  }, 500)
  return async () => {
    clearInterval(timer)
    await pending
    await attempt()
    await cdp.detach()
    const ms = last - start
    return {
      cpuPercent: (cpu * 100000) / ms,
      peakMemoryMiB,
      ms,
      failure: sampling.failure(),
    }
  }
}

type Meter = Window &
  typeof globalThis & {
    appendPicture: (picture: string) => Promise<void>
    result?: {
      startupMs: number
      observedMs: number
      gapMs: number
      waitingMs: number
      frames: number
    }
    problem?: string
  }

async function arm(page: Page, duration: number, record: boolean) {
  await page.evaluate(
    ({ duration, record }) => {
      const target = window as Meter
      const canvas = document.createElement('canvas')
      canvas.width = 160
      canvas.height = 90
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!
      const audio = new AudioContext()
      const analyser = audio.createAnalyser()
      const silence = audio.createGain()
      silence.gain.value = 0
      analyser.connect(silence).connect(audio.destination)
      const pcm = new Float32Array(analyser.fftSize)
      let intent = 0
      document.addEventListener(
        'click',
        () => {
          intent = performance.now()
          void audio.resume().catch(() => {
            target.problem = 'audio'
          })
        },
        { once: true, capture: true },
      )
      const observer = new MutationObserver(() => {
        const video = document.querySelector<HTMLVideoElement>(
          'video[aria-label="Reprodução do filme"]',
        )
        if (!video) return
        observer.disconnect()
        audio.createMediaElementSource(video).connect(analyser)
        let finished = false
        let start = 0
        let previous: Uint8ClampedArray | undefined
        let waiting = 0
        let waitingMs = 0
        let lastFrame = 0
        let frames = 0
        let writes = Promise.resolve()
        let gapMs = 0
        let heartbeat = performance.now()
        const timer = setInterval(() => {
          const now = performance.now()
          if (now - heartbeat > 1000) gapMs += now - heartbeat
          heartbeat = now
          if (!start || now - start < duration) return
          clearInterval(timer)
          finished = true
          const end = start + duration
          if (!waiting && end - lastFrame > 1000) gapMs += end - lastFrame
          if (waiting) waitingMs += Math.max(0, end - waiting)
          void writes.then(() => {
            target.result = {
              startupMs: start - intent,
              observedMs: Math.min(now - start, duration),
              gapMs,
              waitingMs,
              frames,
            }
          })
        }, 100)
        video.addEventListener('waiting', () => {
          if (start && !waiting) waiting = performance.now()
        })
        video.addEventListener('playing', () => {
          if (waiting)
            waitingMs += Math.max(
              0,
              Math.min(start + duration, performance.now()) - waiting,
            )
          if (waiting) lastFrame = performance.now()
          waiting = 0
        })
        for (const event of ['error', 'ended', 'pause'])
          video.addEventListener(event, () => {
            target.problem = event
          })
        const frame: VideoFrameRequestCallback = () => {
          if (target.problem || finished) return
          const now = performance.now()
          if (
            !video.currentSrc.startsWith('blob:') ||
            video.videoWidth !== 160 ||
            video.videoHeight !== 90
          ) {
            target.problem = 'unexpected-source'
            return
          }
          if (start && !waiting && now - lastFrame > 1000)
            gapMs += now - lastFrame
          lastFrame = now
          frames++
          if (record || !start) ctx.drawImage(video, 0, 0)
          if (record) {
            const picture = canvas.toDataURL('image/jpeg', 0.8).split(',')[1]
            writes = writes
              .then(() => target.appendPicture(picture))
              .catch(() => {
                target.problem = 'capture'
              })
          }
          if (!start) {
            const pixels = ctx.getImageData(0, 0, 160, 90).data
            analyser.getFloatTimeDomainData(pcm)
            if (
              intent &&
              previous &&
              pixels.some((v, i) => Math.abs(v - previous![i]) > 12) &&
              pcm.some((v) => Math.abs(v) > 0.001)
            )
              start = now
            previous = pixels
          }
          video.requestVideoFrameCallback(frame)
        }
        video.requestVideoFrameCallback(frame)
      })
      observer.observe(document, {
        childList: true,
        subtree: true,
        attributeFilter: ['aria-label'],
      })
    },
    { duration, record },
  )
}

export async function measurePair(
  page: Page,
  browser: Browser,
  duration: number,
  ticket: number,
  record: boolean,
) {
  const start = await filmPage(page)
  const segment = 'e2e/fixture-hls/segment0.m4s'
  const server = await startLabStream({
    vod: { path: segment, contentType: 'video/mp4' },
    live: {
      init: 'e2e/fixture-hls/init.mp4',
      segments: [segment],
      seconds: 6,
      window: 5,
    },
  })
  const store = labRecordings()
  try {
    const run = record ? store.start(ticket) : undefined
    if (run)
      await page.exposeFunction('appendPicture', (picture: string) =>
        run.append(Buffer.from(picture, 'base64')),
      )
    await page.route('**/api/tv/resolver', (route) =>
      route.fulfill({
        json: {
          fileId: 'pair',
          next: 1,
          remaining: 0,
          sources: [1],
          originalAudio: ['en'],
          url: server.live,
        },
      }),
    )
    await page.route('**/api/tv/legendas', (route) =>
      route.fulfill({ json: { delay: 0, subtitles: [] } }),
    )
    const origin = new URL(server.live).origin
    let bytes = 0
    const sizes: Promise<void>[] = []
    page.on('requestfinished', (request) => {
      if (new URL(request.url()).origin === origin)
        sizes.push(
          request
            .sizes()
            .then((s) => {
              bytes += s.responseBodySize
            })
            .catch(() => {
              // Invalidate the measurement when Chrome lost the transfer size.
              bytes = NaN
            }),
        )
    })
    await arm(page, duration, record)
    const stop = await resources(browser)
    let usage
    let timing
    try {
      await start.click()
      await page.waitForFunction(
        () => !!((window as Meter).result || (window as Meter).problem),
        undefined,
        { timeout: duration + 20000 },
      )
      timing = await page.evaluate(() => ({
        result: (window as Meter).result,
        problem: (window as Meter).problem,
      }))
    } finally {
      // Stop sampling even on a timeout.
      usage = await stop()
    }
    await Promise.all(sizes)
    if (timing.problem || !timing.result) throw new Error('media-observation')
    if (usage.failure) throw new Error(usage.failure)
    if (!Number.isFinite(bytes) || bytes <= 0) throw new Error('network-gap')
    const { startupMs, frames, ...interval } = timing.result
    run?.finish(
      duration === 600000 &&
        !interval.gapMs &&
        startupMs <= 8000 &&
        interval.waitingMs < 6000
        ? 'passed'
        : 'incomplete',
    )
    return {
      startupMs,
      frames,
      windows: [interval],
      cpuPercent: usage.cpuPercent,
      peakMemoryMiB: usage.peakMemoryMiB,
      bandwidthKbps: (bytes * 8) / usage.ms,
      confirmedDefect: false,
      runId: run?.runId,
    }
  } finally {
    try {
      store.close()
    } finally {
      await server.close()
    }
  }
}
