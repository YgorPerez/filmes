import {
  expect,
  loginAs,
  loginAsBruno,
  reactHydrated,
  snapSizes,
  test,
} from './support'

test(
  'find a contiguous block from the minimum physical row',
  { tag: '@layout' },
  async ({ page, context }, info) => {
    await loginAsBruno(page)
    await page.goto('/cinemas')
    await reactHydrated(page.getByRole('main'))
    await page.getByRole('searchbox').fill('órbita')

    await page.getByLabel('Pessoas', { exact: true }).fill('3')
    await page.getByLabel('Fileira mínima').fill('2')
    await expect(page.getByText(/K8, K6, K4.*sem D-BOX.*11:35/)).toBeVisible()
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
    await expect(page.getByText(/H1, H2, H3.*com D-BOX/)).toBeVisible()
    await box.selectOption('excluded')
    await expect(page.getByText(/K8, K6, K4/)).toBeVisible()
    await page.getByLabel('Fileira mínima').fill('3')
    await expect(page.getByText(/Sem bloco/)).toBeVisible()
    await expect(page.getByRole('link', { name: /13:10/ })).toHaveCount(0)
    await page.reload()
    await reactHydrated(page.getByRole('main'))
    await expect(page.getByLabel('Pessoas', { exact: true })).toHaveValue('1')
    await expect(page.getByLabel('Fileira mínima')).toHaveValue('3')
    await context.clearCookies()
    await loginAs(page, 'vera@example.org')
    await page.goto('/cinemas')
    await reactHydrated(page.getByRole('main'))
    await expect(page.getByLabel('Fileira mínima')).toHaveValue('1')
  },
)

test('keep a mixed or incomplete D-BOX check separate from a known conflict', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/cinemas')
  await reactHydrated(page.getByRole('main'))
  await page.getByRole('searchbox').fill('outro filme')
  const people = page.getByLabel('Pessoas', { exact: true })
  await people.fill('0')
  await expect(page.getByText(/Use um número inteiro/)).toBeVisible()
  await expect(page.getByRole('article')).toHaveCount(0)
  await people.fill('3')
  await expect(page.getByText(/M1, M2, M3/)).toBeVisible()
  await page.getByText('Idioma, formato, sala e assento').click()
  const box = page.getByLabel('D-BOX', { exact: true })
  await box.selectOption('required')
  await expect(page.getByText('Conferir: assento com D-BOX')).toBeVisible()
  await expect(page.getByText(/M1, M2, M3/)).toHaveCount(0)
  await box.selectOption('excluded')
  await expect(page.getByText(/Sem bloco/)).toBeVisible()
  await expect(page.getByRole('article')).toHaveCount(0)
})
