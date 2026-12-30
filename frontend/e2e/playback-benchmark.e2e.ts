import {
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
        video.crossOrigin = 'anonymous'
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
  console.log(browser.version(), start)
  expect(start.height).toBe(port ? 720 : 54)
  if (!port) return
  const windowMs = process.env.E2E_CONTROL_LONG ? 600_000 : 10_000
  test.setTimeout(60_000 + windowMs)
  const result = await video.evaluate(async (v: HTMLVideoElement, duration) => {
    const startAt = performance.now()
    const initial = v.currentTime
    const frames = v.getVideoPlaybackQuality().totalVideoFrames
    let waiting: number | undefined
    let waitMs = 0
    let count = 0
    const begin = () => {
      if (waiting === undefined) {
        waiting = performance.now()
        count++
      }
    }
    const resume = () => {
      if (waiting !== undefined) waitMs += performance.now() - waiting
      waiting = undefined
    }
    v.addEventListener('waiting', begin)
    v.addEventListener('playing', resume)
    await new Promise<void>((resolve) => setTimeout(resolve, duration))
    resume()
    return {
      elapsedMs: performance.now() - startAt,
      progress: v.currentTime - initial,
      frames: v.getVideoPlaybackQuality().totalVideoFrames - frames,
      height: v.videoHeight,
      waitMs,
      count,
      ended: v.ended,
    }
  }, windowMs)
  console.log(result)
  expect(result.progress).toBeGreaterThan(0)
  expect(result.frames).toBeGreaterThan(0)
  expect(result.ended).toBe(false)
  await expectTone(page, ENGLISH)
})
