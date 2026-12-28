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
    await expect(
      page.getByText('Conferir: 3 assentos juntos a partir da 2ª fileira'),
    ).toBeVisible()
    await expect(
      page.getByRole('img', {
        name: /3 assentos juntos.*2ª fileira.*à esquerda.*K8, K6, K4/,
      }),
    ).toBeVisible()
    await expect(page.getByText(/Estimativa para/)).toHaveCount(0)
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

test(
  'accept changed seats before manual checkout at the official showtime',
  { tag: '@layout' },
  async ({ page, context }, info) => {
    await loginAsBruno(page)
    await page.goto('/cinemas')
    await reactHydrated(page.getByRole('main'))
    await page.getByRole('searchbox').fill('órbita')
    await page.getByLabel('Pessoas', { exact: true }).fill('3')
    await page.getByLabel('Fileira mínima').fill('2')
    await expect(page.getByText(/K8, K6, K4/)).toBeVisible()
    const official = page.getByRole('link', {
      name: /Abrir venda oficial.*13:10/,
    })
    await page.getByRole('button', { name: /Comprar.*13:10/ }).click()
    await expect(page.getByText(/H1, H2, H3.*11:43/)).toBeVisible()
    await expect(page.getByText(/K8, K6, K4/)).toHaveCount(0)
    await expect(official).toHaveCount(0)
    await expect(
      page.getByRole('img', {
        name: /3 assentos juntos.*4ª fileira.*H1, H2, H3/,
      }),
    ).toBeVisible()
    await snapSizes(page, info, 'changed')
    await page.getByRole('button', { name: 'Aceitar novos assentos' }).click()
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.getByRole('button', { name: 'Copiar assentos' }).click()
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe('H1, H2, H3')
    await expect(official).toHaveAttribute(
      'href',
      'https://checkout.ingresso.com/?sessionId=101&partnership=home',
    )
    await snapSizes(page, info, 'handoff')
  },
)

test('a failed recheck moves the showtime to A conferir and withdraws the old seat numbers', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/cinemas')
  await reactHydrated(page.getByRole('main'))
  await page.getByRole('searchbox').fill('outro filme')
  await page.getByLabel('Pessoas', { exact: true }).fill('3')
  await page.getByRole('button', { name: /Comprar.*13:10/ }).click()
  await expect(
    page.getByText(/Não foi possível verificar os assentos/),
  ).toBeVisible()
  await expect(page.getByText(/M1, M2, M3/)).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'A conferir' })).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Copiar assentos' }),
  ).toHaveCount(0)
})

test('rank central seats before preferred features and keep unchecked results separate', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/cinemas')
  await reactHydrated(page.getByRole('main'))
  await page.getByText('Idioma, formato, sala e assento').click()
  await page.getByLabel('D-BOX', { exact: true }).selectOption('preferred')
  const titles = page.getByRole('article').getByRole('heading')
  await expect(titles).toHaveText([
    'Navegantes',
    'Órbita de Vidro',
    'Outro filme',
    'Reprise',
    'Órbita de Vidro',
    'As Horas Lentas',
    'Contos de Inverno',
  ])
})

test('withdraw a block when the remaining seats violate a requirement', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/cinemas')
  await reactHydrated(page.getByRole('main'))
  await page.getByRole('searchbox').fill('órbita')
  await page.getByLabel('Pessoas', { exact: true }).fill('3')
  await page.getByLabel('Fileira mínima').fill('2')
  await page.getByText('Idioma, formato, sala e assento').click()
  await page.getByLabel('D-BOX', { exact: true }).selectOption('excluded')
  await page.getByRole('button', { name: /Comprar.*13:10/ }).click()
  await expect(page.getByText(/Sem bloco/)).toBeVisible()
  await expect(page.getByText(/K8, K6, K4/)).toHaveCount(0)
  await expect(page.getByText(/13:10/)).toHaveCount(0)
})
