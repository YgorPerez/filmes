import { measurePair } from './lab-pair'
import { playControl } from './lab-capture'
import type { Page } from '@playwright/test'
import { expect, loginAsBruno, reactHydrated, test } from './support'
import {
  advancingVideo,
  filmPage,
  isolateEpisodePosition,
} from './playback-steps'
import { holdResolver } from './playback-support'

test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ page }) => {
  await page.route('**/*', (route) => {
    const { hostname } = new URL(route.request().url())
    if (hostname === 'localhost' || hostname === '127.0.0.1')
      return route.continue()
    // Keep the Cast SDK and poster requests offline too.
    return route.fulfill({ status: 204 })
  })
  await loginAsBruno(page)
  await isolateEpisodePosition(page)
})

// Keep browser times on one monotonic clock. A presented frame is evidence
// from Chrome's compositor, not a measurement of the physical display.
type Frame = {
  at: number
  width: number
  seconds: number
  presented: number
}
type Observation = {
  frames: Frame[]
  fault?: number
  pause?: number
  ended?: boolean
}
type LabWindow = Window & typeof globalThis & { lab: Observation }

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const log: Observation = { frames: [] }
    Object.assign(window, { lab: log })
    const watched = new WeakSet<HTMLVideoElement>()
    const watch = (video: HTMLVideoElement) => {
      if (watched.has(video)) return
      watched.add(video)
      video.addEventListener('error', () => {
        log.fault ??= performance.now()
      })
      video.addEventListener('pause', () => {
        log.pause ??= performance.now()
      })
      video.addEventListener('ended', () => {
        log.ended = true
      })
      const observe: VideoFrameRequestCallback = (_, frame) => {
        log.frames.push({
          presented: frame.presentedFrames,
          at: frame.presentationTime,
          width: frame.width,
          seconds: frame.mediaTime,
        })
        video.requestVideoFrameCallback(observe)
      }
      video.requestVideoFrameCallback(observe)
    }
    new MutationObserver(() => {
      for (const video of document.querySelectorAll<HTMLVideoElement>(
        'video[aria-label="Reprodução do filme"]',
      ))
        watch(video)
    }).observe(document, {
      childList: true,
      subtree: true,
      attributeFilter: ['aria-label'],
    })
  })
})

function now(page: Page) {
  return page.evaluate(() => performance.now())
}

async function presented(
  page: Page,
  after: number,
  width: number,
  seconds = 0,
) {
  const handle = await page.waitForFunction(
    ({ after, width, seconds }) =>
      (window as LabWindow).lab.frames.find(
        (frame) =>
          frame.at >= after &&
          frame.width === width &&
          frame.seconds >= seconds,
      ),
    { after, width, seconds },
    { timeout: 8000 },
  )
  return (await handle.jsonValue())!
}

async function report(result: object) {
  const body = JSON.stringify(result)
  console.log('lab-finder ' + body)
  await test
    .info()
    .attach('lab-finder', { body, contentType: 'application/json' })
}

test('Finder presents the requested quality after seeking while paused', async ({
  page,
}) => {
  await page.goto('/filme/tt9000106')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  const video = page.getByLabel('Reprodução do filme')
  const play = await now(page)
  await start.click()
  const first = await presented(page, play, 3840)
  expect(first.at - play).toBeLessThanOrEqual(8000)
  await advancingVideo(video, 0)
  await page.locator('[data-player]').focus()
  const pause = await now(page)
  await page.keyboard.press('k')
  await expect(video).toHaveJSProperty('paused', true)
  await page.waitForFunction(
    () => (window as LabWindow).lab.pause !== undefined,
  )
  const paused = await page.evaluate(() => (window as LabWindow).lab.pause!)
  expect(paused).toBeGreaterThanOrEqual(pause)
  const seek = await now(page)
  await page.keyboard.press('5')
  const sought = await presented(page, seek, 3840, 29.9)
  expect(sought.seconds).toBeCloseTo(30, 0)
  await expect(video).toHaveJSProperty('paused', true)
  await page.getByRole('button', { name: 'Qualidade: 4K' }).click()
  const request = page.waitForRequest('**/api/tv/resolver')
  const change = await now(page)
  await page.getByRole('radio', { name: '720p' }).click()
  expect((await request).postDataJSON()).toMatchObject({ exactQuality: 720 })
  await expect(video).toHaveJSProperty('videoWidth', 1280)
  await expect(video).toHaveJSProperty('currentTime', 30)
  await expect(video).toHaveJSProperty('paused', true)
  // The wide fixtures present one frame per second. The paused position
  // can be restored before Chrome submits another frame to the compositor.
  const restored = await now(page)
  await page.locator('[data-player]').focus()
  const resume = await now(page)
  await page.keyboard.press('k')
  const switched = await presented(page, change, 1280, 29.9)
  await advancingVideo(video, 30)
  await page.getByRole('button', { name: 'Qualidade: 720p' }).click()
  await expect(page.getByRole('radio', { name: '720p' })).toBeChecked()
  await page.keyboard.press('Escape')
  await expect(video).toHaveJSProperty('videoWidth', 1280)
  const playing = await video.elementHandle()
  const stop = await now(page)
  await page.getByRole('button', { name: 'Fechar o player' }).click()
  await expect(video).toHaveCount(0)
  await expect
    .poll(() => playing.evaluate((v) => (v as HTMLVideoElement).paused))
    .toBe(true)
  await report({
    startupMs: first.at - play,
    pauseMs: paused - pause,
    seekMs: sought.at - seek,
    switchMs: switched.at - change,
    positionRestoredMs: restored - change,
    resumeRequestedMs: resume - change,
    stopMs: (await now(page)) - stop,
    exactQuality: 720,
    first,
    sought,
    switched,
  })
})

test('cancelling aborts the pending lookup before any frame', async ({
  page,
}) => {
  const release = await holdResolver(page)
  const start = await filmPage(page)
  const pending = page.waitForRequest('**/api/tv/resolver')
  await start.click()
  const lookup = await pending
  const cancel = page.getByRole('button', { name: 'Cancelar', exact: true })
  await expect(cancel).toBeVisible()
  const aborted = page.waitForEvent(
    'requestfailed',
    (request) => request === lookup,
  )
  const at = await now(page)
  await cancel.click()
  release()
  await aborted
  const cancelMs = (await now(page)) - at
  await expect(page.getByLabel('Reprodução do filme')).toHaveCount(0)
  expect(await page.evaluate(() => (window as LabWindow).lab.frames)).toEqual(
    [],
  )
  await report({ cancelMs })
})

test('a broken file recovers to English-only playback without optional Portuguese subtitles', async ({
  page,
}) => {
  const start = await filmPage(page)
  const origin = new URL(page.url()).origin
  const attempts: string[][] = []
  await page.route('**/api/tv/resolver', (route) => {
    const { failedFiles } = route.request().postDataJSON() as {
      failedFiles: string[]
    }
    attempts.push(failedFiles)
    const broken = attempts.length === 1
    const fileId = broken ? 'broken' : 'english'
    return route.fulfill({
      json: {
        fileId,
        next: broken ? 1 : 2,
        remaining: broken ? 1 : 0,
        sources: [1, 2],
        originalAudio: ['en'],
        url: origin + '/' + fileId + '.webm',
      },
    })
  })
  await page.route('**/broken.webm', (route) =>
    route.fulfill({ contentType: 'video/webm', body: 'broken' }),
  )
  await page.route('**/english.webm', (route) =>
    route.fulfill({
      contentType: 'video/webm',
      path: 'e2e/fixture-english-480.webm',
    }),
  )
  let searched = false
  await page.route('**/api/tv/legendas', (route) => {
    searched = true
    return route.fulfill({ json: { delay: 0, subtitles: [] } })
  })
  const play = await now(page)
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  const first = await presented(page, play, 854)
  const fault = await page.evaluate(() => (window as LabWindow).lab.fault!)
  expect(fault).toBeGreaterThanOrEqual(play)
  expect(first.at).toBeGreaterThan(fault)
  expect(attempts).toEqual([[], ['broken']])
  await advancingVideo(video, 0)
  await expect(video).toHaveAttribute('src', /english\.webm$/u)
  await expect.poll(() => searched).toBe(true)
  const decoded = await video.evaluate((v: HTMLVideoElement) => ({
    audioBytes: (
      v as HTMLVideoElement & { webkitAudioDecodedByteCount: number }
    ).webkitAudioDecodedByteCount,
    subtitles: Array.from(v.textTracks).filter(
      (track) => track.mode !== 'disabled',
    ).length,
  }))
  expect(decoded.audioBytes).toBeGreaterThan(0)
  expect(decoded.subtitles).toBe(0)
  expect(first.at - play).toBeLessThanOrEqual(8000)
  await report({
    startupMs: first.at - play,
    recoveryMs: first.at - fault,
    first,
    ...decoded,
  })
})

test.afterEach(async ({ page }, info) => {
  if (info.status !== info.expectedStatus && !page.isClosed()) {
    const observed = await page.evaluate(() => (window as LabWindow).lab)
    if (observed) await report(observed)
  }
})

if (process.env.FILMES_LAB_TICKET) {
  test.use({ screenshot: 'off', trace: 'off', video: 'off' })
  const ticket = Number(process.env.FILMES_LAB_TICKET)
  for (const control of ['clean', 'impaired'] as const) {
    for (const phase of ['plain', 'capture', 'rerun', 'live'] as const) {
      test('observed ' + control + ' ' + phase, async ({ page }) => {
        const observation = await playControl(page, control, phase, ticket)
        console.log('lab-control ' + JSON.stringify(observation))
      })
    }
  }
}

if (process.env.FILMES_PAIR_OUTPUT) {
  test.use({ screenshot: 'off', trace: 'off', video: 'off' })
  test('paired web observation', async ({ page, browser }) => {
    const duration = process.env.FILMES_PAIR_MODE === 'smoke' ? 12000 : 600000
    test.setTimeout(duration + 60000)
    const result = await measurePair(
      page,
      browser,
      duration,
      Number(process.env.FILMES_PAIR_TICKET),
      process.env.FILMES_PAIR_PHASE === 'capture',
    )
    console.log('lab-pair ' + JSON.stringify(result))
  })
}
