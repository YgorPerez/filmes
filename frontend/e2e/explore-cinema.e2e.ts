import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  engineRoot,
  expect,
  loginAsBruno,
  reactHydrated,
  test,
} from './support'

test('discover confirmed cinema films including pre-sales with the gallery filters', async ({
  page,
}) => {
  const reads = join(engineRoot(), 'filmes.sqlite.listing-reads')
  const cached = existsSync(reads)
  await page.goto('/explorar')
  await reactHydrated(page.getByRole('main'))
  expect(existsSync(reads)).toBe(cached)
  await loginAsBruno(page)
  await page.goto('/explorar?tipo=filme')
  await reactHydrated(page.getByRole('main'))
  const cinema = page.getByRole('link', { name: 'No cinema', exact: true })
  await expect(cinema).toBeVisible()
  await cinema.click()
  await expect(page).toHaveURL(/tipo=filme&cinema=sim/)
  await expect(page.getByText(/Parte da programação/)).toBeVisible()
  expect(existsSync(reads)).toBe(true)
  expect(existsSync(join(engineRoot(), 'filmes.sqlite.seat-reads'))).toBe(false)
  await expect(
    page.getByRole('link', { name: 'Cinemas', exact: true }),
  ).toHaveAttribute('href', '/cinemas')
  await expect(
    page.getByRole('link', { name: /fora do Catálogo/ }),
  ).toHaveAttribute('href', '/cinemas?programacao=toda')
  const posters = page.locator('[data-card-title]')
  await expect(page.locator('[data-card-title="Reprise"]')).toHaveCount(0)
  await expect(
    page.locator('[data-card-title="As Horas Lentas"]'),
  ).toBeVisible()
  const advance = page.locator('[data-card-title="Curta da Madrugada"]')
  await expect(advance).toBeVisible()
  await page
    .getByRole('searchbox', { name: 'Buscar no Catálogo' })
    .fill('Reprise')
  await expect(page.getByText(/Nada com “Reprise”/)).toBeVisible()
  await expect(posters).toHaveCount(0)
  await page
    .getByRole('searchbox', { name: 'Buscar no Catálogo' })
    .fill('Curta')
  await expect(posters).toHaveCount(1)
  await advance.click()
  await expect(page).toHaveURL(/\/filme\/tt9000106#no-cinema/)
  await expect(
    page.getByRole('heading', { level: 1, name: /Curta da Madrugada/ }),
  ).toBeVisible()
})
