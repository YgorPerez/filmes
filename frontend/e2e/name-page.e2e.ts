// The name page (#474), over the build and on the fixture copy: Bruno opens
// a director's page and sees her films, newest first, with his Nota on the
// ones he rated; an id out of the Catálogo is the name's 404. Read only.
// `E2E_SCREENSHOTS=<folder>` saves a capture of each screen.

import { expect, loginAsBruno, snap, test } from './support'

test('a director’s films link to their pages, with Bruno’s Nota', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/nome/Q9000001')

  await expect(
    page.getByRole('heading', { level: 1, name: 'Helena Prado' }),
  ).toBeVisible()
  await expect(page).toHaveTitle('Helena Prado · filmes')
  await expect(
    page.getByRole('link', { name: 'Nova Sessão com Helena Prado' }),
  ).toHaveAttribute('href', '/sessoes/nova?com=Q9000001')
  const directing = page.getByRole('region', { name: 'Direção' })
  await expect(directing.getByRole('link').first()).toHaveText('Sal e Ferrugem')
  await expect(
    directing.getByRole('link', { name: 'O Farol de Areia' }),
  ).toHaveAttribute('href', '/filme/tt9000101')
  await expect(directing.getByText(/sua nota: 10 de 10/)).toBeVisible()
  await snap(page, info, 'nome')

  await page
    .getByRole('radiogroup', { name: 'Ordem dos filmes' })
    .getByText('Mais votados')
    .click()
  await expect(directing.getByRole('link').first()).toHaveText(
    'Cidade de Vidro',
  )
})

test('an id out of the Catálogo is a 404 in Portuguese', async ({ page }) => {
  await loginAsBruno(page)
  const response = await page.goto('/nome/Q0000000')

  expect(response?.status()).toBe(404)
  await expect(
    page.getByRole('heading', { name: 'Esse nome não está no Catálogo' }),
  ).toBeVisible()
})
