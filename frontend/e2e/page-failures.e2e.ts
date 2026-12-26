// What fails on a page and on the server ends in Operações with our own files
// and lines, joined when it is one request (#2929), over this file's own
// fixture copy, where Bruno is an admin.

import { readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import type { Page } from '@playwright/test'
import {
  engineRoot,
  expect,
  loginAsBruno,
  makeBrunoAdmin,
  reactHydrated,
  section,
  snap,
  test,
} from './support'

// One test takes a table away from the server they share: another's page beside
// it would fail too, and be a Falha of its own.
test.describe.configure({ mode: 'default' })
test.beforeAll(() => {
  makeBrunoAdmin()
})
// The two projects share this server, and one test breaks its database.
test.beforeEach(() => {
  test.skip(test.info().project.name === 'mobile', 'one project breaks it')
})

const SECRET = 'https://media.example/f.mkv?token=SEGREDO'

/** The next page's service worker does not register: our code throws. */
const breakPage = (page: Page) =>
  page.addInitScript((said) => {
    if (sessionStorage.getItem('broken')) return
    sessionStorage.setItem('broken', '1')
    navigator.serviceWorker.register = () => {
      throw new TypeError(said)
    }
  }, SECRET)

const reportSent = (page: Page) =>
  page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/falhas') &&
      response.request().method() === 'POST',
  )

/** Opens in Operações the failure whose row has `text`. */
async function openFailure(page: Page, text: string) {
  await page.goto('/operacoes#falhas')
  const row = section(page, 'Falhas')
    .getByRole('listitem')
    .filter({ hasText: text })
  await expect(row).toHaveCount(1)
  await reactHydrated(row.getByRole('link'))
  await row.getByRole('link').click()
  await expect(page).toHaveURL(/\/operacoes\/falhas\/\d+$/)
}

test('an error on a page is a failure with our file and line, and nothing the error said', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await breakPage(page)
  const sent = reportSent(page)
  await page.goto('/voce')
  expect((await sent).status()).toBe(204)

  await openFailure(page, 'page-pending.ts')
  await snap(page, info, 'operacoes-falha-pagina')
  await section(page, 'Relatórios').getByRole('link').first().click()
  await expect(section(page, 'O que falhou')).toContainText('type_error')
  await expect(section(page, 'No código')).toContainText(
    /register.*frontend\/src\/ui\/page-pending\.ts:\d+/,
  )
  await expect(page.locator('body')).not.toContainText('SEGREDO')
  await snap(page, info, 'operacoes-relatorio-pagina')
  // The site has no source map to give.
  const site = readdirSync('.output/public', { recursive: true })
  expect(site.filter((file) => String(file).endsWith('.map'))).toEqual([])
})

test('a failure of the server and the page it broke are one failure', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/voce')
  const diary = page.getByRole('link', { name: /^Diário/ }).first()
  await reactHydrated(diary)
  const db = new DatabaseSync(`${engineRoot()}/filmes.sqlite`)
  const rename = (from: string, to: string) =>
    db.exec(
      `PRAGMA legacy_alter_table = ON; ALTER TABLE ${from} RENAME TO ${to}`,
    )
  rename('filmes', 'filmes_away')
  try {
    const sent = reportSent(page)
    await diary.click()
    expect((await sent).status()).toBe(204)
  } finally {
    rename('filmes_away', 'filmes')
    db.close()
  }

  await openFailure(page, 'Servidor')
  // Of the page's own read, not of what runs every query.
  await expect(section(page, 'O que falhou')).toContainText(
    /frontend\/src\/platform\/(?!engine|server-env)/,
  )
  const reports = section(page, 'Relatórios')
  await expect(
    reports.getByRole('listitem').filter({ hasText: 'Bruno' }),
  ).toHaveCount(1)
  await snap(page, info, 'operacoes-falha-servidor')
  await reports
    .getByRole('listitem')
    .filter({ hasNotText: 'Bruno' })
    .getByRole('link')
    .click()
  await expect(section(page, 'O que falhou')).toContainText('database_schema')
  await expect(section(page, 'No código')).toContainText(
    /packages\/engine\/src\/.+\.ts:\d+/,
  )
  // Every line says its file, one of a split server function too.
  for (const line of await section(page, 'No código')
    .getByRole('listitem')
    .allTextContents())
    expect(line).toMatch(/\.[jt]sx?:\d+/)
  await snap(page, info, 'operacoes-relatorio-servidor')
})

test('a page that cannot load what sends the failure leaves it for the next one, unless she signs out', async ({
  page,
  context,
}) => {
  await loginAsBruno(page)
  await breakPage(page)
  const waiting = () =>
    page.evaluate(() => localStorage.getItem('finder.failures'))
  // The service worker's requests too.
  await context.route('**/assets/failure-reports-*.js', (route) =>
    route.abort(),
  )
  await page.goto('/voce')
  await expect.poll(waiting).toContain('"raw":')
  expect(await waiting()).not.toContain('SEGREDO')

  await context.unroute('**/assets/failure-reports-*.js')
  const sent = reportSent(page)
  await page.goto('/voce')
  expect((await sent).status()).toBe(204)
  const body = (await sent).request().postData()
  expect(body).toContain('"code":"type_error"')
  expect(body).not.toContain('SEGREDO')
  await expect.poll(waiting).toBeNull()

  // The same error on a page that could send it is the same failure.
  await page.evaluate(() => sessionStorage.removeItem('broken'))
  const again = reportSent(page)
  await page.goto('/voce')
  expect((await again).status()).toBe(204)
  await openFailure(page, 'page-pending.ts')

  // Where every sign-out ends.
  await page.evaluate(() => localStorage.setItem('finder.failures', '[]'))
  await context.clearCookies()
  await page.goto('/entrar')
  await expect.poll(waiting).toBeNull()
})

test('a page that takes over 3 s to open is a failure with its route and time, and a fast one is none', async ({
  page,
  context,
}, info) => {
  await page.clock.install()
  await loginAsBruno(page)
  await page.goto('/voce')
  const diary = page.getByRole('link', { name: /^Diário/ }).first()
  await reactHydrated(diary)

  // The answer waits until the page's clock has moved on; the service
  // worker's requests too.
  const held = Promise.withResolvers<void>()
  const asked = Promise.withResolvers<void>()
  await context.route('**/_serverFn/**', async (route) => {
    asked.resolve()
    await held.promise
    await route.continue()
  })
  const sent = reportSent(page)
  await diary.click()
  await asked.promise
  await page.clock.fastForward(4200)
  held.resolve()
  expect((await sent).status()).toBe(204)
  await context.unrouteAll({ behavior: 'wait' })
  const { report } = (await sent).request().postDataJSON() as {
    report: { route: string; code: string; took: number }
  }
  expect(report).toMatchObject({
    operation: 'page',
    code: 'slow',
    route: '/_owner/diario/',
  })
  expect(report.took).toBeGreaterThanOrEqual(4200)
  expect(report.took).toBeLessThan(10_000)

  // The one row of its kind: no other page of this test was slow.
  await openFailure(page, 'slow')
  await expect(section(page, 'O que falhou')).toContainText('/_owner/diario/')
  await snap(page, info, 'operacoes-falha-tela-lenta')
  await section(page, 'Relatórios').getByRole('link').first().click()
  await expect(section(page, 'O que falhou')).toContainText(/Demorou\s*\d,\d s/)
  await snap(page, info, 'operacoes-relatorio-tela-lenta')
})

test('a page opened after the login ended goes to Entrar, and is no failure', async ({
  page,
  context,
}) => {
  await loginAsBruno(page)
  await page.goto('/voce')
  const diary = page.getByRole('link', { name: /^Diário/ }).first()
  await reactHydrated(diary)

  // The page still knows who was logged in; the server no longer does.
  await context.clearCookies()
  const reports: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/falhas')
      reports.push(request.method())
  })
  const first = Promise.race([
    reportSent(page).then(() => 'a report'),
    page.waitForURL(/\/entrar(\?|$)/).then(() => 'Entrar'),
  ])
  await diary.click()
  expect(await first).toBe('Entrar')
  expect(reports).toEqual([])
})
