// A slow mall does not hold Cinemas (#4791): the other cinema shows at once,
// and the slow one joins it without a reload.

import { expect, loginAsBruno, reactHydrated, test } from './support'

test('Cinemas opens with one cinema while the other loads, and is not reported as slow', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/explorar')
  const link = page.getByRole('link', { name: 'Cinemas', exact: true })
  await reactHydrated(link)
  const slow: string[] = []
  page.on('request', (request) => {
    if (!request.url().endsWith('/api/falhas')) return
    const { report } = request.postDataJSON() as { report: { code: string } }
    if (report.code === 'slow') slow.push(report.code)
  })
  await link.click()
  await expect(page.getByText('Outro filme')).toBeVisible()
  const loading = page.getByText(
    'Cinemark Internacional Shopping · Carregando horários…',
  )
  await expect(loading).toBeVisible()
  await expect(page.getByRole('link', { name: /17:20/ })).toHaveCount(0)

  await expect(page.getByRole('link', { name: /17:20/ })).toBeVisible({
    timeout: 10_000,
  })
  await expect(loading).toHaveCount(0)
  // A report leaves once the page is open: the next page is after it.
  await page.goto('/voce')
  await expect(page.getByRole('main')).toBeVisible()
  expect(slow).toEqual([])
})
