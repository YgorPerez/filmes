import type { Page } from '@playwright/test'
import { measureWindow } from '../scripts/playback-window'
import {
  type Tone,
  ENGLISH,
  expectTone,
  listen,
  pictureAt,
  playFile,
} from './embedded-audio-support'
import { expect, loginAsBruno, test } from './support'

test('Play presents changing pictures and the original test tone', async ({
  page,
  browser,
}) => {
  const port = Number(process.env.E2E_CONTROL_PORT)
  const file = port
    ? 'http://127.0.0.1:' + port + '/control.mp4'
    : 'audio-tracks.mkv'
  await loginAsBruno(page)
  await page.addInitScript(() => {
    // Let Web Audio read the cross-origin synthetic clip.
    new MutationObserver(() => {
      for (const video of document.querySelectorAll('video:not([crossorigin])'))
        if (video instanceof HTMLVideoElement) video.crossOrigin = 'anonymous'
    }).observe(document, { childList: true, subtree: true })
    document.addEventListener(
      'click',
      (event) => {
        const button =
          event.target instanceof Element && event.target.closest('button')
        if (
          button &&
          /Assistir filme|Continuar de/.test(
            button.getAttribute('aria-label') ?? button.textContent ?? '',
          )
        )
          performance.mark('intent')
      },
      true,
    )
  })
  const duration = process.env.E2E_CONTROL_LONG === '1' ? 600_000 : 10_000
  const attempts = port ? ['cold', 'warm'] : ['fixture']
  test.setTimeout(attempts.length * (60_000 + duration))
  for (const attempt of attempts) {
    console.log(browser.version(), attempt, 'started')
    await test.step(attempt, () => playControl(page, file, port ? duration : 0))
    console.log(attempt, 'finished')
  }
})

async function playControl(page: Page, file: string, windowMs: number) {
  const video = await playFile(page, file, { language: 'en' })
  await listen(video)
  const picture = () =>
    pictureAt(video, { x: 0.1, y: 0.1, width: 0.8, height: 0.8 }, [64, 36])
  const first = await picture()
  await expectTone(page, ENGLISH)
  await expect
    .poll(async () => JSON.stringify(await picture()) !== JSON.stringify(first))
    .toBe(true)
  const start = await video.evaluate((v: HTMLVideoElement) => ({
    ms: performance.measure('motion and tone', 'intent').duration,
    height: v.videoHeight,
    seconds: v.currentTime,
  }))
  expect(start.height).toBe(windowMs ? 720 : 54)
  if (!windowMs) return
  console.log(start)
  const { initial, samples } = await video.evaluate(
    async (v: HTMLVideoElement, duration) => {
      const end = performance.now() + duration
      let waiting: number | undefined
      let waitingMs = 0
      let interrupted = false
      const begin = () => {
        waiting ??= Math.min(end, performance.now())
      }
      const resume = () => {
        if (waiting !== undefined)
          waitingMs += Math.min(end, performance.now()) - waiting
        waiting = undefined
      }
      const interrupt = () => {
        interrupted = true
      }
      const sample = () => {
        const at = performance.now()
        const quality = v.getVideoPlaybackQuality()
        const tone = (window as unknown as Tone).tone()
        return {
          at,
          position: v.currentTime,
          frame: quality.totalVideoFrames - quality.droppedVideoFrames,
          height: v.videoHeight,
          ready:
            !interrupted &&
            !v.paused &&
            !v.ended &&
            !v.seeking &&
            !v.error &&
            v.playbackRate === 1 &&
            v.videoHeight === 720 &&
            (waiting !== undefined || Math.abs(tone - 440) < 20),
          waitingMs:
            waitingMs +
            (waiting === undefined ? 0 : Math.min(end, at) - waiting),
          cache: false,
          cue: false,
        }
      }
      v.addEventListener('waiting', begin)
      v.addEventListener('playing', resume)
      v.addEventListener('seeking', interrupt)
      v.addEventListener('pause', interrupt)
      const initial = sample()
      const samples = []
      let current = initial
      while (current.at < initial.at + duration) {
        await new Promise<void>((resolve) => setTimeout(resolve, 250))
        current = sample()
        samples.push(current)
      }
      v.removeEventListener('waiting', begin)
      v.removeEventListener('playing', resume)
      v.removeEventListener('seeking', interrupt)
      v.removeEventListener('pause', interrupt)
      return { initial, samples }
    },
    windowMs,
  )
  const result = measureWindow(initial, samples, windowMs)
  console.log(result)
  expect.soft(result.complete).toBe(true)
  expect.soft(result.progress).toBeGreaterThan(0)
  if (windowMs === 600_000) expect.soft(result.verdict).toBe('pass')
  await expectTone(page, ENGLISH)
}
