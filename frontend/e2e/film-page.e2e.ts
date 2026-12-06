// The film page (#472), over the build and on the fixture copy: Bruno opens
// a film he rated and sees its credits and his own Nota; an id out of the
// Catálogo is the film's 404; he rates a film from its page (#473) and
// sees the Nota there and on Meu gosto → Notas. `E2E_SCREENSHOTS=<folder>`
// saves a capture of each screen.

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

test('Bruno rates a film from its page, and Meu gosto → Notas has it', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one project writes this fixture')
  await loginAsBruno(page)
  // Porão Escuro: a film Bruno never saw.
  await page.goto('/filme/tt9001801')

  const actions = page.getByRole('region', {
    name: 'O que fazer com este filme',
  })
  await actions.getByLabel(/Sua nota/).selectOption('7')
  await actions.getByRole('button', { name: 'Dar nota' }).click()

  await expect(page.getByRole('status')).toHaveText('Nota gravada.')
  await expect(page.getByText(/Sua nota: 7 de 10/)).toBeVisible()
  await expect(
    actions.getByRole('button', { name: 'Mudar nota' }),
  ).toBeVisible()
  await snap(page, info, 'filme-com-nota')

  await page.goto('/meu-gosto/notas?buscar=Porão Escuro')
  await expect(page.getByText('sua nota 7')).toBeVisible()
})
