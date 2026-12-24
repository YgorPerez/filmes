import type { Page } from '@playwright/test'
import {
  expectMoving,
  expectTone,
  GERMAN,
  listen,
  playFile,
} from './embedded-audio-support'
import { GOOGLE_PORT } from './servers'
import { expect, loginAsBruno, reactHydrated, test } from './support'

// A Real-Debrid link the server knows to play by itself in this browser, in
// the language asked for (#3315): the browser opens it at once.

const LINK = 'no-cors/audio-tracks-reversed.mkv'
const german = { language: 'de', converted: ['de', 'en'], selfSufficient: true }

/** What the page asks: the resolver, with what it says of itself, and
 * anything of the converter. */
function asked(page: Page) {
  const seen = { resolver: [] as Asked[], converter: 0 }
  page.on('request', (request) => {
    const { pathname } = new URL(request.url())
    if (pathname.endsWith('/api/tv/resolver'))
      seen.resolver.push(request.postDataJSON() as Asked)
    if (pathname.startsWith('/converted/') || pathname.endsWith('/conversao'))
      seen.converter++
  })
  return seen
}
type Asked = {
  failedFiles: string[]
  capabilities: { nativeContainers: string[]; extension: boolean }
}

test('with the converter down, a German first track plays from the link itself', async ({
  page,
}) => {
  const seen = asked(page)
  await loginAsBruno(page)
  await page.route('**/converted/**', (route) => route.fulfill({ status: 503 }))
  const video = await playFile(page, LINK, { ...german, position: 5000 })
  await expect(video).toHaveAttribute('src', /audio-tracks-reversed\.mkv$/)
  await expectMoving(video)
  // Its sound comes out, and is the file's German: no page may listen to a
  // link without CORS, so the same bytes, with it, say which track plays.
  expect(
    await video.evaluate(
      (v) =>
        (v as HTMLVideoElement & { webkitAudioDecodedByteCount: number })
          .webkitAudioDecodedByteCount,
    ),
  ).toBeGreaterThan(0)
  const copy = new URL((await video.getAttribute('src'))!)
  copy.pathname = copy.pathname.replace('/no-cors', '')
  await page.evaluate((src) => {
    const same = document.createElement('video')
    Object.assign(same, { id: 'same-file', crossOrigin: 'anonymous', src })
    document.body.append(same)
    return same.play()
  }, copy.href)
  await listen(page.locator('#same-file'))
  await expectTone(page, GERMAN)
  // Nothing says that her language does not play here.
  await expect(page.getByText(/alemão/i)).toHaveCount(0)
  expect(seen.converter).toBe(0)
  // This Chrome opened an MKV by itself, and said it would.
  expect(seen.resolver.map((r) => r.capabilities)).toEqual([
    expect.objectContaining({
      nativeContainers: ['mkv', 'mp4', 'webm'],
      extension: false,
    }),
  ])
})

test('with the converter up, neither it nor a second source is asked for, even when the link is slow', async ({
  page,
}) => {
  const seen = asked(page)
  await loginAsBruno(page)
  let open = () => {}
  const held = new Promise<void>((resolve) => (open = resolve))
  await page.route('**/no-cors/**', async (route) => {
    await held
    await route.continue()
  })
  await page.clock.install()
  const video = await playFile(page, LINK, { ...german, starts: false })
  await expect(video).toHaveAttribute('src', /audio-tracks-reversed\.mkv$/)
  // Past the 2 s a slow converter gets (#3242).
  await page.clock.runFor(3000)
  expect(seen.resolver).toHaveLength(1)
  open()
  await expectMoving(video)
  expect(seen.resolver).toHaveLength(1)
  expect(seen.converter).toBe(0)
})

test('a link that does not play gives way to the next source once', async ({
  page,
}) => {
  const seen = asked(page)
  await loginAsBruno(page)
  const video = await playFile(page, 'no-cors/gone.mkv', {
    ...german,
    next: LINK,
  })
  await expect(video).toHaveAttribute('src', /audio-tracks-reversed\.mkv$/)
  await expectMoving(video)
  expect(seen.resolver).toHaveLength(2)
  expect(seen.resolver[1]!.failedFiles).toHaveLength(1)
})

/** Bruno's film, which he left at 5 s of a German file that plays only
 * converted. From then on the server knows one that plays by itself, and its
 * answers to a resume wait for `answer`. */
async function leftConverted(page: Page, picked = false) {
  await loginAsBruno(page)
  const video = await playFile(page, 'no-cors/audio-tracks.mkv', {
    language: 'de',
    converted: ['en', 'de'],
    remux: true,
    position: 5000,
  })
  await expectMoving(video)
  const seen = { resolver: [] as (Asked & Last)[], answers: 0 }
  let answer = () => {}
  const held = new Promise<void>((resolve) => (answer = resolve))
  await page.route('**/api/tv/resolver', async (route) => {
    const asked = route.request().postDataJSON() as Asked & Last
    seen.resolver.push(asked)
    await held
    const original = (await (await route.fetch()).json()) as object
    await route
      .fulfill({
        json: {
          ...original,
          url: `http://localhost:${GOOGLE_PORT}/${LINK}`,
          fileId: 'c'.repeat(64),
          selfSufficient: true,
          download: 'E2EDOWNLOAD2',
          audio: ['de'],
          originalAudio: ['de'],
          sourceDetails: undefined,
        },
      })
      .catch(() => {})
    seen.answers++
  })
  const resume = async () => {
    await page.goto('/filme/tt9000101')
    const start = page.getByRole('button', {
      name: /Assistir filme|Continuar de/,
    })
    await reactHydrated(start)
    if (picked)
      await page.evaluate(() => {
        for (const [key, value] of Object.entries(localStorage))
          if (key.startsWith('finder:last:'))
            localStorage.setItem(
              key,
              JSON.stringify({
                ...(JSON.parse(value as string) as object),
                picked: true,
              }),
            )
      })
    await start.click()
    return page.getByLabel('Reprodução do filme')
  }
  return { seen, answer, resume }
}
type Last = { preferredFile?: string; pickedFile?: boolean }
const ALONE = /audio-tracks-reversed\.mkv$/

test.describe('resuming a title whose last file needed the converter (#3317)', () => {
  test('before its first frame it moves to the file that plays by itself, at the saved minute, and starts from it the next time', async ({
    page,
  }) => {
    const { seen, answer, resume } = await leftConverted(page)
    // The converter says nothing, so the last file has no frame.
    await page.route('**/converted/**', () => new Promise(() => {}))
    const video = await resume()
    await expect.poll(() => seen.resolver.length).toBe(1)
    expect(seen.resolver[0]!.preferredFile).toMatch(/^[a-f0-9]{64}$/)
    answer()
    await expect(video).toHaveAttribute('src', ALONE)
    await expectMoving(video)
    expect(
      await video.evaluate((v: HTMLVideoElement) => v.currentTime),
    ).toBeGreaterThanOrEqual(5)
    const converter = asked(page)
    await expect(await resume()).toHaveAttribute('src', ALONE)
    await expectMoving(page.getByLabel('Reprodução do filme'))
    expect(converter.converter).toBe(0)
  })

  test('after its first frame nothing switches; the next resume starts from the better file', async ({
    page,
  }) => {
    const { seen, answer, resume } = await leftConverted(page)
    const video = await resume()
    await expectMoving(video)
    answer()
    await expect.poll(() => seen.answers).toBe(1)
    await expectMoving(video)
    await expect(video).not.toHaveAttribute('src', ALONE)
    await expect(await resume()).toHaveAttribute('src', ALONE)
  })

  test('the file he picked by hand stays', async ({ page }) => {
    const { seen, answer, resume } = await leftConverted(page, true)
    answer()
    const video = await resume()
    await expect.poll(() => seen.answers).toBe(1)
    expect(seen.resolver[0]!.pickedFile).toBe(true)
    await expectMoving(video)
    await expect(video).not.toHaveAttribute('src', ALONE)
  })
})

/** The Conferências the page asks for (#3318), each open until `answer`, and
 * the ones it gave up on. */
async function checked(page: Page) {
  const seen = { asked: [] as CheckBody[], left: 0 }
  let answer: (found: object) => void = () => {}
  const held = new Promise<object>((resolve) => (answer = resolve))
  page.on('requestfailed', (request) => {
    if (request.url().endsWith('/conferir')) seen.left++
  })
  await page.route('**/api/tv/conferir', async (route) => {
    seen.asked.push(route.request().postDataJSON() as CheckBody)
    const json = await held
    await route.fulfill({ json }).catch(() => {})
  })
  return { seen, answer: (found: object) => answer(found) }
}
type CheckBody = {
  film: string
  season?: number
  episode?: number
  capabilities: { nativeContainers: string[]; extension: boolean }
}

test.describe('the check beside the play (#3318)', () => {
  test('it starts with the page open and the film does not wait for it, nor changes for its answer', async ({
    page,
  }) => {
    const { seen, answer } = await checked(page)
    await loginAsBruno(page)
    await page.goto('/filme/tt9000101')
    await expect.poll(() => seen.asked.length).toBe(1)
    expect(seen.asked[0]).toMatchObject({
      film: 'tt9000101',
      capabilities: {
        nativeContainers: ['mkv', 'mp4', 'webm'],
        extension: false,
      },
    })
    // Leaving the page gives it up.
    await page.getByRole('link', { name: 'Explorar' }).first().click()
    await expect.poll(() => seen.left).toBe(1)
    const video = await playFile(page, 'no-cors/audio-tracks.mkv', {
      language: 'de',
      converted: ['en', 'de'],
      remux: true,
    })
    await expectMoving(video)
    const { length } = seen.asked
    expect(length).toBe(2)
    const src = await video.getAttribute('src')
    answer({ fileId: 'c'.repeat(64) })
    await expectMoving(video)
    expect(await video.getAttribute('src')).toBe(src)
    expect(seen.asked).toHaveLength(length)
  })

  test('once it answered, a resume starts from the file it found, at the saved minute', async ({
    page,
  }) => {
    const { seen, answer } = await checked(page)
    const left = await leftConverted(page)
    left.answer()
    const before = seen.asked.length
    await page.goto('/filme/tt9000101')
    const start = page.getByRole('button', {
      name: /Assistir filme|Continuar de/,
    })
    await reactHydrated(start)
    await expect.poll(() => seen.asked.length).toBe(before + 1)
    const heard = page.waitForResponse('**/api/tv/conferir')
    answer({ fileId: 'c'.repeat(64) })
    await (await heard).finished()
    const kept: string[] = []
    page.on('request', (request) => {
      if (request.url().includes('/converted/')) kept.push(request.url())
    })
    await start.click()
    const video = page.getByLabel('Reprodução do filme')
    await expect(video).toHaveAttribute('src', ALONE)
    await expectMoving(video)
    expect(
      await video.evaluate((v: HTMLVideoElement) => v.currentTime),
    ).toBeGreaterThanOrEqual(5)
    expect(kept).toEqual([])
  })

  test('a series page checks the Episode its main button plays', async ({
    page,
  }) => {
    const { seen } = await checked(page)
    await loginAsBruno(page)
    await page.goto('/serie/tt9050703')
    const main = page.getByRole('button', {
      name: /^(?:Assistir|Continuar) T\d+E\d+$/,
    })
    const [, season, episode] = /T(\d+)E(\d+)/.exec(
      (await main.first().textContent())!,
    )!
    await expect.poll(() => seen.asked.length).toBe(1)
    expect(seen.asked[0]).toMatchObject({
      film: 'tt9050703',
      season: Number(season),
      episode: Number(episode),
    })
  })

  for (const [name, key, value] of [
    ['the Extension', 'finderExtension', '1.0'],
    ['the Motor', 'finder-motor', '1'],
  ] as const)
    test(`with ${name}, nothing is checked before or during the film`, async ({
      page,
    }) => {
      const { seen } = await checked(page)
      await page.addInitScript(
        ([key, value]) => {
          if (key === 'finder-motor') localStorage.setItem(key, value)
          else
            new MutationObserver(() => {
              document.documentElement.dataset[key] = value
            }).observe(document, { childList: true })
        },
        [key, value] as const,
      )
      let motor = 0
      await page.route('http://127.0.0.1:11471/**', (route) => {
        motor++
        return route.fulfill({
          headers: { 'access-control-allow-origin': '*' },
          json: { service: 'filmes-motor', ready: true },
        })
      })
      await loginAsBruno(page)
      await page.clock.install()
      await page.goto('/filme/tt9000101')
      const start = page.getByRole('button', {
        name: /Assistir filme|Continuar de/,
      })
      await reactHydrated(start)
      await page.clock.runFor(5000)
      if (key === 'finder-motor') await expect.poll(() => motor).toBe(1)
      await start.click()
      const video = page.getByLabel('Reprodução do filme')
      await expect
        .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
        .toBeGreaterThan(0)
      await page.clock.runFor(2000)
      expect(seen.asked).toEqual([])
    })
})
