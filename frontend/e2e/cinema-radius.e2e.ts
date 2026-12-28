import type { Page } from '@playwright/test'
import {
  expect,
  loginAs,
  loginAsBruno,
  reactHydrated,
  snapSizes,
  test,
} from './support'

test(
  'current location includes the radius boundary and hides distant cinemas',
  { tag: '@layout' },
  async ({ page, context }, info) => {
    await context.grantPermissions(['geolocation'])
    await context.setGeolocation({ latitude: -23.57975, longitude: -46.59441 })
    await loginAsBruno(page)
    await page.goto('/cinemas')
    await reactHydrated(page.getByRole('main'))
    await page.getByRole('searchbox', { name: 'Buscar filme' }).fill('orbita')

    await page.getByText('Distância e cinemas favoritos').click()
    await page.getByRole('button', { name: 'Usar localização atual' }).click()
    await page.getByLabel('Raio em km').fill('0')
    await expect(
      page.getByRole('article').getByText(/Mooca Plaza · 0,0 km/),
    ).toBeVisible()
    await expect(page.getByRole('link', { name: /17:20/ })).toHaveCount(0)
    await expect(page.getByText('Fora do raio (1)')).toBeVisible()
    await snapSizes(page, info, 'gps')
    await page.getByLabel('Raio em km').fill('12')
    await expect(
      page.getByRole('article').getByText(/Internacional Shopping · 11,2 km/),
    ).toBeVisible()
  },
)

test(
  'a denied location can be replaced with a confirmed address and only favorites survive reload for that Owner',
  { tag: '@layout' },
  async ({ page, context }, info) => {
    await mockLocation(page)
    await loginAsBruno(page)
    await openRadius(page)
    await page.getByRole('button', { name: 'Usar localização atual' }).click()
    await expect(page.getByText(/Localização negada/)).toBeVisible()
    const address = page.getByLabel('Endereço ou ponto de referência')
    async function lookup(query: string) {
      await address.fill(query)
      await page.getByRole('button', { name: 'Buscar endereço' }).click()
    }
    await lookup('Falha')
    await expect(page.getByText(/Busca indisponível/)).toBeVisible()
    await lookup('Qualquer')
    await expect(page.getByText(/Nenhum endereço/)).toBeVisible()
    await lookup('Praça')
    await expect(
      page.getByRole('button', { name: /Praça Norte/ }),
    ).toBeVisible()
    await expect(page.getByRole('link', { name: /17:20/ })).toBeVisible()
    await page.getByRole('button', { name: /Praça Sul/ }).click()
    const favorite = page.getByRole('button', {
      name: /Cinemark Internacional/,
    })
    await expect(page.getByRole('link', { name: /17:20/ })).toHaveCount(0)
    await favorite.click()
    await expect(
      page.getByRole('heading', { name: 'Favoritos fora do raio' }),
    ).toBeVisible()
    await expect(
      page.getByRole('article').getByText(/Internacional Shopping · 11,2 km/),
    ).toBeVisible()
    await page
      .getByRole('heading', { name: 'Favoritos fora do raio' })
      .scrollIntoViewIfNeeded()
    await snapSizes(page, info, 'outside')
    await page.getByLabel('Raio em km').fill('11.2')
    await expect(
      page.getByRole('heading', { name: 'Favoritos fora do raio' }),
    ).toHaveCount(0)
    await expect(page.getByRole('link', { name: /17:20/ })).toHaveCount(1)
    await page.getByRole('searchbox').fill('Reprise')
    await lookup('Praça')
    await page.getByRole('button', { name: /Praça Norte/ }).click()
    await page.getByLabel('Raio em km').fill('0')
    await expect(page.getByText('Fora do raio (1)')).toBeVisible()
    await expect(page.getByRole('article')).toHaveCount(0)
    await openRadius(page)
    await expect(favorite).toHaveAttribute('aria-pressed', 'true')
    await expect(address).toHaveValue('')
    await expect(page.getByText(/Praça Sul/)).toHaveCount(0)
    await expect(page.getByRole('article').getByText(/ km/)).toHaveCount(0)
    await context.clearCookies()
    await loginAs(page, 'vera@example.org')
    await openRadius(page)
    await expect(favorite).toHaveAttribute('aria-pressed', 'false')
  },
)

async function mockLocation(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', {
      value: {
        getCurrentPosition(
          _success: PositionCallback,
          failed: PositionErrorCallback,
        ) {
          failed({
            code: 1,
            message: '',
            PERMISSION_DENIED: 1,
            POSITION_UNAVAILABLE: 2,
            TIMEOUT: 3,
          })
        },
      },
    })
  })
  await page.route('https://photon.komoot.io/**', (route) => {
    const query = new URL(route.request().url()).searchParams.get('q')
    if (query === 'Falha') return route.fulfill({ status: 503 })
    const features =
      query === 'Praça'
        ? [
            {
              properties: { name: 'Praça Norte', city: 'São Paulo' },
              geometry: { coordinates: [-46.54954, -23.48816] },
            },
            {
              properties: { name: 'Praça Sul', city: 'São Paulo' },
              geometry: { coordinates: [-46.59441, -23.57975] },
            },
          ]
        : []
    return route.fulfill({ json: { features } })
  })
}

async function openRadius(page: Page) {
  await page.goto('/cinemas')
  await reactHydrated(page.getByRole('main'))
  await page.getByRole('searchbox', { name: 'Buscar filme' }).fill('orbita')
  await page.getByText('Distância e cinemas favoritos').click()
}
