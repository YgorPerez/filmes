import { expect, loginAsBruno, reactHydrated, snapSizes, test } from './support'

test(
  'find a contiguous block from the minimum physical row',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await page.goto('/cinemas')
    await reactHydrated(page.getByRole('main'))
    await page.getByRole('searchbox').fill('órbita')

    await page.getByLabel('Pessoas', { exact: true }).fill('3')
    await page.getByLabel('Fileira mínima').fill('2')
    await expect(page.getByText(/K8, K6, K4.*11:35/)).toBeVisible()
    await expect(
      page.getByRole('heading', { name: 'Assentos disponíveis' }),
    ).toBeVisible()
    await expect(
      page.getByRole('heading', { name: 'A conferir' }),
    ).toBeVisible()
    await snapSizes(page, info, 'seats')
    await page.getByText('Idioma, formato, sala e assento').click()
    const box = page.getByLabel('D-BOX', { exact: true })
    await box.selectOption('required')
    await expect(page.getByText(/H1, H2, H3/)).toBeVisible()
    await box.selectOption('excluded')
    await expect(page.getByText(/K8, K6, K4/)).toBeVisible()
    await page.getByLabel('Fileira mínima').fill('3')
    await expect(page.getByText(/Sem bloco/)).toBeVisible()
    await expect(page.getByRole('link', { name: /13:10/ })).toHaveCount(0)
    await page.reload()
    await reactHydrated(page.getByRole('main'))
    await expect(page.getByLabel('Pessoas', { exact: true })).toHaveValue('1')
    await expect(page.getByLabel('Fileira mínima')).toHaveValue('3')
  },
)
