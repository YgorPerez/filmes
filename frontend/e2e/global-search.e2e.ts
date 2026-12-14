// Explorar's search (#476, #1478), over the build and on the fixture copy:
// the box on top of the Galeria filters the grid by title as Bruno types,
// with the people it finds in a row above the covers, and adds to the
// filters; when nothing is left, "Buscar sem os filtros" drops them. An old
// `/buscar?q=` link lands on `/explorar?q=`, and without the JavaScript the
// box is a plain GET. Read only.
// `E2E_SCREENSHOTS=<folder>` saves a capture of each screen.

import { type Page } from '@playwright/test'
import { expect, loginAsBruno, reactHydrated, snap, tab, test } from './support'

const box = (page: Page) =>
  page.getByRole('searchbox', { name: 'Buscar no Catálogo' })

test('Bruno types a title in Explorar and the grid narrows to it', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await tab(page, 'Explorar').click()
  await expect(page).toHaveURL(/\/explorar$/)
  // Typed before the page hydrates, the text is lost on a busy machine.
  await reactHydrated(box(page))
  await box(page).pressSequentially('farol')

  await expect(page).toHaveURL(/\/explorar\?q=farol$/)
  await expect(
    page.getByRole('link', { name: 'O Farol de Areia (2012)' }),
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Pequenos Milagres (2019)' }),
  ).toHaveCount(0)
  await snap(page, info, 'busca-explorar')
})

test('the people the search finds lead to their page', async ({ page }) => {
  await loginAsBruno(page)
  await page.goto('/explorar?q=helena')
  await page
    .getByRole('navigation', { name: 'Pessoas' })
    .getByRole('link', { name: /Helena Prado/ })
    .click()
  await expect(page).toHaveURL(/\/nome\/Q9000001$/)
})

test('with nothing left, “Buscar sem os filtros” keeps only the title', async ({
  page,
}) => {
  await loginAsBruno(page)
  // Today is 2026 and the fixture's newest film is of 2024.
  // Press the server-rendered link and release it after hydration. The
  // active filter chips used to move the link out from under the pointer.
  const scripts = Promise.withResolvers<void>()
  await page.route('**/assets/*.js', async (route) => {
    await scripts.promise
    await route.continue()
  })
  await page.goto('/explorar?q=farol&ano=passado', { waitUntil: 'commit' })
  const clear = page.getByRole('link', { name: 'Buscar sem os filtros' })
  await expect(clear).toHaveAttribute('href', '/explorar?q=farol')
  await clear.hover()
  await page.mouse.down()
  scripts.resolve()
  await expect(
    page.getByRole('button', { name: /^Mais filtros/ }),
  ).toBeVisible()
  await page.mouse.up()
  await expect(page).toHaveURL(/\/explorar\?q=farol$/)
  await expect(
    page.getByRole('link', { name: 'O Farol de Areia (2012)' }),
  ).toBeVisible()
})

test('an old /buscar link lands on Explorar with the title', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/buscar?q=farol')
  await expect(page).toHaveURL(/\/explorar\?q=farol$/)
  await expect(box(page)).toHaveValue('farol')
})

test.describe('without the JavaScript', () => {
  test.use({ javaScriptEnabled: false })

  test('the box sends a GET to /explorar', async ({ page }) => {
    await loginAsBruno(page)
    await page.goto('/explorar')
    await box(page).fill('farol')
    await box(page).press('Enter')

    await expect(page).toHaveURL(/\/explorar\?q=farol$/)
    await expect(
      page.getByRole('link', { name: 'O Farol de Areia (2012)' }),
    ).toHaveAttribute('href', '/filme/tt9000101')
  })
})
