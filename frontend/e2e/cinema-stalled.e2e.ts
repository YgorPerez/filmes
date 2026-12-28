// A mall's site that does not answer does not hold Cinemas (Falha 641).

import { expect, loginAsBruno, reactHydrated, test } from './support'

test('Cinemas opens in time, with the other cinema, while a mall does not answer', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/explorar')
  const link = page.getByRole('link', { name: 'Cinemas', exact: true })
  await reactHydrated(link)
  const slow: unknown[] = []
  page.on('request', (request) => {
    if (!request.url().endsWith('/api/falhas')) return
    const { report } = request.postDataJSON() as { report: { code: string } }
    if (report.code === 'slow') slow.push(report)
  })
  await link.click()
  await expect(page.getByRole('heading', { name: 'Cinemas' })).toBeVisible({
    timeout: 9000,
  })
  await expect(page.getByText('Outro filme')).toBeVisible()
  await expect(page.getByText('Programação parcial')).toBeVisible()
  // A report leaves once the page is open: the next page is after it.
  await page.goto('/voce')
  await expect(page.getByRole('main')).toBeVisible()
  expect(slow).toEqual([])
})
