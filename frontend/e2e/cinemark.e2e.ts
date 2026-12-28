import type { Page, TestInfo } from '@playwright/test'
import {
  expect,
  loginAs,
  loginAsBruno,
  reactHydrated,
  snap,
  test,
} from './support'

test('compare filtered Guarulhos sessions and verify changed seats before checkout', async ({
  page,
  browser,
  baseURL,
}, info) => {
  await loginAsBruno(page)
  await page.clock.install()
  await page.goto('/cinemas')
  await reactHydrated(page.getByRole('main'))
  await expect(page.getByRole('searchbox')).toBeVisible()
  await page.getByRole('searchbox').fill('órbita')
  await page.getByLabel('Pessoas', { exact: true }).fill('2')
  await page.getByLabel('Fileira mínima').fill('2')
  const language = page.getByText('Idioma, formato, sala e assento')
  await language.click()
  await page.getByLabel('Legendado').selectOption('required')
  await language.click()
  await page.evaluate(() => window.scrollTo(0, 0))
  await snap(page, info, 'check')
  const check = page.getByRole('button', { name: /Verificar assentos.*17:20/ })
  await expect(check).toBeVisible()
  await page.getByRole('button', { name: /Comparar assentos/ }).click()
  await expect(
    page.getByText(/Não foi possível verificar os assentos/),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: /Comparar assentos/ }),
  ).toBeEnabled()
  await language.click()
  await page.getByLabel('Legendado').selectOption('indifferent')
  await language.click()
  await expect(
    page.getByRole('button', { name: /Verificar assentos.*13:10/ }),
  ).toBeVisible()
  await expect(
    page.getByText(/G7, G6.*2ª fileira.*Verificado em/),
  ).toBeVisible()
  await page.evaluate(() => window.scrollTo(0, 0))
  await snap(page, info, 'block')
  // The offline provider changes G7/G6 and H4/H7 on its second read.
  const other = await browser.newContext({ baseURL })
  try {
    const vera = await other.newPage()
    await verifySharedMap(page, vera)
  } finally {
    await other.close()
  }
  await verifyPurchase(page, info)
  // This was the third request in the rolling window.
  await page.clock.fastForward(10_000)
  await expect(check).toBeVisible()
  await expect(page.getByText(/G1, G2/)).toHaveCount(0)
})

async function holdNextCheck(page: Page) {
  const release = Promise.withResolvers<void>()
  await page.route(
    '**/_serverFn/**',
    async (route) => {
      await release.promise
      await route.continue()
    },
    { times: 1 },
  )
  return release.resolve
}

async function verifySharedMap(page: Page, vera: Page) {
  await loginAs(vera, 'vera@example.org')
  await vera.clock.install()
  await vera.goto('/cinemas')
  await reactHydrated(vera.getByRole('main'))
  await vera.getByRole('searchbox').fill('órbita')
  await vera.getByLabel('Pessoas', { exact: true }).fill('2')
  await vera.getByLabel('Fileira mínima').fill('3')
  await vera.getByRole('button', { name: /Verificar assentos.*17:20/ }).click()
  await expect(vera.getByText(/H4, H7.*3ª fileira/)).toBeVisible()
  await expect(page.getByText(/G7, G6.*2ª fileira/)).toBeVisible()
  // An unrelated check must not extend this map's lifetime.
  await vera.clock.fastForward(20_000)
  const release = await holdNextCheck(vera)
  await vera.getByRole('button', { name: /Verificar assentos.*18:20/ }).click()
  await expect(
    vera.getByRole('button', { name: /Verificando assentos.*18:20/ }),
  ).toBeVisible()
  await vera.clock.fastForward(10_000)
  await expect(
    vera.getByRole('button', { name: /Verificar assentos.*17:20/ }),
  ).toBeVisible()
  await expect(vera.getByText(/H4, H7/)).toHaveCount(0)
  release()
  await expect(
    vera.getByText(/Não foi possível verificar os assentos/),
  ).toBeVisible()
}

async function verifyPurchase(page: Page, info: TestInfo) {
  const language = page.getByText('Idioma, formato, sala e assento')
  const dBox = page.getByLabel('D-BOX', { exact: true })
  await language.click()
  await dBox.selectOption('required')
  await language.click()
  await snap(page, info, 'dbox')
  await expect(page.getByText(/H4, H7.*com D-BOX/)).toBeVisible()
  await language.click()
  await dBox.selectOption('excluded')
  await expect(page.getByText(/G7, G6.*sem D-BOX/)).toBeVisible()
  await language.click()
  await page.getByRole('button', { name: /Comprar.*17:20/ }).click()
  await expect(page.getByText(/G1, G2/)).toBeVisible()
  await page.getByRole('button', { name: 'Aceitar novos assentos' }).click()
  await expect(
    page.getByRole('link', { name: /Abrir venda oficial.*17:20/ }),
  ).toHaveAttribute(
    'href',
    'https://www.cinemark.com.br/partner/00000000-0000-4000-8000-000000000102',
  )
  await language.click()
  await dBox.selectOption('required')
  await language.click()
  await snap(page, info, 'dbox-missing')
  await expect(
    page.getByText(/números dos assentos D-BOX não exibidos/),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: /Comprar.*17:20/ }),
  ).toHaveCount(0)
  await language.click()
  await dBox.selectOption('excluded')
  await expect(page.getByText(/G1, G2.*sem D-BOX/)).toBeVisible()
  await page.getByLabel('Pessoas', { exact: true }).fill('3')
  await expect(page.getByText(/números dos assentos comuns/)).toBeVisible()
  await page.getByLabel('Pessoas', { exact: true }).fill('2')
}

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
  await page.clock.install()
  await page.goto('/cinemas')
  await reactHydrated(page.getByRole('main'))
  await page.getByRole('searchbox').fill('órbita')
  await page.getByLabel('Pessoas', { exact: true }).fill('2')
  await page.getByLabel('Fileira mínima').fill('2')
  await page.evaluate(() => window.scrollTo(0, 0))
  await snap(page, info, 'mooca-check')
  const check = page.getByRole('button', { name: /Verificar assentos.*13:10/ })
  await expect(check).toBeVisible()
  await check.click()
  await expect(
    page.getByText(/G7, G6.*2ª fileira.*Verificado em/),
  ).toBeVisible()
  await page.evaluate(() => window.scrollTo(0, 0))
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
  await verifyPendingPurchase(page)
})

async function verifyPendingPurchase(page: Page) {
  const row = page.getByLabel('Fileira mínima')
  await row.fill('1')
  await row.fill('2')
  await page.clock.fastForward(23_000)
  const release = await holdNextCheck(page)
  const buying = page.getByRole('button', {
    name: /Verificando assentos.*13:10/,
  })
  await page.getByRole('button', { name: /Comprar.*13:10/ }).click()
  await expect(buying).toBeVisible()
  try {
    await page.clock.fastForward(8_000)
    await row.fill('1')
    await row.fill('2')
    await expect(page.getByText(/G1, G2/)).toHaveCount(0)
    await expect(buying).toBeVisible()
  } finally {
    release()
  }
  await expect(page.getByText(/G1, G2/)).toBeVisible()
  await expect(
    page.getByRole('button', { name: /Comprar.*13:10/ }),
  ).toBeEnabled()
}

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
