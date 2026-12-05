// The installable app (#576): the manifest every page links, the service
// worker it registers, and the offline page a navigation without network
// gets.

import { expect, test } from './support'

test('every page links a valid manifest and its icons', async ({ page }) => {
  await page.goto('/entrar')
  const href = await page.locator('link[rel="manifest"]').getAttribute('href')
  const response = await page.request.get(href!)
  expect(response.ok()).toBe(true)
  const manifest = (await response.json()) as {
    icons: { src: string; sizes: string; purpose?: string }[]
  }
  expect(manifest).toMatchObject({
    name: 'filmes',
    lang: 'pt-BR',
    display: 'standalone',
    start_url: '/',
    theme_color: '#17181b',
    background_color: '#eef1f4',
  })
  for (const icon of manifest.icons)
    expect((await page.request.get(icon.src)).headers()['content-type']).toBe(
      'image/png',
    )
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
    'href',
    '/apple-touch-icon.png',
  )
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
