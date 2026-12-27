import { expect, reactHydrated, snap, test } from './support'

test('an anime links its original work, voice cast and discovery filters', async ({
  page,
}, info) => {
  await page.goto('/explorar')
  const filters = page.getByRole('button', { name: /^Filtros/ }).first()
  await reactHydrated(filters)
  await filters.click()
  const sheet = page.getByRole('dialog', { name: 'Filtros' })
  await expect(sheet).toBeVisible()
  await snap(page, info, 'filters')
  await sheet.getByRole('button', { name: /^Origem e tags de anime/ }).click()
  const origin = page.getByRole('dialog', { name: 'Origem e tags de anime' })
  await origin.getByRole('button', { name: /^Mangá/ }).click()
  await origin.getByRole('button', { name: /^Seinen/ }).click()
  await expect(
    origin.getByRole('button', { name: 'Ver 1 título' }),
  ).toBeVisible()
  await snap(page, info, 'origin')
  await origin.getByRole('button', { name: 'Ver 1 título' }).click()
  await expect(page).toHaveURL(/obra=manga/)
  await expect(page).toHaveURL(/publico=seinen/)
  await expect(
    page.getByRole('list', { name: 'Títulos' }).getByRole('listitem'),
  ).toHaveCount(1)
  await page.goto('/filme/tt9271301')
  await snap(page, info, 'title')
  await expect(page.getByText('Do mangá Luz, de Aya Mori')).toBeVisible()
  await page.getByRole('link', { name: 'Yuki Mar' }).click()
  await expect(
    page.getByRole('list', { name: 'Títulos' }).getByRole('link'),
  ).toHaveCount(1)
  await snap(page, info, 'voice')
})
