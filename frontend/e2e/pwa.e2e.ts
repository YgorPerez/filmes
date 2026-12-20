// The installable app (#576): Chrome reads the manifest every page links
// and finds it installable, the service worker it registers, and the
// offline page a navigation without network gets. The manifest's fields
// and icons are `src/platform/pwa.test.ts`'s.

import { expect, test, loginAsBruno, tab, snap } from './support'

test('Chrome finds nothing that keeps the app from being installed', async ({
  page,
  context,
}) => {
  await page.goto('/entrar')
  await page.evaluate(async () => navigator.serviceWorker.ready)
  const devtools = await context.newCDPSession(page)
  const { installabilityErrors } = await devtools.send(
    'Page.getInstallabilityErrors',
  )
  // Every Playwright context is incognito, where Chrome installs nothing;
  // anything else (the manifest, an icon, the worker) is the app's.
  expect(
    installabilityErrors.filter(({ errorId }) => errorId !== 'in-incognito'),
  ).toEqual([])
  const { errors } = await devtools.send('Page.getAppManifest')
  expect(errors).toEqual([])
})

test('without network, a navigation shows the offline page', async ({
  page,
  context,
}) => {
  await page.goto('/entrar')
  const scope = await page.evaluate(
    async () => (await navigator.serviceWorker.ready).scope,
  )
  expect(new URL(scope).pathname).toBe('/')

  await context.setOffline(true)
  await page.goto('/sessoes')

  await expect(
    page.getByRole('heading', { level: 1, name: 'Sem conexão' }),
  ).toBeVisible()
  await expect(
    page.getByText('O Finder volta quando a internet voltar.'),
  ).toBeVisible()
  await context.setOffline(false)
})

test(
  'offline Explore keeps saved films and opens known facts for an unseen title',
  { tag: '@layout' },
  async ({ page, context }, info) => {
    await page.goto('/explorar')
    await page.evaluate(async () => navigator.serviceWorker.ready)
    const film = page
      .locator('[aria-label="Filmes"] a[href^="/filme/"]')
      .first()
    await expect(film).toBeVisible()
    await context.setOffline(true)
    await page.reload()
    await expect(page.getByText(/Cópia salva/)).toBeVisible()
    await snap(page, info, 'saved-explore')
    await context.setOffline(false)
    await expect(
      page.getByRole('button', { name: 'Ver ordem atualizada' }),
    ).toBeVisible()
    await context.setOffline(true)
    await page
      .getByRole('link', { name: /Pequenos Milagres/ })
      .first()
      .click()
    await expect(page.getByText(/Dados do cartão/)).toBeVisible()
    await snap(page, info, 'offline-card')
    await expect(page.getByRole('button', { name: 'Voltar' })).toBeVisible()
    await context.setOffline(false)
    await page.getByRole('button', { name: 'Tentar de novo' }).click()
    await expect(page.locator('h1')).toContainText('Pequenos Milagres')
  },
)

test('a visitor can reopen a film from the browser cache, varying by login', async ({
  page,
}) => {
  const response = await page.goto('/filme/tt9000601')
  expect(response?.headers()['cache-control']).toBe('public, max-age=600')
  expect(response?.headers().vary).toMatch(/cookie/i)
})

test('a verified tab can read its saved page but a cold tab cannot', async ({
  page,
  context,
}) => {
  await loginAsBruno(page)
  await page.goto('/voce')
  await page.evaluate(async () => navigator.serviceWorker.ready)
  await expect(page.locator('h1')).toContainText('Bruno')
  const response = await page.goto('/filme/tt9000601')
  expect(response?.headers()['cache-control']).toContain('no-store')
  await context.setOffline(true)
  await tab(page, 'Você').click()
  await expect(page.getByText(/Cópia salva/)).toBeVisible()
  const cold = await context.newPage()
  await cold.goto('/voce')
  await expect(cold.getByRole('heading', { name: 'Sem conexão' })).toBeVisible()
  await context.setOffline(false)
  await cold.goto('/voce')
  await cold.getByRole('button', { name: 'Sair', exact: true }).click()
  await expect(cold).toHaveURL(/\/entrar$/)
  await expect(page.getByText(/Cópia salva/)).toHaveCount(0)
})

test('a saved page expires after a week', async ({ page, context }) => {
  await page.goto('/explorar')
  await page.evaluate(async () => navigator.serviceWorker.ready)
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByText(/Cópia salva/)).toBeVisible()
  await page.clock.setFixedTime(new Date(Date.now() + 8 * 86400000))
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Sem conexão' })).toBeVisible()
})

test.describe('client navigation', () => {
  test.use({ serviceWorkers: 'block' })
  test('a stalled navigation offers recovery and ends the wait', async ({
    page,
  }) => {
    await loginAsBruno(page)
    await page.goto('/voce')
    await page.clock.install()
    await page.route('**/_serverFn/**', () => {})
    const request = page.waitForRequest('**/_serverFn/**')
    await tab(page, 'Explorar').click()
    await request
    await expect(page).toHaveURL(/\/explorar$/)
    await page.clock.fastForward(3000)
    await expect(page.getByText('A página está demorando.')).toBeVisible()
    await page.clock.fastForward(7000)
    await expect(page.getByText('O tempo de espera acabou.')).toBeVisible()
    await page.getByRole('button', { name: 'Voltar', exact: true }).click()
    await expect(page).toHaveURL(/\/voce$/)
  })
})
