// The Lançamentos (#641), over the build and the fixture's TMDB recordings
// (`lancamentos-*-BR`, Today 2026-11-20): Pequenos Milagres in cinemas,
// Deserto Branco coming, Ventania outside the Catálogo, and Guardiões: Hora
// Final, the most popular, in cinemas by its Brazilian date (#1971). Read only.
// `E2E_SCREENSHOTS=<folder>` saves a capture of each screen.

import {
  expect,
  loginAsBruno,
  openVia,
  reactHydrated,
  snap,
  test,
} from './support'

test('Lançamentos: from Explorar to a release’s film page', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await openVia(page, 'Explorar', 'Lançamentos')

  await expect(page).toHaveURL(/\/lancamentos$/)
  const now = page.getByRole('region', { name: 'Nos cinemas' })
  // The most popular first, with its original title under the title.
  await expect(now.getByRole('listitem').first()).toContainText(
    'Guardiões: Hora Final',
  )
  await expect(now.getByText('Guardians: Final Hour')).toBeVisible()
  await expect(
    now.getByRole('link', { name: 'Ventania no TMDB' }),
  ).toBeVisible()
  await expect(
    page
      .getByRole('region', { name: 'Chegando' })
      .getByRole('link', { name: /Deserto Branco/ }),
  ).toBeVisible()
  await snap(page, info, 'lancamentos')

  const search = page.getByRole('searchbox', { name: /Buscar pelo título/ })
  await reactHydrated(search)
  for (const query of ['guardioes', 'FINAL HOUR']) {
    await search.fill(query)
    await expect(now.getByRole('listitem')).toHaveCount(1)
    await expect(now.getByText('Guardians: Final Hour')).toBeVisible()
    await expect(page.getByText('Deserto Branco', { exact: true })).toHaveCount(
      0,
    )
  }
  await snap(page, info, 'lancamentos-busca')
  await search.fill('inexistente')
  await expect(page.getByText(/Nenhum lançamento encontrado/)).toBeVisible()
  await search.clear()
  await expect(
    now.getByRole('link', { name: 'Ventania no TMDB' }),
  ).toBeVisible()

  // The order is in the Ordenar button of the filter row (#1543).
  const order = page
    .locator('details > summary')
    .filter({ hasText: 'Ordenar: Popularidade' })
  const byPredicted = page
    .getByRole('list', { name: 'Ordenar' })
    .getByRole('link', { name: 'Nota prevista' })
  await reactHydrated(order)
  await expect(async () => {
    if (!(await byPredicted.isVisible())) await order.click()
    await expect(byPredicted).toBeVisible({ timeout: 1000 })
  }).toPass()
  await byPredicted.click()
  await expect(page).toHaveURL(/\/lancamentos\?ordem=nota$/)
  await snap(page, info, 'lancamentos-nota')

  await now.getByRole('link', { name: /Pequenos Milagres/ }).click()
  await expect(page).toHaveURL(/\/filme\/tt9000601$/)
})
