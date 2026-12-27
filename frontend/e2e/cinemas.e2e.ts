import {
  expect,
  loginAsBruno,
  reactHydrated,
  snap,
  snapSizes,
  test,
} from './support'

test(
  'find a film outside the catalog and open its official showtime',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await page.goto('/explorar')
    await reactHydrated(page.getByRole('main'))
    const viewport = page.viewportSize()
    await snapSizes(page, info, 'explorar')
    if (viewport) await page.setViewportSize(viewport)
    const cinemas = page.getByRole('link', { name: 'Cinemas', exact: true })
    await cinemas.scrollIntoViewIfNeeded()
    await snap(page, info, 'explorar-atalho')
    await cinemas.click()
    await expect(page.getByRole('heading', { name: 'Cinemas' })).toBeVisible()
    await page.getByRole('searchbox', { name: 'Buscar filme' }).fill('orbita')
    await expect(page.getByText('Órbita de Vidro')).toBeVisible()
    await expect(page.getByText('Outro filme')).toHaveCount(0)
    await expect(
      page.getByRole('article').getByText('Cinemark Mooca Plaza'),
    ).toBeVisible()
    await expect(
      page.getByRole('article').getByText('Cinemark Internacional Shopping'),
    ).toBeVisible()
    await expect(
      page.getByText('Sala 4', { exact: false }).first(),
    ).toBeVisible()
    await expect(page.getByText(/20\/11.*Sala 4/).first()).toBeVisible()
    await expect(page.getByText(/assentos não verificados/i)).toBeVisible()
    await expect(page.getByRole('link', { name: /13:10/ })).toHaveAttribute(
      'href',
      'https://checkout.ingresso.com/?sessionId=101&partnership=home',
    )
    await expect(page.getByRole('link', { name: /17:20/ })).toHaveAttribute(
      'href',
      'https://www.cinemark.com.br/partner/00000000-0000-4000-8000-000000000102',
    )
    await snapSizes(page, info, 'cinemas')
    if (viewport) await page.setViewportSize(viewport)
    await page
      .context()
      .route('https://checkout.ingresso.com/**', (route) =>
        route.fulfill({ body: 'Checkout' }),
      )
    const opened = page.waitForEvent('popup')
    await page.getByRole('link', { name: /13:10/ }).click()
    const checkout = await opened
    await expect(checkout).toHaveURL(
      'https://checkout.ingresso.com/?sessionId=101&partnership=home',
    )
    await checkout.close()
  },
)

test('presale is explicit, unlike a future date or an unknown sale status', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/cinemas')
  const now = page.getByRole('button', { name: 'Em cartaz' })
  await expect(now).toBeVisible()
  await reactHydrated(now)
  await now.click()
  await expect(page.getByText('Outro filme')).toBeVisible()
  await expect(page.getByText('Contos de Inverno')).toHaveCount(0)
  await expect(page.getByRole('link', { name: /17:20/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Pré-venda' }).click()
  await expect(page.getByText('Contos de Inverno')).toBeVisible()
  await expect(
    page
      .getByRole('article')
      .getByText(/01\/12\/2026/)
      .first(),
  ).toBeVisible()
  await expect(page.getByText('Outro filme')).toHaveCount(0)
  await page
    .getByRole('searchbox', { name: 'Buscar filme' })
    .fill('inexistente')
  await expect(page.getByText(/Nenhum horário/)).toBeVisible()
})

test('a day missing at one cinema leaves its other showtimes available', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/cinemas')
  await expect(page.getByText('Programação parcial')).toBeVisible()
  await expect(
    page.getByText(/Internacional Shopping.*21\/11\/2026/),
  ).toBeVisible()
  await expect(page.getByRole('link', { name: /17:20/ })).toBeVisible()
  await expect(page.getByText(/Nenhum horário/)).toHaveCount(0)
})

test('a malformed Mooca showtime invalidates only its day', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/cinemas')
  await expect(page.getByText('Identificador inválido')).toHaveCount(0)
  await expect(
    page.getByText(/Mooca Plaza · Sem resposta em 22\/11\/2026/),
  ).toBeVisible()
  await expect(page.getByText('Outro filme')).toBeVisible()
  await expect(page.getByRole('link', { name: /17:20/ })).toBeVisible()
})
