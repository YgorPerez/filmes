// The page a TV's own browser opens at `/tv` (#4024, #4025): a TV with no
// login pairs by a phone's confirmation, waits, plays what is sent to it, and
// is told by the server when it is out. What its cookie must not open is in `platform/web-tv.test.ts` and
// `server/live.test.ts`; here the browser itself sends it.
import type { Browser, Page } from '@playwright/test'
import { filmPage, openOptions, startFilm } from './playback-steps'
import { keepPositionsInPage } from './playback-support'
import { expect, loginAsBruno, notice, snap, test } from './support'

test.skip(
  ({ isMobile }) => Boolean(isMobile),
  'One grant on the shared Casa of one fixture run',
)

const CASA = 'casa-do-bruno'
const LG =
  'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/68.0.3440.106 Safari/537.36 WebAppManager'

/** What the page's policy refused, or its script threw. */
function troubles(tv: Page) {
  const found: string[] = []
  tv.on('pageerror', ({ message }) => found.push(message))
  tv.on('console', (said) => {
    if (/Content Security Policy/i.test(said.text())) found.push(said.text())
  })
  return found
}

async function pairedTv(browser: Browser, page: Page, baseURL: string) {
  const living = await browser.newContext({
    baseURL,
    userAgent: LG,
    viewport: { width: 1920, height: 1080 },
  })
  const tv = await living.newPage()
  const refused = troubles(tv)
  await keepPositionsInPage(tv)
  await tv.goto('/tv')
  const code = (await tv.getByLabel(/^Código /).textContent())!
  await page.goto('/tv?codigo=' + code)
  await page.getByRole('combobox', { name: 'Casa' }).selectOption(CASA)
  await page.getByRole('button', { name: 'Conectar TV' }).click()
  await expect(notice(page)).toHaveText('TV conectada.')
  await expect(
    tv.getByRole('heading', { name: 'Pronta para assistir' }),
  ).toBeVisible({ timeout: 15_000 })
  return { living, tv, refused }
}

/** Ver na TV, from the site's player. */
async function sendsFilm(page: Page) {
  const here = await startFilm(page, await filmPage(page))
  const options = await openOptions(page)
  await options.getByRole('button', { name: 'Ver na TV' }).click()
  return here
}

const html = {
  status: 502,
  contentType: 'text/html',
  body: '<html><h1>502 Bad Gateway</h1></html>',
}
test('shots', async ({ page, browser, baseURL }, info) => {
  await loginAsBruno(page)
  const { living, tv } = await pairedTv(browser, page, baseURL!)
  await keepPositionsInPage(page)
  await tv.route('**/api/tv/resolver', (route) => route.fulfill(html))
  await sendsFilm(page)
  await expect(tv.getByRole('alert')).toBeVisible()
  await snap(tv, info, 'tv-page-title-502')
  await living.close()
  const fresh = await browser.newContext({
    baseURL,
    userAgent: LG,
    viewport: { width: 1920, height: 1080 },
  })
  const other = await fresh.newPage()
  await other.clock.install()
  await other.route('**/api/tv/codigo', (route) => route.fulfill(html))
  await other.goto('/tv')
  await expect(other.locator('body[data-at=trouble]')).toBeVisible()
  await snap(other, info, 'tv-page-code-502')
  await other.unroute('**/api/tv/codigo')
  const asked = other.waitForRequest('**/api/tv/codigo')
  await other.route('**/api/tv/codigo', () => undefined)
  await other.goto('/tv')
  await asked
  await other.clock.runFor(15_000)
  await expect(other.locator('body[data-at=trouble]')).toBeVisible()
  await snap(other, info, 'tv-page-code-late')
  await fresh.close()
})
