// The page a TV's own browser opens at `/tv` (#4024, #4025): a TV with no
// login pairs by a phone's confirmation, waits, plays what is sent to it, and
// is told by the server when it is out. What its cookie must not open is in `platform/web-tv.test.ts` and
// `server/live.test.ts`; here the browser itself sends it.
import { type Browser, devices, type Page } from '@playwright/test'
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

test("a TV's browser pairs at /tv, stays paired after a reload, and goes back to the QR when disconnected", async ({
  page,
  browser,
  baseURL,
}, info) => {
  const living = await browser.newContext({
    baseURL,
    userAgent: LG,
    viewport: { width: 1920, height: 1080 },
  })
  try {
    const tv = await living.newPage()
    const refused = troubles(tv)
    await tv.goto('/tv')
    await expect(tv.getByRole('heading', { level: 1 })).toHaveText(
      'Conecte esta TV à sua Casa',
    )
    const code = (await tv.getByLabel(/^Código /).textContent())!
    expect(code).toMatch(/^[A-HJ-NP-Z]{8}$/)
    // The QR is drawn, and not a broken image.
    const drawn = () =>
      tv
        .getByRole('img', { name: /^QR/ })
        .evaluate((image) => (image as HTMLImageElement).naturalWidth)
    await expect.poll(drawn).toBeGreaterThan(0)
    await snap(tv, info, 'tv-page-pairing')

    // The phone, signed in: the approval page, as before.
    await loginAsBruno(page)
    await page.goto('/tv?codigo=' + code)
    await page
      .getByRole('combobox', { name: 'Casa' })
      .selectOption('casa-do-bruno')
    await page.getByRole('button', { name: 'Conectar TV' }).click()
    await expect(notice(page)).toHaveText('TV conectada.')

    const ready = tv.getByRole('heading', { name: 'Pronta para assistir' })
    await expect(ready).toBeVisible({ timeout: 15_000 })
    await expect(tv.getByRole('main')).toContainText('Navegador de Bruno')
    await expect.poll(drawn).toBeGreaterThan(0)
    await snap(tv, info, 'tv-page-waiting')

    // Nothing of the token where a script reads, and no service worker.
    const kept = () =>
      tv.evaluate(async () => ({
        cookie: document.cookie,
        stored: localStorage.length + sessionStorage.length,
        workers: (await navigator.serviceWorker.getRegistrations()).length,
        styles: document.querySelectorAll('style, script:not([src])').length,
      }))
    expect(await kept()).toEqual({
      cookie: '',
      stored: 0,
      workers: 0,
      styles: 0,
    })
    const [cookie] = await living.cookies()
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Strict' })

    await tv.reload()
    await expect(ready).toBeVisible()

    // The browser that confirmed takes the TV with no other code.
    await page.goto('/casas/casa-do-bruno?ajustes=tecnicos#tvs')
    const panel = page.getByRole('region', { name: 'Aparelhos' })
    const device = panel.getByRole('link', { name: /Navegador da TV LG/ })
    await expect(device).toBeVisible()
    await snap(page, info, 'tv-page-device', panel)
    await expect(async () => {
      await panel.getByRole('button', { name: 'Controlar TV' }).click()
      await expect(
        panel.getByRole('application', { name: 'Setas e OK da TV' }),
      ).toBeVisible({ timeout: 2000 })
    }).toPass()
    await expect(tv.getByRole('main')).toContainText('(conectado)')

    await device.click()
    await page.getByRole('button', { name: 'Desconectar', exact: true }).click()
    await expect(notice(page)).toHaveText('Aparelho desconectado.')
    await expect(
      tv.getByRole('heading', { name: 'Conecte esta TV à sua Casa' }),
    ).toBeVisible()
    expect(refused).toEqual([])
  } finally {
    await living.close()
  }
})

/** A TV's page in Bruno's Casa, confirmed on `page`. */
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

test("the site sends its film to a TV's browser, which plays it and obeys both remotes", async ({
  page,
  browser,
  baseURL,
}, info) => {
  await loginAsBruno(page)
  const { living, tv, refused } = await pairedTv(browser, page, baseURL!)
  try {
    await keepPositionsInPage(page)
    const here = await sendsFilm(page)
    // This player closes only once the TV has the film.
    await expect(here).toHaveCount(0)

    const video = tv.locator('video')
    const now = () =>
      video.evaluate((v: HTMLVideoElement) => ({
        paused: v.paused,
        at: v.currentTime,
        picture: v.videoWidth > 0,
      }))
    await expect.poll(async () => (await now()).at).toBeGreaterThan(0)
    expect(await now()).toMatchObject({ picture: true })

    // The remote on the site.
    await page.getByRole('button', { name: 'Pausar' }).click()
    await expect.poll(async () => (await now()).paused).toBe(true)
    await expect(tv.getByText('Pausado')).toBeVisible()
    await snap(tv, info, 'tv-page-player')

    // The one of the TV: OK, and then its Back.
    await tv.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: 'Pausar' })).toBeVisible()
    await tv.evaluate(() =>
      window.dispatchEvent(
        new KeyboardEvent('keydown', { keyCode: 461 } as KeyboardEventInit),
      ),
    )
    await expect(
      tv.getByRole('heading', { name: 'Pronta para assistir' }),
    ).toBeVisible()
    expect(await video.evaluate((v) => v.getAttribute('src'))).toBeNull()
    expect(refused).toEqual([])
  } finally {
    await living.close()
  }
})

test("a TV's browser asks for the PIN and for OK, draws the subtitle, and says what the Casa lacks", async ({
  page,
  browser,
  baseURL,
}, info) => {
  await loginAsBruno(page)
  const { living, tv, refused } = await pairedTv(browser, page, baseURL!)
  try {
    await keepPositionsInPage(page)
    // The answers of a locked profile, of a Casa with a subtitle and, later,
    // of one with no debrid; and a browser that wants a key before any sound.
    await tv.route('**/api/tv/perfis', async (route) => {
      const response = await route.fetch()
      const json = (await response.json()) as { profiles: object[] }
      const profiles = json.profiles.map((each) => ({ ...each, locked: true }))
      await route.fulfill({ response, json: { ...json, profiles } })
    })
    await tv.route('**/api/tv/desbloquear', (route) => {
      const { pin } = route.request().postDataJSON() as { pin: string }
      return pin === '0482'
        ? route.fulfill({ json: { confirmed: true } })
        : route.fulfill({ status: 403, json: {} })
    })
    await tv.route('**/api/tv/legendas', (route) =>
      route.fulfill({
        json: {
          subtitles: [
            {
              id: 'a',
              url: '/api/legendas/a.vtt',
              language: 'pt-BR',
              match: 'hash',
            },
          ],
        },
      }),
    )
    await tv.route('**/api/legendas/a.vtt', (route) =>
      route.fulfill({
        contentType: 'text/vtt',
        body: 'WEBVTT\n\n00:00.000 --> 00:59.000\nO farol <i>apagou</i>.\nCorre!\n',
      }),
    )
    await tv.evaluate(() => {
      const play = Reflect.get(
        HTMLMediaElement.prototype,
        'play',
      ) as () => Promise<void>
      let first = true
      HTMLMediaElement.prototype.play = function () {
        if (!first) return play.call(this)
        first = false
        return Promise.reject(new DOMException('', 'NotAllowedError'))
      }
    })

    await sendsFilm(page)
    await expect(
      tv.getByRole('heading', { name: 'PIN de Bruno' }),
    ).toBeVisible()
    await expect(
      page.getByRole('dialog', { name: /Confirme na TV/ }),
    ).toBeVisible()
    await tv.keyboard.type('1111')
    await expect(tv.getByRole('alert')).toHaveText(
      'Confira o PIN e tente de novo.',
    )
    // The arrows and OK of a remote with no numbers: Apagar, and then 0.
    await tv.keyboard.type('9')
    for (const key of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowRight'])
      await tv.keyboard.press(key)
    await tv.keyboard.press('ArrowRight')
    await expect(tv.getByRole('button', { name: 'Apagar' })).toBeFocused()
    await tv.keyboard.press('Enter')
    await tv.keyboard.press('ArrowLeft')
    await tv.keyboard.press('Enter')
    await expect(tv.getByLabel('1 de 4 números')).toBeVisible()
    await snap(tv, info, 'tv-page-pin')
    await tv.keyboard.type('482')

    await expect(
      tv.getByRole('heading', { name: 'Aperte OK para começar' }),
    ).toBeVisible()
    await snap(tv, info, 'tv-page-sound')
    await tv.keyboard.press('Enter')
    const line = tv.locator('.cues span')
    await expect(line).toHaveText('O farol apagou.\nCorre!')
    await expect(line).toBeVisible()
    await expect(tv.locator('.bar')).toHaveCount(0)
    await snap(tv, info, 'tv-page-subtitle')

    // Back in the history, as some remotes do.
    await tv.goBack()
    const ready = tv.getByRole('heading', { name: 'Pronta para assistir' })
    await expect(ready).toBeVisible()
    await tv.unroute('**/api/tv/perfis')
    await tv.route('**/api/tv/resolver', (route) =>
      route.fulfill({
        status: 422,
        json: { error: 'torrent_only', torrents: [] },
      }),
    )
    await sendsFilm(page)
    await expect(tv.getByRole('alert')).toContainText(
      '“Pedir a Chave do Finder”',
    )
    await snap(tv, info, 'tv-page-no-debrid')
    await tv.keyboard.press('Enter')
    await expect(ready).toBeVisible()
    expect(refused).toEqual([])
  } finally {
    await living.close()
  }
})

test('a phone that types /tv signed out finds the way to confirm a code', async ({
  browser,
  baseURL,
}, info) => {
  const { defaultBrowserType: _, ...pixel } = devices['Pixel 7']
  const phone = await browser.newContext({ ...pixel, baseURL })
  try {
    const page = await phone.newPage()
    await page.goto('/tv')
    await expect(page.getByLabel(/^Código /)).toBeVisible()
    await snap(page, info, 'tv-page-phone')
    await page.getByRole('link', { name: 'Entre para conectar uma TV' }).click()
    await expect(page).toHaveURL(/\/entrar\?voltar=%2Ftv$/)
    await snap(page, info, 'tv-page-login')
    // Signed in, the same address is the approval page.
    await loginAsBruno(page)
    await page.goto('/tv')
    await expect(page.getByLabel('Código da TV')).toBeVisible()
  } finally {
    await phone.close()
  }
})
