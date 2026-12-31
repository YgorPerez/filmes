// No test asks TMDB or YouTube for a picture (#6042): the browsers of a run get them from
// `image-host.ts`, whoever asks. The site's service worker asks for most of
// them, where `page.route` does not see it.
import { expect, loginAsBruno, reactHydrated, test } from './support'
import type { Browser, Request } from '@playwright/test'

const SHOW = '/serie/tt9050703'
const IMAGES = 'https://image.tmdb.org/**'

/** The show's page has its poster only once the server has read it. */
async function readsThePoster(browser: Browser, baseURL?: string) {
  const context = await browser.newContext({ baseURL })
  const page = await context.newPage()
  await loginAsBruno(page)
  const poster = page.waitForRequest(IMAGES)
  await expect(async () => {
    await page.goto(SHOW)
    await expect(page.locator('img[src*="image.tmdb.org"]')).not.toHaveCount(0)
  }).toPass()
  await poster
  await context.close()
}

test("a title's poster comes from the run's own image host", async ({
  page,
  browser,
  baseURL,
}) => {
  await readsThePoster(browser, baseURL)
  await loginAsBruno(page)
  const asked: Request[] = []
  page.context().on('requestfinished', (request) => {
    if (request.url().startsWith('https://image.tmdb.org/')) asked.push(request)
  })
  await page.goto(SHOW)
  await expect.poll(() => asked.some((one) => one.serviceWorker())).toBe(true)
  for (const request of asked.filter((one) => one.serviceWorker())) {
    const response = await request.response()
    expect(response?.status()).toBe(200)
    expect((await response?.serverAddr())?.ipAddress).toBe('127.0.0.1')
  }
})

test('a picture of YouTube comes from it too', async ({ page }) => {
  await loginAsBruno(page)
  const size = await page.evaluate(async () => {
    const image = new Image()
    image.src = 'https://i.ytimg.com/vi/trailer0001/hqdefault.jpg'
    await image.decode()
    return image.naturalWidth
  })
  expect(size).toBeGreaterThan(0)
  const response = await page.goto(
    'https://i.ytimg.com/vi/trailer0001/hqdefault.jpg',
  )
  expect((await response?.serverAddr())?.ipAddress).toBe('127.0.0.1')
})

test('a poster that never comes leaves the page ready to use', async ({
  page,
  browser,
  baseURL,
}) => {
  await readsThePoster(browser, baseURL)
  await loginAsBruno(page)
  const gate = Promise.withResolvers<void>()
  let held = 0
  await page.context().route(IMAGES, async (route) => {
    held++
    await gate.promise
    await route.fulfill({ path: 'src/ui/fixture-posters/tt9000101.svg' })
  })
  let loaded = false
  page.on('load', () => (loaded = true))
  await page.goto(SHOW, { waitUntil: 'domcontentloaded' })
  await expect.poll(() => held).toBeGreaterThan(0)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await reactHydrated(page.getByRole('button', { name: /Escolher temporada/ }))
  // The browser waits for every picture: this is what held a whole test.
  expect(loaded).toBe(false)
  gate.resolve()
  await expect.poll(() => loaded).toBe(true)
})
