// The page a TV's own browser opens at `/tv` (#4024, #4025): a TV with no
// login pairs by a phone's confirmation, waits, plays what is sent to it, and
// is told by the server when it is out. What its cookie must not open is in `platform/web-tv.test.ts` and
// `server/live.test.ts`; here the browser itself sends it.
import { type Browser, devices, type Page } from '@playwright/test'
import { filmPage, openOptions, startFilm } from './playback-steps'
import { keepPositionsInPage } from './playback-support'
import { GOOGLE_PORT } from './servers'
import { setHouseholdLogin } from '@filmes/engine'
import {
  engineRun,
  expect,
  loginAsBruno,
  notice,
  reactHydrated,
  snap,
  test,
} from './support'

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
    deviceScaleFactor: 2,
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


type Look = { unknown?: true }
const FILES = [
  { next: 1, fileId: 'a'.repeat(64), resolution: 720, audio: ['pt-BR'], addons: ['torrentio'] },
  { next: 2, fileId: 'b'.repeat(64), resolution: 1080, audio: ['pt-BR'], addons: ['torrentio'], toFetch: true },
]
async function downloads(page: Page, only?: (body: Record<string, unknown>) => boolean) {
  const look: Look = {}
  await page.route('**/api/{tv,casa}/resolver', async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>
    if (only && !only(body)) {
      const answer = await route.fetch()
      const said = (await answer.json()) as Record<string, unknown>
      return route.fulfill({ json: { ...said, next: 1, fileId: FILES[0]!.fileId, audio: ['pt-BR'], sources: [1, 2], sourceDetails: FILES } })
    }
    const file = { fileId: FILES[1]!.fileId, ...look }
    if (body.step === true && body.manual !== true)
      return route.fulfill({ status: 202, json: { advance: { ...file, next: 2, reason: 'preparing', remaining: 0, links: [] }, sources: [1, 2], sourceDetails: FILES } })
    return route.fulfill({ status: 409, json: { error: 'preparing', ...file } })
  })
  return look
}
/** Long enough for what it says, whichever side of the change this is. */
const settles = (page: Page) => page.waitForTimeout(1500)


test('shots', async ({ page, browser, baseURL }, info) => {
  await loginAsBruno(page)
  const { living, tv } = await pairedTv(browser, page, baseURL!)
  await keepPositionsInPage(page)
  const look = await downloads(tv)
  await sendsFilm(page)
  await tv.waitForTimeout(3000)
  await snap(tv, info, 'tv-page-first-start')
  look.unknown = true
  await tv.waitForTimeout(10_500)
  await snap(tv, info, 'tv-page-nobody-can-tell')
  await living.close()
})
