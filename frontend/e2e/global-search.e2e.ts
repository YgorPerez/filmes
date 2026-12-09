// Explorar's search (#476, #987), over the build and on the fixture copy:
// Bruno brings the box with "/", types a fixture title, walks to it with
// the arrows and lands on the film's page; Enter with nothing walked to
// opens `/buscar`, whose rows lead to the pages; without the JavaScript,
// the box is a plain GET to `/buscar`. Read only.
// `E2E_SCREENSHOTS=<folder>` saves a capture of each screen.

import { expect, loginAsBruno, reactHydrated, snap, tab, test } from './support'

test('Bruno types a title in Explorar and lands on the film', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await tab(page, 'Explorar').click()
  await expect(page).toHaveURL(/\/explorar$/)
  const box = page.getByRole('combobox', {
    name: 'Buscar filmes, séries e pessoas',
  })
  // "/" works once the page has hydrated.
  await expect(async () => {
    await page.keyboard.press('/')
    await expect(box).toBeFocused({ timeout: 500 })
  }).toPass()
  await box.pressSequentially('farol')

  const film = page.getByRole('option', { name: /^O Farol de Areia/ })
  await expect(film).toBeVisible()
  await snap(page, info, 'busca-sugestoes')
  await box.press('ArrowDown')
  await expect(film).toHaveAttribute('aria-selected', 'true')
  await box.press('Enter')

  await expect(page).toHaveURL(/\/filme\/tt9000101$/)
  await expect(
    page.getByRole('heading', { level: 1, name: 'O Farol de Areia' }),
  ).toBeVisible()
})

test('a Série de TV comes in the list and on /buscar (#1042)', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/explorar')
  const box = page.getByRole('combobox', {
    name: 'Buscar filmes, séries e pessoas',
  })
  // Typed before the page hydrates, the text is lost on a busy machine.
  await reactHydrated(box)
  await box.pressSequentially('vila serena')
  const show = page.getByRole('option', { name: /^Vila Serena/ })
  await expect(show).toBeVisible()
  await box.press('Enter')

  await expect(page).toHaveURL(/\/buscar\?q=vila(\+|%20)serena$/)
  await page
    .getByRole('region', { name: 'Séries de TV' })
    .getByRole('link', { name: /Vila Serena/ })
    .click()
  await expect(page).toHaveURL(/\/serie\/tt9050701$/)
})

test('Enter opens the results page, whose rows lead to the pages', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/explorar')
  const box = page.getByRole('combobox', {
    name: 'Buscar filmes, séries e pessoas',
  })
  // Typed before the page hydrates, the text is lost on a busy machine.
  await reactHydrated(box)
  await box.fill('helena')
  await box.press('Enter')

  await expect(page).toHaveURL(/\/buscar\?q=helena$/)
  await expect(page).toHaveTitle('Buscar “helena” · filmes')
  const people = page.getByRole('region', {
    name: 'Diretores, roteiristas e atores',
  })
  await snap(page, info, 'busca-resultados')
  await people.getByRole('link', { name: /Helena Prado/ }).click()
  await expect(page).toHaveURL(/\/nome\/Q9000001$/)
})

test.describe('without the JavaScript', () => {
  test.use({ javaScriptEnabled: false })

  test('the box sends a GET to /buscar', async ({ page }) => {
    await loginAsBruno(page)
    await page.goto('/explorar')
    const box = page.getByRole('combobox', {
      name: 'Buscar filmes, séries e pessoas',
    })
    await box.fill('farol')
    await box.press('Enter')

    await expect(page).toHaveURL(/\/buscar\?q=farol$/)
    await expect(
      page
        .getByRole('region', { name: 'Filmes' })
        .getByRole('link', { name: /O Farol de Areia/ }),
    ).toHaveAttribute('href', '/filme/tt9000101')
  })
})
