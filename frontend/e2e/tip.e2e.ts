// The Dica (#1179), over the build and the fixture: from Hoje, three taps
// and one film comes out; "Outra" gives another. Read only: nothing is
// recorded. `E2E_SCREENSHOTS=<folder>` saves a capture of each screen.

import { expect, loginAsBruno, snap, test } from './support'

test('Dica: three taps from Hoje to a film, then another', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await snap(page, info, 'hoje')
  await page.getByRole('link', { name: 'Me dá uma dica' }).click()

  await expect(page).toHaveURL(/\/dica$/)
  await expect(page.getByText('1 de 3')).toBeVisible()
  await snap(page, info, 'dica-1')
  await page.getByRole('link', { name: 'Filme', exact: true }).click()
  await expect(page.getByText('2 de 3')).toBeVisible()
  await snap(page, info, 'dica-2')
  await page.getByRole('link', { name: 'Tanto faz' }).click()
  await expect(page.getByText('3 de 3')).toBeVisible()
  await snap(page, info, 'dica-3')
  await page.getByRole('link', { name: 'Tanto faz' }).click()

  await expect(page).toHaveURL(/onde=tanto-faz$/)
  const film = page.getByRole('heading', { level: 2 })
  await expect(film).toBeVisible()
  const first = await film.textContent()
  await expect(page.getByRole('button', { name: 'Quero ver' })).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Abrir uma Sessão com este' }),
  ).toHaveAttribute('href', /\/sessoes\/nova\?parecido=tt\d+$/)
  await snap(page, info, 'dica-filme')

  await page.getByRole('link', { name: 'Outra', exact: true }).click()
  await expect(page).toHaveURL(/fora=tt\d+$/)
  await expect(film).not.toHaveText(first!)
})
