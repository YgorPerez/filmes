import type { Page } from '@playwright/test'
import {
  expectMoving,
  expectTone,
  GERMAN,
  listen,
  playFile,
} from './embedded-audio-support'
import { expect, loginAsBruno, test } from './support'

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
