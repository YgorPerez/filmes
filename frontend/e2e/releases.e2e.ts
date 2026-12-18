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
  tab,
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

// The Lançamentos open to a visitor (#2062, map #2059): Nos cinemas and
// Chegando by popularity or by date, in the outside shell, with no Nota
// prevista and nothing of Bruno; Entrar comes back to the same query. Her
// page may be kept 10 minutes and is indexable; Bruno's stays private.
test('a visitor reads the Lançamentos, and Entrar brings her back', async ({
  page,
}, info) => {
  const response = await page.goto('/lancamentos')
  expect(response?.status()).toBe(200)
  expect(response?.headers()['cache-control']).toBe('public, max-age=600')
  expect(response?.headers()['x-robots-tag']).toBeUndefined()
  const html = await response!.text()
  expect(html).not.toMatch(/noindex/)
  expect(html).not.toMatch(/bruno/i)

  const now = page.getByRole('region', { name: 'Nos cinemas' })
  await expect(now.getByRole('listitem').first()).toContainText(
    'Guardiões: Hora Final',
  )
  await expect(
    page
      .getByRole('region', { name: 'Chegando' })
      .getByRole('link', { name: /Deserto Branco/ }),
  ).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Principal' })).toHaveCount(
    0,
  )
  await expect(page.locator('a', { hasText: 'Nota prevista' })).toHaveCount(0)
  await expect(page.locator('a', { hasText: 'Na minha lista' })).toHaveCount(0)
  await snap(page, info, 'lancamentos-visitante')

  // What reads a Pessoa leaves her address; the date order stays.
  await page.goto('/lancamentos?ordem=nota&visto=sim')
  await expect(page).toHaveURL(/\/lancamentos$/)
  // Nos cinemas alone, the "Ver todos" of her Hoje's row, stays.
  await page.goto('/lancamentos?onde=cinema')
  await expect(page).toHaveURL(/\/lancamentos\?onde=cinema$/)
  await expect(now.getByRole('listitem').first()).toBeVisible()
  await expect(page.getByRole('link', { name: /Deserto Branco/ })).toHaveCount(
    0,
  )
  await page.goto('/lancamentos?ordem=data')
  await expect(now.getByRole('listitem').first()).toContainText(
    'Pequenos Milagres',
  )

  const signIn = page.getByRole('link', { name: 'Entrar' })
  await expect(signIn).toHaveAttribute(
    'href',
    '/entrar?voltar=%2Flancamentos%3Fordem%3Ddata',
  )
  await signIn.click()
  await expect(page).toHaveURL(
    /\/entrar\?voltar=%2Flancamentos%3Fordem%3Ddata$/,
  )
  await page.getByRole('link', { name: 'Entrar com Google' }).click()
  await page.getByLabel('E-mail').fill('bruno@example.org')
  await page.getByRole('button', { name: 'Continuar' }).click()
  await expect(page).toHaveURL(/\/lancamentos\?ordem=data$/)
  await expect(tab(page, 'Explorar')).toBeVisible()

  const owner = await page.goto('/lancamentos')
  expect(owner?.headers()['cache-control']).toBe('private, no-store')
})
