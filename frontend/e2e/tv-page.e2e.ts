// The page a TV's own browser opens at `/tv` (#4024): a TV with no login
// pairs by a phone's confirmation, waits, and is told by the server when it
// is out. What its cookie must not open is in `platform/web-tv.test.ts` and
// `server/live.test.ts`; here the browser itself sends it.
import { devices, type Page } from '@playwright/test'
import { expect, loginAsBruno, notice, snap, test } from './support'

test.skip(
  ({ isMobile }) => Boolean(isMobile),
  'One grant on the shared Casa of one fixture run',
)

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
