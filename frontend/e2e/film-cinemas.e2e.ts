import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import {
  engineRoot,
  expect,
  googleLogin,
  loginAsBruno,
  reactHydrated,
  snapSizes,
  test,
} from './support'

const shortcut = 'Ver horários e poltronas'

async function expectListing(page: Page, title: string) {
  await expect(
    page.getByRole('searchbox', { name: 'Buscar filme' }),
  ).toHaveValue(title)
  const article = page.getByRole('article')
  await expect(article).toHaveCount(1)
  await expect(article.getByRole('heading')).toHaveText(title)
  return article
}

test(
  'a visitor signs in and lands on the same pre-sale',
  { tag: '@layout' },
  async ({ page }, info) => {
    await page.goto('/filme/tt9000106')
    await reactHydrated(page.getByRole('main'))
    const link = page.getByRole('link', { name: shortcut })
    await expect(link).toBeVisible()
    await link.click({ trial: true })
    await snapSizes(page, info, 'visitor')
    await link.click()
    await googleLogin(page, 'bruno@example.org')
    const article = await expectListing(page, "Curta + 'da' & Madrugáda?#")
    await expect(article).toContainText('Pré-venda')
  },
)

test('sign-in discards invalid cinema destinations', async ({ page }) => {
  const google = page.getByRole('link', { name: 'Entrar com Google' })
  for (const back of [
    '//example.org/cinemas?filme=A&programacao=toda',
    '/cinemas?filme=A&programacao=toda&voltar=//example.org',
    '/cinemas?filme=A&filme=B&programacao=toda',
    '/cinemas?filme=%0A&programacao=toda',
    '/cinemas?filme=%ZZ&programacao=toda',
    '/cinemas?filme=%20&programacao=toda',
    '/cinemas?filme=A&programacao=toda#other',
    '/cinemas?filme=A',
  ]) {
    await page.goto('/entrar?voltar=' + encodeURIComponent(back))
    await expect(google).toHaveAttribute('href', '/auth/google')
  }
  await page.goto('/cinemas?filme=A&programacao=toda&extra=B')
  await expect(google).toHaveAttribute('href', '/auth/google?voltar=%2Fcinemas')
})

test('a borrowed profile cannot open the listing', async ({ page }) => {
  await loginAsBruno(page)
  const response = await page.request.post('/auth/perfil', {
    form: { pessoa: 'iara', casa: 'casa-do-bruno' },
    headers: { Origin: new URL(page.url()).origin },
  })
  expect(response.ok()).toBe(true)
  await page.goto('/filme/tt9000104')
  await reactHydrated(page.getByRole('main'))
  await expect(page.getByRole('link', { name: shortcut })).toHaveCount(0)
  await page.goto('/cinemas?filme=As%20Horas%20Lentas&programacao=toda')
  await expect(page).toHaveURL(/\/explorar$/)
})

test(
  'open the listed film directly from its page',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await page.goto('/filme/tt9000104')
    await reactHydrated(page.getByRole('main'))
    await expect(page.getByRole('link', { name: shortcut })).toBeVisible()
    await snapSizes(page, info, 'film')
    await page.getByRole('link', { name: shortcut }).click()
    const article = await expectListing(page, 'As Horas Lentas')
    await expect(
      article.getByRole('link', { name: /13:10.*As Horas Lentas/ }),
    ).toBeVisible()
    await expect(
      article.getByRole('button', { name: /Verificar assentos/ }),
    ).toBeEnabled()
    expect(existsSync(join(engineRoot(), 'filmes.sqlite.seat-reads'))).toBe(
      false,
    )
  },
)

test('open the exact pre-sale listing', async ({ page }) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000101')
  await page.getByRole('link', { name: shortcut }).click()
  const article = await expectListing(page, 'O Farol de Areia')
  await expect(article).toContainText('Pré-venda')
})

test('show both venues only for spellings verified against the same film', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000102')
  await page.getByRole('link', { name: shortcut }).click()
  await expect(
    page.getByRole('link', { name: /13:10.*Mare Baixa/ }),
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: /17:20.*Maré Baixa/ }),
  ).toBeVisible()
  await expect(
    page.getByRole('article').filter({ hasText: 'Maré Baixa' }),
  ).toContainText('Pré-venda não informada')
  await expect(page.getByRole('link', { name: /MARE BAIXA/ })).toHaveCount(0)
})

test('the deep link respects a saved requirement and keeps the selected film', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/cinemas?filme=As%20Horas%20Lentas')
  await reactHydrated(page.getByRole('main'))
  await expect(page.getByRole('button', { name: 'Em cartaz' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.getByText('Idioma, formato, sala e assento').click()
  await page
    .getByLabel('Dublado', { exact: true })
    .selectOption({ label: 'Exijo' })
  await page.goto('/filme/tt9000102')
  await page.getByRole('link', { name: shortcut }).click()
  await expect(page.getByRole('searchbox')).toHaveValue('Maré Baixa')
  await expect(page.getByText(/Falta Dublado/)).toBeVisible()
  await expect(page.getByRole('article').getByRole('heading')).toHaveText(
    'Mare Baixa',
  )
})

test('no shortcut for ambiguous, missing or unavailable listings or a series', async ({
  page,
}) => {
  await loginAsBruno(page)
  for (const id of ['tt9012601', 'tt9012602', 'tt9000105', 'tt9000103']) {
    await page.goto('/filme/' + id)
    await expect(page.getByRole('main')).toHaveAttribute('aria-busy', 'false')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByRole('link', { name: shortcut })).toHaveCount(0)
  }
  await page.goto('/serie/tt9050701')
  await reactHydrated(page.getByRole('main'))
  await expect(page.getByRole('link', { name: shortcut })).toHaveCount(0)
})
