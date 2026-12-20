import type { Locator, Page } from '@playwright/test'
import {
  audioProfile,
  audioProfileSet,
  DEFAULT_AUDIO_PROFILE,
} from '@filmes/engine'
import {
  engineRun,
  expect,
  loginAsBruno,
  reactHydrated,
  snap,
  test,
} from './support'

// Sincronização automática (#2048): Sal e Ferrugem (tt9000105) has a
// Portuguese subtitle matched by the clip's hash and another found by the
// title alone (fake-google.ts); the server serves the second aligned to the
// first.

test.describe.configure({ mode: 'default' })
const dialogue = 'a'.repeat(32)
const speech = Array.from({ length: 40 }, (_, i) => {
  const start = 1000 + i * 5000 + ((i * i) % 11) * 200
  return [start, start + 1000 + (i % 5) * 300]
})

async function motorScene(page: Page, streams: number) {
  await page.addInitScript(() => localStorage.setItem('finder-motor', '1'))
  await page.route(/^http:\/\/127\.0\.0\.1:11471\//, (route) => {
    const url = new URL(route.request().url())
    return route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json:
        url.pathname === '/filmes'
          ? { service: 'filmes-motor', ready: true }
          : { audio: 'en', streams, speech, videoFps: 24000 / 1001 },
    })
  })
}

async function motorDialogue(
  page: Page,
  streams: number,
  embedded = false,
  pending?: Promise<void>,
) {
  await motorScene(page, streams)
  const url = '/api/legendas/' + dialogue + '.vtt'
  await page.route('**' + url, (route) =>
    route.fulfill({
      contentType: 'text/vtt',
      body: 'WEBVTT\n\n00:00:04.000 --> 00:00:05.000\nOlá\n\n00:01:44.000 --> 00:01:45.000\nFim\n',
    }),
  )
  await page.route('**/api/tv/legendas', async (route) => {
    const body = route.request().postDataJSON()
    if (body.alignment) {
      if (embedded) {
        expect(body.alignment).toEqual({
          cues: speech.map((pair) => pair.map((t) => t + 3000)),
          speech,
        })
        return route.continue()
      }
      if (body.alignment.previous) {
        expect(body.alignment.previous).toEqual({ ratio: 1.04, offset: -3160 })
        return route.fulfill({
          json: { alignment: { ratio: 1, offset: -2000 } },
        })
      }
      expect(body.alignment).toEqual({
        subtitle: dialogue,
        speech,
        videoFps: 24000 / 1001,
        subtitleFps: 25,
      })
      await pending
      return route.fulfill({
        json: { alignment: { ratio: 1.04, offset: -3160 } },
      })
    }
    return route.fulfill({
      json: {
        delay: 0,
        subtitles: embedded
          ? []
          : [{ id: dialogue, url, fps: 25, language: 'pt-BR', match: 'hash' }],
      },
    })
  })
  await loginAsBruno(page)
  const { video, body } = await playSal(page)
  expect(body).toMatchObject({ liveSpeech: true })
  return video
}

test('later playback replaces the first correction without a seek', async ({
  page,
}) => {
  const video = await motorDialogue(page, 1)
  await expect.poll(async () => (await showing(video)).start).toBeCloseTo(1, 3)
  await video.evaluate((v: HTMLVideoElement) => {
    Object.defineProperty(v, 'currentTime', { configurable: true, value: 310 })
    v.dispatchEvent(new Event('timeupdate'))
  })
  await expect.poll(async () => (await showing(video)).start).toBeCloseTo(2, 3)
})

test('seeking into silence keeps the confirmed dialogue correction', async ({
  page,
}) => {
  const video = await motorDialogue(page, 1)
  await expect.poll(async () => (await showing(video)).start).toBeCloseTo(1, 3)
  await page.route(/filmes\/listen\?.*scene=3[0-9]/, (route) =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { audio: 'en', streams: 1, speech: [] },
    }),
  )
  const quiet = page.waitForResponse(/filmes\/listen\?.*scene=3[0-9]/)
  await video.evaluate((v: HTMLVideoElement) => {
    v.currentTime = 31
  })
  await (await quiet).finished()
  expect((await showing(video)).start).toBeCloseTo(1, 3)
})

test('first playback corrects file dialogue in place and keeps one keyboard delay', async ({
  page,
}) => {
  const video = await motorDialogue(page, 1)
  await expect.poll(async () => (await showing(video)).start).toBeCloseTo(1, 3)
  expect(
    await video.evaluate((v: HTMLVideoElement) => [
      v.paused,
      v.textTracks[0]?.cues?.[1]?.startTime,
    ]),
  ).toEqual([false, 105])
  await page.getByRole('button', { name: 'Áudio e legendas' }).press('Enter')
  const panel = page.getByRole('dialog', { name: 'Áudio e legendas' })
  await panel.getByRole('button', { name: '0,1 s depois' }).press('Enter')
  await expect
    .poll(async () => (await showing(video)).start)
    .toBeCloseTo(1.1, 3)
  await panel.getByRole('button', { name: 'Desfazer' }).press('Enter')
  await expect
    .poll(async () => (await showing(video)).start)
    .toBeCloseTo(4.1, 3)
  await video.evaluate(async (v: HTMLVideoElement) => {
    const sought = new Promise<void>((resolve) =>
      v.addEventListener('seeked', () => resolve(), { once: true }),
    )
    v.currentTime = 31
    await sought
  })
  const scene = page.waitForRequest(/filmes\/listen\?.*scene=/)
  await panel
    .getByRole('button', { name: 'Sincronizar de novo' })
    .press('Enter')
  await expect
    .poll(async () => (await showing(video)).start)
    .toBeCloseTo(1.1, 3)
  const read = new URL((await scene).url())
  expect(Number(read.searchParams.get('scene'))).toBeGreaterThanOrEqual(31)
  expect(
    await video.evaluate(
      (v: HTMLVideoElement) => !v.paused && v.currentTime >= 31,
    ),
  ).toBe(true)
})

test('a browser without audio selection cannot borrow timing from a dual audio file', async ({
  page,
}) => {
  const heard = page.waitForResponse(/filmes\/listen\?.*scene=/)
  const video = await motorDialogue(page, 2)
  await heard
  await expect.poll(async () => (await showing(video)).start).toBe(4)
  await page.getByRole('button', { name: 'Áudio e legendas' }).press('Enter')
  await expect(page.getByRole('button', { name: 'Desfazer' })).toHaveCount(0)
})

test('embedded dialogue uses observed intervals and retains the manual off choice', async ({
  page,
}) => {
  const video = await motorDialogue(page, 1, true)
  await video.evaluate((v: HTMLVideoElement, pairs) => {
    const track = v.addTextTrack('subtitles', 'Diálogo', 'pt-BR')
    track.mode = 'showing'
    for (const [start, end] of pairs)
      track.addCue(new VTTCue(start / 1000 + 3, end / 1000 + 3, 'Oi'))
  }, speech)
  await expect.poll(async () => (await showing(video)).start).toBeCloseTo(1, 1)
  await page.getByRole('button', { name: 'Áudio e legendas' }).press('Enter')
  await page.getByRole('button', { name: 'Desfazer' }).press('Enter')
  await expect.poll(async () => (await showing(video)).start).toBe(4)
  await page.getByRole('radio', { name: 'Sem legendas' }).press('Space')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.textTracks[0]?.mode))
    .toBe('disabled')
})

test('turning captions off rejects a pending correction', async ({ page }) => {
  const { promise, resolve } = Promise.withResolvers<void>()
  const asked = page.waitForRequest(
    (request) =>
      request.url().endsWith('/api/tv/legendas') &&
      Boolean(request.postDataJSON()?.alignment),
  )
  const video = await motorDialogue(page, 1, false, promise)
  const request = await asked
  await page.getByRole('button', { name: 'Áudio e legendas' }).press('Enter')
  await page.getByRole('radio', { name: 'Sem legendas' }).press('Space')
  resolve()
  await (await request.response())?.finished()
  await expect(page.getByRole('radio', { name: 'Sem legendas' })).toBeChecked()
  await expect(
    page.getByRole('radio', { name: /sincronizada automaticamente/ }),
  ).toHaveCount(0)
  expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false)
})

async function playSal(page: Page) {
  await page.goto('/filme/tt9000105')
  // The second test finds the position the first one left.
  const start = page.getByRole('button', {
    name: /^(Assistir filme|Continuar de)/,
  })
  await reactHydrated(start)
  const asked = page.waitForRequest('**/api/tv/legendas')
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  return { video, body: (await asked).postDataJSON() as object }
}

/** Opens Áudio e legendas and chooses the subtitle found by the title. */
async function chooseByTitle(page: Page) {
  await page.getByRole('button', { name: 'Áudio e legendas' }).click()
  const panel = page.getByRole('dialog', { name: 'Áudio e legendas' })
  const byTitle = panel.getByRole('radio', { name: /Português 2.*do título/ })
  await byTitle.click()
  await expect(byTitle).toBeChecked()
  return { panel, byTitle }
}

/** The showing track's file and its first cue's start, in s. */
const showing = (video: Locator) =>
  video.evaluate((v: HTMLVideoElement) => {
    const track = Array.from(v.textTracks).find((t) => t.mode === 'showing')
    const element = track?.id
      ? v.querySelector<HTMLTrackElement>(`#${track.id}`)
      : null
    return {
      src: element?.getAttribute('src'),
      start: track?.cues?.[0]?.startTime,
    }
  })

async function undoAndAgain(page: Page, panel: Locator, video: Locator) {
  const synced = await showing(video)
  await panel.getByRole('button', { name: 'Desfazer' }).click()
  await expect(panel.getByText('No tempo original da legenda')).toBeVisible()
  await expect.poll(async () => (await showing(video)).src).not.toBe(synced.src)
  await expect(
    panel.getByRole('radio', { name: /sincronizada automaticamente/ }),
  ).toHaveCount(0)
  const again = page.waitForResponse(
    /\/api\/legendas\/[0-9a-f]{32}\.vtt\?desde=\d+$/,
  )
  await panel.getByRole('button', { name: 'Sincronizar de novo' }).click()
  expect((await again).status()).toBe(200)
  await expect(
    panel.getByText('Sincronizada automaticamente', { exact: true }),
  ).toBeVisible()
  await expect
    .poll(async () => (await showing(video)).src)
    .toMatch(new RegExp(`^${synced.src}\\?desde=\\d+$`))
  return synced
}

async function delayOnTop(page: Page, panel: Locator, video: Locator) {
  await expect.poll(async () => (await showing(video)).start).toBeDefined()
  const before = (await showing(video)).start!
  const saved = page.waitForRequest(
    (request) =>
      request.url().endsWith('/api/tv/legendas') &&
      request.postDataJSON()?.delay === 100,
  )
  await panel.getByRole('button', { name: '0,1 s depois' }).click()
  await saved
  await expect
    .poll(async () => (await showing(video)).start)
    .toBeCloseTo(before + 0.1, 3)
}

test('a subtitle found by the title plays aligned, undoes, syncs again and takes the delay on top', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  const { video, body } = await playSal(page)
  expect(body).toMatchObject({ autosync: true })
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  const { panel, byTitle } = await chooseByTitle(page)
  await expect(byTitle).toHaveAccessibleName(/sincronizada automaticamente/)
  await expect(
    panel.getByText('Sincronizada automaticamente', { exact: true }),
  ).toBeVisible()
  await snap(page, info, 'subtitle-sync', panel)
  await undoAndAgain(page, panel, video)
  await delayOnTop(page, panel, video)
})

test('with the automatic sync off in Reprodução, the subtitle keeps its own timing', async ({
  page,
}) => {
  await engineRun((engine) =>
    engine.run(
      audioProfileSet({
        person: 'bruno',
        profile: { ...DEFAULT_AUDIO_PROFILE, subtitleAutosync: false },
      }),
      { owner: 'bruno' },
    ),
  )
  const saved = await engineRun((engine) =>
    engine.run(audioProfile({ person: 'bruno' }), { owner: 'bruno' }),
  )
  expect(saved.profile.subtitleAutosync).toBe(false)
  // A legacy Motor knows only the combined endpoint, which always decodes audio.
  const readings: string[] = []
  await page.addInitScript(() => localStorage.setItem('finder-motor', '1'))
  await page.route(/^http:\/\/127\.0\.0\.1:11471\//, (route) => {
    const path = new URL(route.request().url()).pathname
    const headers = { 'access-control-allow-origin': '*' }
    if (path === '/filmes')
      return route.fulfill({
        headers,
        json: { service: 'filmes-motor', ready: true },
      })
    if (path === '/filmes/embedded' || path === '/filmes/listen')
      readings.push(path)
    return route.fulfill({ headers, status: 404 })
  })
  await page.route('**/api/tv/legendas', async (route) => {
    const response = await route.fetch()
    const data = await response.json()
    await route.fulfill({ response, json: { ...data, local: ['embedded'] } })
  })
  const lookup = page.waitForResponse(/filmes\/embedded\?/)
  await loginAsBruno(page)
  const { body } = await playSal(page)
  expect(body).toMatchObject({ autosync: false })
  await lookup
  const { panel, byTitle } = await chooseByTitle(page)
  await expect(byTitle).not.toHaveAccessibleName(/sincronizada/)
  await expect(
    panel.getByRole('heading', { name: 'Sincronização' }),
  ).toHaveCount(0)
  expect(readings).toEqual(['/filmes/embedded'])
})
