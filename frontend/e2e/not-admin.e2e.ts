// Operações for a Dono who is not admin: no link, no page, no form; the
// Catálogo search is for any Dono (#128). Vera, the fixture's second Dona,
// is never admin.

import { type Page } from '@playwright/test'
import { expect, loginAs, tab, test, youTab } from './support'

const loginAsVera = (page: Page) => loginAs(page, 'vera@example.org')

test('a Dono who is not admin neither sees nor reaches Operações', async ({
  page,
}) => {
  await loginAsVera(page)
  await expect(tab(page, 'Você')).toBeVisible()
  const you = await youTab(page)
  await expect(you.getByRole('button', { name: 'Sair' })).toBeVisible()
  // Her pages, one tap from Você's landing (#987); Notas live in Meu gosto
  // (#1456).
  for (const name of ['Meu gosto', 'Histórico', 'Listas', 'Casa'])
    await expect(
      you.getByRole('link', { name: name, exact: true }),
    ).toBeVisible()
  await you.getByRole('link', { name: 'Ajustes' }).click()
  await expect(page.getByRole('link', { name: 'Conta' })).toBeVisible()
  await expect(page.getByRole('link', { name: /^Operações/ })).toHaveCount(0)

  const response = await page.goto('/operacoes?sql=SELECT%201')
  expect(response?.status()).toBe(404)
  await expect(page.getByRole('heading', { name: 'Operações' })).toHaveCount(0)

  // The mutation itself is exercised with a non-admin owner in operations.test.ts.
})

test('a Dono who is not admin finds a film by name', async ({ page }) => {
  await loginAsVera(page)
  await page.goto('/sessoes/nova?buscar=Cidade%20de%20Vidro')

  await expect(
    page.getByRole('region', { name: 'Buscar no Catálogo', exact: true }),
  ).toContainText('Cidade de Vidro')
})
