// The film page (#472), over the build and on the fixture copy: Bruno opens
// a film he rated and sees its credits and his own Nota; an id out of the
// Catálogo is the film's 404. Read only. `E2E_SCREENSHOTS=<folder>` saves a
// capture of each screen.

import { expect, loginAsBruno, snap, test } from './support'

test('a film Bruno rated: the credits link to their pages, and his Nota', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000101')

  await expect(
    page.getByRole('heading', { level: 1, name: 'O Farol de Areia' }),
  ).toBeVisible()
  await expect(page).toHaveTitle('O Farol de Areia · filmes')
  await expect(
    page.getByRole('link', { name: 'Helena Prado' }),
  ).toHaveAttribute('href', '/nome/Q9000001')
  await expect(page.getByText(/Sua nota: 10 de 10/)).toBeVisible()
  await expect(
    page.getByRole('list', { name: 'Por que' }).getByRole('listitem').first(),
  ).toContainText('já viu')
  await snap(page, info, 'filme')
})

test('an id out of the Catálogo is a 404 in Portuguese', async ({ page }) => {
  await loginAsBruno(page)
  const response = await page.goto('/filme/tt0000000')

  expect(response?.status()).toBe(404)
  await expect(
    page.getByRole('heading', { name: 'Esse filme não está na prateleira' }),
  ).toBeVisible()
})
