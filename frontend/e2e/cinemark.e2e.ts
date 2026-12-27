import { expect, loginAsBruno, reactHydrated, snap, test } from './support'

test('check the selected Guarulhos session and verify changed seats before checkout', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/cinemas')
  await reactHydrated(page.getByRole('main'))
  await page.getByRole('searchbox').fill('órbita')
  await page.getByLabel('Pessoas', { exact: true }).fill('2')
  await page.getByLabel('Fileira mínima').fill('2')
  await snap(page, info, 'check')
  const check = page.getByRole('button', { name: /Verificar assentos.*17:20/ })
  await expect(check).toBeVisible()
  await check.click()
  await expect(
    page.getByText(/G7, G6.*2ª fileira.*Verificado em/),
  ).toBeVisible()
  await snap(page, info, 'block')
  await page.getByRole('button', { name: /Comprar.*17:20/ }).click()
  await expect(page.getByText(/G1, G2/)).toBeVisible()
  await page.getByRole('button', { name: 'Aceitar novos assentos' }).click()
  await expect(
    page.getByRole('link', { name: /Abrir venda oficial.*17:20/ }),
  ).toHaveAttribute(
    'href',
    'https://www.cinemark.com.br/partner/00000000-0000-4000-8000-000000000102',
  )
})

test('a different room retains manual checkout without inventing availability', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/cinemas')
  await reactHydrated(page.getByRole('main'))
  await page.getByRole('searchbox').fill('órbita')
  await page.getByRole('button', { name: /Verificar assentos.*18:20/ }).click()
  await expect(
    page.getByText(/Não foi possível verificar os assentos/),
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: /18:20.*Abrir venda oficial/ }),
  ).toHaveAttribute(
    'href',
    'https://www.cinemark.com.br/partner/00000000-0000-4000-8000-000000000103',
  )
  await expect(page.getByRole('button', { name: /Comprar/ })).toHaveCount(0)
})

test('match Mooca programming again on purchase and retain the original seller link', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/cinemas')
  await reactHydrated(page.getByRole('main'))
  await page.getByRole('searchbox').fill('órbita')
  await page.getByLabel('Pessoas', { exact: true }).fill('2')
  await page.getByLabel('Fileira mínima').fill('2')
  await snap(page, info, 'mooca-check')
  const check = page.getByRole('button', { name: /Verificar assentos.*13:10/ })
  await expect(check).toBeVisible()
  await check.click()
  await expect(
    page.getByText(/G7, G6.*2ª fileira.*Verificado em/),
  ).toBeVisible()
  await snap(page, info, 'mooca-block')
  await page.getByRole('button', { name: /Comprar.*13:10/ }).click()
  await expect(page.getByText(/G1, G2/)).toBeVisible()
  await page.getByRole('button', { name: 'Aceitar novos assentos' }).click()
  await expect(
    page.getByRole('link', { name: /Abrir venda oficial.*13:10/ }),
  ).toHaveAttribute(
    'href',
    'https://checkout.ingresso.com/?sessionId=101&partnership=home',
  )
})

for (const [title, id] of [
  ['Outro filme', '103'],
  ['Um desencontro', '110'],
] as const) {
  test(
    'ambiguous or conflicting Mooca programming preserves manual checkout for ' +
      title,
    async ({ page }) => {
      await loginAsBruno(page)
      await page.goto('/cinemas')
      await reactHydrated(page.getByRole('main'))
      await page.getByRole('searchbox').fill(title)
      await page
        .getByRole('button', { name: /Verificar assentos.*13:10/ })
        .click()
      await expect(
        page.getByText(/Não foi possível verificar os assentos/),
      ).toBeVisible()
      await expect(
        page.getByRole('link', { name: /13:10.*Abrir venda oficial/ }),
      ).toHaveAttribute(
        'href',
        'https://checkout.ingresso.com/?sessionId=' + id + '&partnership=home',
      )
      await expect(page.getByText('A conferir', { exact: true })).toBeVisible()
      await expect(page.getByRole('button', { name: /Comprar/ })).toHaveCount(0)
    },
  )
}
