import type { Page } from '@playwright/test'
import {
  expectMoving,
  expectTone,
  GERMAN,
  listen,
  playFile,
  saveNothing,
} from './embedded-audio-support'
import { GOOGLE_PORT } from './servers'
import { expect, loginAsBruno, reactHydrated, snap, test } from './support'

// A Real-Debrid link whose first track is not German, with the converter out:
// another file is looked for, and she is asked before English plays (#3319).

const LINK = 'no-cors/audio-tracks.mkv'
const german = { language: 'de', remux: true, converted: ['en', 'de'] }

/** Real-Debrid's converter, out until the function it gives is called. */
async function converterOut(page: Page) {
  let out = true
  await page.route('**/converted/**', (route) =>
    out
      ? route.fulfill({
          status: 503,
          headers: { 'access-control-allow-origin': '*' },
        })
      : route.fallback(),
  )
  return () => (out = false)
}

/** The Conferências asked, each open until `answer`. */
async function checks(page: Page) {
  const seen = { asked: 0 }
  let answer: (found: object) => void = () => {}
  const held = new Promise<object>((resolve) => (answer = resolve))
  await page.route('**/api/tv/conferir', async (route) => {
    seen.asked++
    const json = await held
    await route.fulfill({ json }).catch(() => {})
  })
  return { seen, answer: (found: object) => answer(found) }
}

/** Every request the browser makes to play the film's own link. The page may
 * also try to read it (a fetch, refused for want of CORS), which plays nothing. */
function linkAsked(page: Page) {
  const asked: string[] = []
  page.on('request', (request) => {
    if (
      request.resourceType() === 'media' &&
      request.url().includes('/no-cors/')
    )
      asked.push(request.url())
  })
  return asked
}

/** Waits for the failure report, which says what the converter answered. */
async function converterReport(page: Page) {
  const report = await page.waitForRequest(
    (request) =>
      request.url().endsWith('/api/falhas') && request.method() === 'POST',
  )
  expect(report.postDataJSON()).toMatchObject({
    report: {
      code: 'converter_failed',
      steps: expect.arrayContaining([
        expect.objectContaining({
          step: 'conversion',
          origin: 'converter/unreachable',
          status: 503,
        }),
      ]),
    },
  })
}

const notice = (page: Page) =>
  page.getByRole('alertdialog', {
    name: 'Nenhum arquivo toca em alemão agora.',
  })
const another = (page: Page) =>
  page.getByRole('button', { name: 'Assistir em outro idioma' })

test(
  'nothing plays while it looks for a file, then the notice asks, and the keyboard answers (#3319)',
  { tag: '@layout' },
  async ({ page }, info) => {
    const link = linkAsked(page)
    const { seen, answer } = await checks(page)
    await loginAsBruno(page)
    await converterOut(page)
    const failed = page.waitForResponse(
      (response) => response.url().includes('t=5') && response.status() === 503,
    )
    const report = converterReport(page)
    const video = await playFile(page, LINK, {
      ...german,
      position: 5000,
      starts: false,
    })
    await failed
    await expect.poll(() => seen.asked).toBeGreaterThan(0)
    const loading = page.locator('[data-cut-area]')
    await expect(loading).toBeVisible()
    await expect(notice(page)).toHaveCount(0)
    answer({})
    await expect(notice(page)).toBeFocused()
    await expect(loading).toHaveCount(0)
    // What the converter answered reaches the server.
    await report
    expect(link).toEqual([])
    expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true)
    const phone = info.project.name === 'mobile'
    await expect(page.getByRole('link', { name: 'Abrir no app' })).toHaveCount(
      phone ? 1 : 0,
    )
    await expect(
      page.getByRole('link', { name: 'Instalar o Motor' }),
    ).toHaveCount(phone ? 0 : 1)
    await snap(page, info, 'notice', video.locator('..'))
    await snap(page, info, 'notice-page')
    await page.keyboard.press('Tab')
    await expect(another(page)).toBeFocused()
    await page.keyboard.press('Enter')
    // The player has the focus the notice had, with its keys.
    await expect(video.locator('..')).toBeFocused()
    await expect(video).toHaveAttribute('src', /audio-tracks\.mkv$/)
    await expectMoving(video)
    expect(
      await video.evaluate((v: HTMLVideoElement) => v.currentTime),
    ).toBeGreaterThanOrEqual(5)
    await expect(page.getByText('Alemão não toca aqui.')).toBeVisible()
  },
)

test('a file the check finds plays at the saved minute, with nothing asked', async ({
  page,
}) => {
  const { answer } = await checks(page)
  await loginAsBruno(page)
  await converterOut(page)
  const video = await playFile(page, LINK, {
    ...german,
    position: 5000,
    starts: false,
  })
  const fileId = 'c'.repeat(64)
  await page.route('**/api/tv/resolver', async (route) => {
    const { expectedFile } = route.request().postDataJSON() as {
      expectedFile?: string
    }
    expect(expectedFile).toBe(fileId)
    const original = (await (await route.fetch()).json()) as object
    await route.fulfill({
      json: {
        ...original,
        url: `http://localhost:${GOOGLE_PORT}/no-cors/audio-tracks-reversed.mkv`,
        fileId,
        selfSufficient: true,
        download: 'E2EDOWNLOAD2',
        audio: ['de'],
        originalAudio: ['de'],
        sourceDetails: undefined,
      },
    })
  })
  answer({ fileId })
  await expect(video).toHaveAttribute('src', /audio-tracks-reversed\.mkv$/)
  await expectMoving(video)
  expect(
    await video.evaluate((v: HTMLVideoElement) => v.currentTime),
  ).toBeGreaterThanOrEqual(5)
  await expect(notice(page)).toHaveCount(0)
})

test(
  '"Tentar de novo" asks the converter at once, and German plays when it is back',
  { tag: '@layout' },
  async ({ page }, info) => {
    const link = linkAsked(page)
    await loginAsBruno(page)
    const back = await converterOut(page)
    const video = await playFile(page, LINK, {
      ...german,
      position: 5000,
      starts: false,
    })
    const retry = page.getByRole('button', { name: 'Tentar de novo' })
    const press = () =>
      info.project.name === 'mobile' ? retry.tap() : retry.click()
    await expect(notice(page)).toBeVisible()
    // Still out: the same order again.
    const asked = page.waitForRequest('**/converted/**')
    await press()
    await asked
    await expect(notice(page)).toBeFocused()
    back()
    await press()
    await expect(video).toHaveAttribute('src', /^blob:/)
    await listen(video)
    await expectTone(page, GERMAN)
    await expectMoving(video)
    expect(link).toEqual([])
  },
)

test('German starts by itself once the converter is back (#3391)', async ({
  page,
}) => {
  const link = linkAsked(page)
  await loginAsBruno(page)
  const back = await converterOut(page)
  const video = await playFile(page, LINK, {
    ...german,
    position: 5000,
    starts: false,
  })
  await expect(notice(page)).toContainText('o vídeo começa sozinho')
  back()
  await page.waitForResponse(
    (response) => response.url().includes('/converted/') && response.ok(),
  )
  await expect(video).toHaveAttribute('src', /^blob:/)
  await expect(notice(page)).toHaveCount(0)
  await listen(video)
  await expectTone(page, GERMAN)
  expect(link).toEqual([])
})

test('a file whose tracks the server could not read is asked about too', async ({
  page,
}) => {
  const link = linkAsked(page)
  await loginAsBruno(page)
  const video = await playFile(page, LINK, {
    ...german,
    starts: false,
    unread: true,
  })
  await expect(notice(page)).toBeFocused()
  expect(link).toEqual([])
  await another(page).click()
  await expect(video).toHaveAttribute('src', /audio-tracks\.mkv$/)
  await expectMoving(video)
})

test('a German file this browser cannot decode ends in the notice, not in an English file', async ({
  page,
}) => {
  await loginAsBruno(page)
  await saveNothing(page, 0)
  await page.route('**/api/tv/conversao', (route) =>
    route.fulfill({ status: 502, json: {} }),
  )
  const file = (next: number, id: string, audio: string) => ({
    next,
    fileId: id.repeat(64),
    resolution: 1080,
    audio: [audio],
  })
  const files = [file(1, 'a', 'de'), file(2, 'b', 'en')]
  await page.route('**/api/tv/resolver', async (route) => {
    const { failedFiles } = route.request().postDataJSON() as {
      failedFiles: string[]
    }
    const given = files.find(({ fileId }) => !failedFiles.includes(fileId))!
    const original = (await (await route.fetch()).json()) as object
    const clip = given.next === 1 ? 'mpeg2-tracks.mkv' : 'audio-tracks.mkv'
    await route.fulfill({
      json: {
        ...original,
        ...given,
        url: `http://localhost:${GOOGLE_PORT}/no-cors/${clip}`,
        remux: true,
        download: 'E2EDOWNLOAD' + given.next,
        originalAudio: ['de'],
        sources: [1, 2],
        sourceDetails: files,
      },
    })
  })
  const english: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/no-cors/audio-tracks.mkv'))
      english.push(request.url())
  })
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  await start.click()
  await expect(notice(page)).toBeVisible({ timeout: 15_000 })
  expect(english).toEqual([])
  await another(page).click()
  await expect(page.getByLabel('Reprodução do filme')).toHaveAttribute(
    'src',
    /audio-tracks\.mkv$/,
  )
  await expectMoving(page.getByLabel('Reprodução do filme'))
})
