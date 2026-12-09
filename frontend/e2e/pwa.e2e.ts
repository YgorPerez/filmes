// The installable app (#576): Chrome reads the manifest every page links
// and finds it installable, the service worker it registers, and the
// offline page a navigation without network gets. The manifest's fields
// and icons are `src/platform/pwa.test.ts`'s.

import { expect, test } from './support'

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
    page.getByText('O filmes volta quando a internet voltar.'),
  ).toBeVisible()
  await context.setOffline(false)
})
