// The Galeria (#556) over the build and the fixture's 94 films, as Bruno:
// a genre and "Não vi" narrow it and go into the address, "Mais filmes"
// adds the next page, and a poster opens the film's page. Once with the
// JavaScript and once without it. Read only.
// `E2E_SCREENSHOTS=<folder>` saves a capture of each screen.

import { type Page } from '@playwright/test'
import { expect, loginAsBruno, snap, tab, test } from './support'

const posters = (page: Page) =>
  page.getByRole('list', { name: 'Filmes' }).getByRole('listitem')

const filters = (page: Page) => page.getByRole('search', { name: 'Filtros' })

/** The filters: a sheet behind a button on the phone, a column from 900px. */
async function openFilters(page: Page) {
  const button = page.getByRole('button', { name: /^Filtros/ })
  if (await button.isVisible()) await button.click()
  await expect(filters(page)).toBeVisible()
}

/** Bruno gave a Nota to O Farol de Areia, a Drama: "Não vi" leaves it out. */
const farolIsOut = (page: Page) =>
  expect(
    page.getByRole('link', { name: 'O Farol de Areia (2012)' }),
  ).toHaveCount(0)

/** "Mais filmes" from the first page adds the second. */
async function morePosters(page: Page) {
  await page.goto('/galeria')
  await page.getByRole('link', { name: 'Mais filmes' }).click()
  await expect(posters(page)).toHaveCount(48)
}

test('the Galeria narrows by genre and “Não vi”, pages, and opens a film', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await tab(page, 'Galeria').click()

  await expect(page).toHaveURL(/\/galeria$/)
  await expect(page.getByText('94 filmes')).toBeVisible()
  await expect(posters(page)).toHaveCount(24)
  await expect(
    page.getByRole('link', { name: 'Pequenos Milagres (2019)' }),
  ).toBeVisible()
  await snap(page, info, 'galeria')

  await openFilters(page)
  // A change before the page hydrates goes nowhere on a busy machine (the
  // form only applies by its button then): choose again until it lands.
  await expect(async () => {
    const genre = filters(page).getByLabel('Gênero')
    await genre.selectOption('')
    await genre.selectOption('Drama')
    await expect(page).toHaveURL(/[?&]genero=Drama(&|$)/, { timeout: 1000 })
  }).toPass()
  await filters(page).getByRole('radio', { name: 'Não vi' }).check()
  await expect(page).toHaveURL(/[?&]genero=Drama&visto=nao$/)
  await snap(page, info, 'galeria-filtros')
  const close = filters(page).getByRole('button', { name: 'Fechar' })
  if (await close.isVisible()) await close.click()

  await expect(page.getByText(/^\d+ filmes$/)).not.toHaveText('94 filmes')
  await farolIsOut(page)

  await morePosters(page)
  await expect(page).toHaveURL(/\/galeria\?paginas=2#filme-25$/)
  await expect(posters(page).nth(24).getByRole('link')).toBeFocused()

  await posters(page).first().getByRole('link').click()
  await expect(page).toHaveURL(/\/filme\/tt\d+$/)
})

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false })

  test('the filters are a form and “Mais filmes” a link', async ({ page }) => {
    await loginAsBruno(page)
    await page.goto('/galeria')

    await openFilters(page)
    await filters(page).getByLabel('Gênero').selectOption('Drama')
    await filters(page).getByRole('radio', { name: 'Não vi' }).check()
    await filters(page).getByRole('button', { name: 'Aplicar filtros' }).click()

    await expect(page).toHaveURL(/\/galeria\?.*genero=Drama/)
    await expect(page).toHaveURL(/visto=nao/)
    await farolIsOut(page)

    await morePosters(page)
  })
})
