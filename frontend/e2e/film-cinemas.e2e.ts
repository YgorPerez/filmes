import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import {
  engineRoot,
  expect,
  googleLogin,
  loginAsBruno,
  reactHydrated,
  snap,
  snapSizes,
  test,
} from './support'

const cinema = { name: 'No cinema' }

async function expectListing(page: Page, title: string) {
  const panel = page.getByRole('tabpanel', cinema)
  await expect(panel).toBeVisible()
  const article = panel.getByRole('article')
  await expect(panel.getByRole('searchbox')).toHaveCount(0)
  await expect(panel.getByRole('button', { name: 'Em cartaz' })).toHaveCount(0)
  await expect(article).toHaveCount(1)
  await expect(
    article.getByRole('link', { name: '13:10 · ' + title }),
  ).toBeVisible()
  return article
}

test(
  'a visitor signs in and lands on the same pre-sale',
  { tag: '@layout' },
  async ({ page }, info) => {
    await page.goto('/filme/tt9000106')
    await reactHydrated(page.getByRole('main'))
    const tab = page.getByRole('tab', cinema)
    await expect(tab).toBeVisible()
    await tab.click({ trial: true })
    await snapSizes(page, info, 'visitor')
    await tab.click()
    await page
      .getByRole('link', { name: 'Entrar para ver horários e poltronas' })
      .click()
    await googleLogin(page, 'bruno@example.org')
    await expect(page).toHaveURL(/tt9000106#no-cinema$/)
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
  await page.goto('/filme/tt9000104#no-cinema')
  await reactHydrated(page.getByRole('main'))
  await expect(page.getByRole('tab', cinema)).toHaveCount(0)
  await page.goto('/cinemas?filme=As%20Horas%20Lentas&programacao=toda')
  await expect(page).toHaveURL(/\/explorar$/)
})

test(
  'open the listed film directly from its page',
  { tag: '@layout' },
  async ({ page }, info) => {
    if (info.project.name === 'mobile')
      await page.setViewportSize({ width: 390, height: 844 })
    await loginAsBruno(page)
    await page.goto('/filme/tt9000104')
    await reactHydrated(page.getByRole('main'))
    await expect(page.getByRole('tab', cinema)).toBeVisible()
    await snapSizes(page, info, 'film')
    await page.getByRole('tab', cinema).click()
    await expect(page).toHaveURL(/tt9000104#no-cinema$/)
    const article = await expectListing(page, 'As Horas Lentas')
    const panel = page.getByRole('tabpanel', cinema)
    const days = panel.getByRole('group', { name: 'Dias' })
    await expect(days.getByRole('button', { name: /23\/11/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(days.getByRole('button', { name: /20\/11/ })).toHaveCount(0)
    await expect(panel.getByText('Programação parcial')).toHaveCount(0)
    await expect(
      article.getByRole('button', { name: /Verificar assentos/ }),
    ).toBeInViewport({ ratio: 1 })
    for (let i = 0; i < 6; i++)
      await panel.getByRole('button', { name: 'Adicionar pessoa' }).click()
    await expect(panel.getByText('7 pessoas')).toBeVisible()
    await panel.getByRole('button', { name: /Filtros/ }).click()
    await panel.getByLabel('Fileira mínima').fill('3')
    await panel.getByLabel('Início a partir de').fill('14:00')
    await expect(article).toHaveCount(0)
    await panel.getByLabel('Início a partir de').fill('13:10')
    await panel.getByRole('button', { name: /Filtros/ }).click()
    await expect(panel.getByText(/3ª fileira/).first()).toBeVisible()
    await page.goto('/explorar')
    await page.goBack()
    await expect(page.getByRole('tab', cinema)).toHaveAttribute(
      'aria-selected',
      'true',
    )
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

test('direct and legacy links open the exact pre-sale listing', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000101#no-cinema')
  const article = await expectListing(page, 'O Farol de Areia')
  await expect(article).toContainText('Pré-venda')
  await page.goto('/cinemas?filme=O%20Farol%20de%20Areia&programacao=toda')
  await expect(page).toHaveURL(/tt9000101#no-cinema$/)
  await expectListing(page, 'O Farol de Areia')
  await snap(page, info, '4722-legacy-after')
})

test('sign-in resolves a verified legacy shortcut to the film', async ({
  page,
}) => {
  await page.goto('/cinemas?filme=As%20Horas%20Lentas&programacao=toda')
  await googleLogin(page, 'bruno@example.org')
  await expect(page).toHaveURL(/tt9000104#no-cinema$/)
  await expectListing(page, 'As Horas Lentas')
})

test('an ambiguous all-sale title stays in the search', async ({ page }) => {
  await loginAsBruno(page)
  await page.goto('/cinemas?filme=Reprise&programacao=toda')
  await expect(page.getByRole('searchbox')).toHaveValue('Reprise')
  await expect(page.getByRole('tab', cinema)).toHaveCount(0)
})

test('show both venues only for spellings verified against the same film', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000102')
  await page.getByRole('tab', cinema).click()
  await expect(
    page.getByRole('link', { name: /13:10.*Mare Baixa/ }),
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: /17:20.*Maré Baixa/ }),
  ).toBeVisible()
  await expect(
    page
      .getByRole('tabpanel', cinema)
      .getByRole('article')
      .filter({ has: page.getByRole('link', { name: /17:20.*Maré Baixa/ }) }),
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
  await page.getByRole('tab', cinema).click()
  await expect(page).toHaveURL(/tt9000102#no-cinema$/)
  await expect(page.getByText(/Falta Dublado/)).toBeHidden()
  await page.getByText('1 horário ficou fora').click()
  await expect(page.getByText(/Falta Dublado/)).toBeVisible()
  await expect(
    page
      .getByRole('tabpanel', cinema)
      .getByRole('article')
      .getByRole('link', { name: /13:10.*Mare Baixa/ }),
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: /17:20.*Maré Baixa/ }),
  ).toHaveCount(0)
})

test('no cinema tab for ambiguous, missing or unavailable listings or a series', async ({
  page,
}) => {
  await loginAsBruno(page)
  for (const id of ['tt9012601', 'tt9012602', 'tt9000105', 'tt9000103']) {
    await page.goto('/filme/' + id)
    await expect(page.getByRole('main')).toHaveAttribute('aria-busy', 'false')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByRole('tab', cinema)).toHaveCount(0)
  }
  await page.goto('/serie/tt9050701')
  await reactHydrated(page.getByRole('main'))
  await expect(page.getByRole('tab', cinema)).toHaveCount(0)
})

test(
  'a direct cinema link keeps its panel while waiting for the programme',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    const release = Promise.withResolvers<void>()
    await page.route('**/_serverFn/**', async (route) => {
      await release.promise
      await route.continue()
    })
    await page.goto('/filme/tt9000104#no-cinema')
    try {
      await expect(page.getByRole('tabpanel', cinema)).toContainText(
        'Consultando horários…',
      )
      await snap(
        page,
        info,
        'cinema-loading',
        page.getByRole('tabpanel', cinema),
      )
    } finally {
      release.resolve()
    }
    await expectListing(page, 'As Horas Lentas')
  },
)

test('an unconfirmed cinema link explains the missing listing', async ({
  page,
}, info) => {
  await page.goto('/filme/tt9000105#no-cinema')
  const panel = page.getByRole('tabpanel', cinema)
  const retry = panel.getByRole('button', { name: 'Consultar novamente' })
  await expect(retry).toBeVisible()
  await snap(page, info, 'cinema-retry', panel)
  await retry.click()
  await expect(panel).toContainText('Não foi possível confirmar sessões')
  await expect(panel.getByRole('link')).toHaveCount(0)
})
