import { expect, loginAsBruno, snap, test } from './support'

test('Sobre keeps the Saga and opens the next anime', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9016502')
  await expect(
    page.getByRole('heading', { name: 'Trilogia do Cais', exact: true }),
  ).toBeVisible()
  await snap(page, info, 'after')
  const order = page.getByRole('region', { name: 'Ordem para assistir' })
  await expect(order).toContainText('Próximo')
  await order.getByRole('link', { name: /Cais · Próximo/ }).click()
  await expect(page).toHaveURL(/tt9016501/)
})
