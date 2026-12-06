// The Lançamentos (#641), over the build and the fixture's TMDB recordings
// (`lancamentos-*-BR`, Today 2026-11-20): Pequenos Milagres in cinemas,
// Deserto Branco coming, Ventania outside the Catálogo. Read only.
// `E2E_SCREENSHOTS=<folder>` saves a capture of each screen.

import { expect, loginAsBruno, snap, test } from './support'

test('Lançamentos: from the menu to a release’s film page', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.getByRole('button', { name: /Sua conta/ }).click()
  await page.getByRole('link', { name: 'Lançamentos' }).click()

  await expect(page).toHaveURL(/\/lancamentos$/)
  const now = page.getByRole('region', { name: 'Nos cinemas' })
  await expect(
    now.getByRole('link', { name: 'Ventania no TMDB' }),
  ).toBeVisible()
  await expect(
    page
      .getByRole('region', { name: 'Chegando' })
      .getByRole('link', { name: /Deserto Branco/ }),
  ).toBeVisible()
  await snap(page, info, 'lancamentos')

  await page.getByRole('link', { name: 'Nota prevista' }).click()
  await expect(page).toHaveURL(/\/lancamentos\?ordem=nota$/)
  await snap(page, info, 'lancamentos-nota')

  await now.getByRole('link', { name: /Pequenos Milagres/ }).click()
  await expect(page).toHaveURL(/\/filme\/tt9000601$/)
})
