import {
  chromium,
  devices,
  type BrowserContext,
  type Page,
  type Locator,
} from '@playwright/test'
import { writeExtension } from '@filmes/extension/build'
import {
  audioGroup,
  expectClipColors,
  expectDolbyFrame,
  expectMoving,
  expectPictureOf,
  expectTone,
  GERMAN,
  ENGLISH,
  listen,
  pauseAt,
  playFile,
  slowDecoder,
  withHevc,
  withoutHevc,
} from './embedded-audio-support'
import { GOOGLE_PORT } from './servers'
import { expect, loginAsBruno, snap, test as base } from './support'

// The Finder's extension (packages/extension, #3116) in the browser: the page
// reads a Real-Debrid link itself. The extension here is the published one
// with the test's host in place of the Finder's and Real-Debrid's.

/** Installs the extension; a page opened before it does not hear of it. */
async function install(context: BrowserContext, folder: string) {
  // A copy for each browser: two on one folder lose the rules.
  writeExtension(folder, {
    site: 'localhost',
    links: 'localhost',
    origins: ['http://localhost/*'],
  })
  const cdp = await context.browser()!.newBrowserCDPSession()
  await cdp.send('Extensions.loadUnpacked' as never, { path: folder } as never)
  await cdp.detach()
}

const test = base.extend<{ extension: boolean }>({
  extension: [true, { option: true }],
  // Only a browser with a profile on the disk takes extensions.
  context: async ({ baseURL, extension, userAgent }, provide, info) => {
    const { viewport, isMobile, hasTouch, deviceScaleFactor } = info.project.use
    const context = await chromium.launchPersistentContext(
      info.outputPath('profile'),
      {
        viewport,
        userAgent,
        isMobile,
        hasTouch,
        deviceScaleFactor,
        baseURL,
        channel: 'chrome',
        headless: true,
        locale: info.project.use.locale,
        timezoneId: info.project.use.timezoneId,
        ignoreDefaultArgs: ['--disable-extensions'],
        args: [
          ...(info.project.use.launchOptions?.args ?? []),
          '--enable-unsafe-extension-debugging',
        ],
      },
    )
    if (extension) await install(context, info.outputPath('extension'))
    await provide(context)
    await context.close()
  },
})

const DOLBY = 'no-cors/dolby-tracks/A%20Film%20(1920).mkv'

const HDR = 'no-cors/hdr-tracks/film.mkv'

/** The converter can change src and seek before it delivers any samples. */
function convertedFrame(video: Locator) {
  return video.evaluate(
    (v: HTMLVideoElement) =>
      new Promise<void>((resolve) => {
        v.requestVideoFrameCallback(() => resolve())
      }),
  )
}

/** What the page asks for: the file by its last name, and the converter. */
function asked(page: Page) {
  const seen = { file: [] as string[], converter: 0 }
  page.on('request', (request) => {
    const { pathname } = new URL(request.url())
    if (request.resourceType() === 'fetch' && /\/no-cors\//.test(pathname))
      seen.file.push(pathname.split('/').at(-1)!)
    if (pathname.startsWith('/converted/') || pathname.endsWith('/conversao'))
      seen.converter++
  })
  return seen
}

test('a Dolby track of a Real-Debrid link starts with sound, changes and seeks, and the converter is never asked', async ({
  page,
}) => {
  const seen = asked(page)
  // The page knows of the extension from its first request (#3315).
  const says: unknown[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/tv/resolver'))
      says.push(request.postDataJSON().capabilities.extension)
  })
  await loginAsBruno(page)
  const video = await playFile(page, DOLBY, {
    language: 'de',
    position: 5000,
    remux: true,
    converted: ['en', 'de'],
  })
  await expect(video).toHaveAttribute('src', /^blob:/)
  await listen(video)
  await expectTone(page, GERMAN)
  await expectMoving(video)
  await video.evaluate((v: HTMLVideoElement) => (v.currentTime = 38))
  await expectTone(page, GERMAN)
  await expectMoving(video)
  const audio = await audioGroup(page)
  const german = await video.getAttribute('src')
  await audio.getByRole('radio', { name: /^Inglês$/ }).click()
  // The list marks it at once: the new stream is what says it changed.
  await expect(video).not.toHaveAttribute('src', german!)
  await expect(audio.getByRole('radio', { name: /^Inglês$/ })).toBeChecked()
  await page.keyboard.press('Escape')
  await video.evaluate((v: HTMLVideoElement) => (v.currentTime = 10))
  await expectTone(page, ENGLISH)
  await expectMoving(video)
  expect(seen.converter).toBe(0)
  expect(says).toEqual([true])
  // A download manager takes an address that ends in the file's name.
  expect(new Set(seen.file)).toEqual(new Set(['f']))
})

test('a Real-Debrid link in DTS plays without the converter (#3128)', async ({
  page,
}) => {
  const seen = asked(page)
  await loginAsBruno(page)
  const video = await playFile(page, 'no-cors/dts-tracks/film.mkv', {
    language: 'de',
    position: 4000,
    remux: true,
    converted: ['en', 'de'],
  })
  await listen(video)
  await expectTone(page, GERMAN)
  await expectMoving(video)
  expect(seen.converter).toBe(0)
})

test.describe('a Real-Debrid link whose picture the page draws, on a computer', () => {
  test.use({ userAgent: devices['Desktop Chrome'].userAgent })

  test('a Real-Debrid link in HDR plays in the colours of an ordinary screen without the converter (#3159)', async ({
    page,
  }) => {
    const seen = asked(page)
    await withoutHevc(page)
    await loginAsBruno(page)
    const video = await playFile(page, HDR, {
      language: 'de',
      position: 4000,
      remux: true,
      converted: ['de', 'en'],
    })
    await listen(video)
    await expectTone(page, GERMAN)
    await expectMoving(video)
    await expectClipColors(video)
    await pauseAt(video, 12, true)
    await expectPictureOf(video, 12)
    expect(seen.converter).toBe(0)
  })

  test('one in Dolby Vision with no base layer plays in the right colours without the converter (#3161)', async ({
    page,
  }) => {
    const seen = asked(page)
    await withHevc(page)
    await loginAsBruno(page)
    const video = await playFile(page, 'no-cors/dv5-tracks/film.mkv', {
      language: 'de',
      remux: true,
      converted: ['de', 'en'],
    })
    await listen(video)
    await expectTone(page, GERMAN)
    await expectMoving(video)
    await pauseAt(video, 1, true)
    await expectDolbyFrame(video, 4.23)
    expect(seen.converter).toBe(0)
  })

  test('one in Dolby Vision goes to the converter when its metadata is broken, never to a browser that decodes HEVC (#3160)', async ({
    page,
  }) => {
    const played: string[] = []
    page.on('request', (request) => {
      if (request.resourceType() === 'media') played.push(request.url())
    })
    await withHevc(page)
    await loginAsBruno(page)
    const link = 'no-cors/dv5-broken/film.mkv'
    const options = { language: 'de', remux: true, converted: ['de', 'en'] }
    const video = await playFile(page, link, options)
    await expect(video).toHaveAttribute('src', /^blob:/)
    await listen(video)
    await expectTone(page, GERMAN)
    await expectMoving(video)
    // With the converter out too, another source plays.
    await page.route('**/converted/**', (route) => route.abort())
    const other = await playFile(page, link, {
      ...options,
      next: 'fixture.webm',
    })
    await expect(other).toHaveAttribute('src', /fixture\.webm$/)
    expect(played.filter((url) => url.includes('dv5'))).toEqual([])
  })

  test('an HDR film whose graphics card is lost goes on from the converter, at the same point (#3159)', async ({
    page,
    context,
  }) => {
    const seen = asked(page)
    await withoutHevc(page)
    await loginAsBruno(page)
    const video = await playFile(page, HDR.replace('tracks', 'long'), {
      language: 'de',
      position: 10_000,
      remux: true,
      converted: ['de', 'en'],
    })
    await expectMoving(video)
    await expectClipColors(video)
    expect(seen.converter).toBe(0)
    const drawn = await video.getAttribute('src')
    const time = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
    const [lost, since] = [await time(), performance.now()]
    const cdp = await context.browser()!.newBrowserCDPSession()
    await cdp.send('Browser.crashGpuProcess')
    await expect(video).not.toHaveAttribute('src', drawn!)
    await convertedFrame(video)
    await listen(video)
    await expectTone(page, GERMAN)
    await expectMoving(video)
    expect(seen.converter).toBeGreaterThan(0)
    // No further than it could play since, however slow the computer is.
    const now = await time()
    expect(now).toBeGreaterThan(lost)
    expect(now).toBeLessThan(lost + (performance.now() - since) / 1000 + 1)
  })

  test('an HDR film the computer cannot keep up with goes on from the converter, at the same point (#3157)', async ({
    page,
  }) => {
    const seen = asked(page)
    await withoutHevc(page)
    await slowDecoder(page)
    await loginAsBruno(page)
    const video = await playFile(page, HDR.replace('tracks', 'long'), {
      language: 'de',
      remux: true,
      converted: ['de', 'en'],
    })
    const drawn = await video.getAttribute('src')
    const time = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
    // It goes on in fits and starts, until the page gives it up.
    const [start, since] = [await time(), performance.now()]
    let last = start
    while ((await video.getAttribute('src')) === drawn)
      last = Math.max(last, await time())
    // It had stood for some 4 s in all, however far a busy computer got.
    const stood = (performance.now() - since) / 1000 - (last - start)
    expect(stood).toBeGreaterThan(3)
    expect(last).toBeLessThan(11)
    await convertedFrame(video)
    await expectMoving(video)
    expect(seen.converter).toBeGreaterThan(0)
    expect(await time()).toBeGreaterThan(last)
    expect(await time()).toBeLessThan(last + 10)
  })
})

test('a link the page cannot read goes to the converter, and then to the browser', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.route('**/no-cors/*/f', (route) => route.abort())
  const seen = asked(page)
  const options = { language: 'de', remux: true, converted: ['en', 'de'] }
  const link = 'no-cors/audio-tracks/film.mkv'
  const video = await playFile(page, link, options)
  await expect(video).toHaveAttribute('src', /^blob:/)
  await listen(video)
  await expectTone(page, GERMAN)
  expect(seen.converter).toBeGreaterThan(1)
  await page.route('**/converted/**', (route) => route.abort())
  await playFile(page, link, options)
  await expect(video).toHaveAttribute('src', /film\.mkv$/)
})

test('a place just before the piece that plays is asked of the converter (#3343)', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.route('**/no-cors/*/f', (route) => route.abort())
  const seen = asked(page)
  // The piece starts at a whole second, 15.
  const video = await playFile(page, 'no-cors/audio-tracks/film.mkv', {
    language: 'de',
    position: 15_200,
    remux: true,
    converted: ['en', 'de'],
  })
  await expectMoving(video)
  const before = seen.converter
  await video.evaluate((v: HTMLVideoElement) => (v.currentTime = 14.8))
  await expectMoving(video)
  expect(seen.converter).toBeGreaterThan(before)
  expect(
    await video.evaluate((v: HTMLVideoElement) => v.currentTime),
  ).toBeLessThan(20)
})

test('a read that fails halfway goes on from the converter, at the same point', async ({
  page,
}) => {
  await loginAsBruno(page)
  // The link gives its first half, then answers no more.
  const half = 300_000
  await page.route('**/no-cors/*/f', async (route) => {
    const from = Number(
      /=(\d+)/.exec(route.request().headers().range ?? '')?.[1] ?? 0,
    )
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-expose-headers': 'content-range',
    }
    if (from >= half) return route.fulfill({ status: 403, headers })
    const whole = await (await route.fetch({ headers: {} })).body()
    await route.fulfill({
      status: 206,
      headers: {
        ...headers,
        'content-range': `bytes ${from}-${half - 1}/${whole.length}`,
      },
      body: whole.subarray(from, half),
    })
  })
  const seen = asked(page)
  const video = await playFile(page, DOLBY, {
    language: 'de',
    position: 5000,
    remux: true,
    converted: ['en', 'de'],
  })
  await expect.poll(() => seen.converter).toBeGreaterThan(1)
  expect(seen.file).toContain('f')
  await listen(video)
  await expectTone(page, GERMAN)
  await expectMoving(video)
  const time = await video.evaluate((v: HTMLVideoElement) => v.currentTime)
  expect(time).toBeGreaterThan(5)
  expect(time).toBeLessThan(20)
  // Nothing of the read that failed answers a seek.
  await video.evaluate((v: HTMLVideoElement) => (v.currentTime = 30))
  await expectTone(page, GERMAN)
  await expectMoving(video)
})

test('another site reads no link', async ({ page, baseURL }) => {
  const read = (path: string) =>
    page.evaluate(
      (url) =>
        fetch(url).then(
          (answer) => answer.ok,
          () => false,
        ),
      `http://localhost:${GOOGLE_PORT}/${path}`,
    )
  await loginAsBruno(page)
  expect(await read('no-cors/audio-tracks/f')).toBe(true)
  // The same server under another host is another site.
  await page.goto(baseURL!.replace('localhost', '127.0.0.1') + '/robots.txt')
  // It reads what any site may, so only the link refuses it.
  expect(await read('audio-tracks.mkv')).toBe(true)
  expect(await read('no-cors/audio-tracks/f')).toBe(false)
})

test.describe('without it', () => {
  test.use({ extension: false })

  test('the notice offers it, and the page opens again with it once installed', async ({
    page,
    context,
  }, info) => {
    test.skip(info.project.name === 'mobile', 'A phone has the app')
    await loginAsBruno(page)
    await page.route('**/converted/**', (route) => route.abort())
    const video = await playFile(page, DOLBY.replace('dolby', 'audio'), {
      language: 'de',
      remux: true,
      converted: ['en', 'de'],
      asks: true,
    })
    // Where the page opens again: the server has the minute.
    const saved = page.waitForRequest(
      (request) =>
        request.url().endsWith('/api/tv/posicao') &&
        Math.round(
          (request.postDataJSON() as { position: number }).position / 1000,
        ) === 8,
    )
    await pauseAt(video, 8, true)
    const offer = page.getByRole('link', { name: 'Instalar a extensão' })
    await expect(offer).toBeVisible({ timeout: 15_000 })
    await snap(page, info, 'extension-offer', video.locator('../..'))
    await expect(offer).toHaveAttribute('href', /\/detail\/e2e-extension$/)
    // The test goes to no store.
    await offer.evaluate((link) =>
      link.addEventListener('click', (event) => event.preventDefault()),
    )
    await offer.click()
    await install(context, info.outputPath('extension'))
    const opened = page.waitForEvent('load')
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await opened
    await saved
    expect(
      await page.evaluate(
        () => document.documentElement.dataset.finderExtension,
      ),
    ).toBeTruthy()
  })

  test('an offer she closes does not come back', async ({ page }, info) => {
    test.skip(info.project.name === 'mobile', 'A phone has the app')
    await loginAsBruno(page)
    await page.route('**/converted/**', (route) => route.abort())
    const play = () =>
      playFile(page, 'no-cors/audio-tracks/film.mkv', {
        language: 'de',
        remux: true,
        converted: ['en', 'de'],
        asks: true,
      })
    await play()
    const offer = page.getByRole('link', { name: 'Instalar a extensão' })
    await expect(offer).toBeVisible({ timeout: 15_000 })
    await page.getByRole('button', { name: 'Fechar aviso' }).click()
    await expect(offer).toHaveCount(0)
    await play()
    await expect(
      page.getByRole('link', { name: 'Instalar o Motor' }),
    ).toBeVisible({ timeout: 15_000 })
    await expect(offer).toHaveCount(0)
    await snap(
      page,
      info,
      'extension-declined',
      page.locator('video').locator('../..'),
    )
  })
})
