import { expect, loginAsBruno, reactHydrated, test } from './support'

test('a listing outage leaves the film usable without suggesting showtimes', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/cinemas')
  await expect(page.getByText('Programação indisponível')).toBeVisible()
  await page.goto('/filme/tt9000104')
  await reactHydrated(page.getByRole('main'))
  await expect(
    page.getByRole('heading', { name: 'As Horas Lentas', level: 1 }),
  ).toBeVisible()
  const similar = page.getByRole('tab', { name: 'Parecidos' })
  await similar.click()
  await expect(similar).toHaveAttribute('aria-selected', 'true')
  await expect(
    page.getByRole('link', { name: 'Ver horários e poltronas' }),
  ).toHaveCount(0)
})
