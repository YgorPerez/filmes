import { type Page } from '@playwright/test'
import { expect, test } from './server-test'

/** Through the app's button to the stand-in Google, as `email`. */
async function loginAs(page: Page, email: string) {
  await page.getByRole('link', { name: 'Entrar com Google' }).click()
  await page.getByLabel('E-mail').fill(email)
  await page.getByRole('button', { name: 'Continuar' }).click()
}

test('a Dono logs in with Google, sees her name in the menu and logs out', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/entrar$/)
  await loginAs(page, 'bruno@example.org')
  await expect(page).toHaveURL(/\/$/)
  await expect(
    page.getByRole('heading', { name: 'O que vai ser hoje?' }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Sua conta: Bruno' }),
  ).toBeVisible()

  await page.goto('/entrar')
  await expect(page).toHaveURL(/\/$/)

  await page.getByRole('button', { name: 'Sua conta: Bruno' }).click()
  await page
    .getByRole('navigation', { name: 'Conta' })
    .getByRole('button', { name: 'Sair' })
    .click()
  await expect(page).toHaveURL(/\/entrar$/)
  await page.goto('/')
  await expect(page).toHaveURL(/\/entrar$/)
})

test('a new e-mail signs up: her own Pessoa, the guide, no Sessions', async ({
  page,
}) => {
  await page.goto('/')
  await loginAs(page, 'nina.souza@example.org')
  await expect(page).toHaveURL(/\/$/)
  await expect(
    page.getByRole('heading', { name: 'Para começar' }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Sua conta: nina.souza' }),
  ).toBeVisible()

  await page.goto('/meu-gosto')
  await expect(
    page.getByRole('heading', { name: 'Meu gosto', level: 1 }),
  ).toBeVisible()
  await expect(page.getByText('Nas Sessões, você é nina.souza.')).toBeVisible()
  await page.goto('/sessoes')
  await expect(page.getByText('Nenhuma Sessão ainda.')).toBeVisible()
})

test('an e-mail a Pessoa already has is left to be claimed', async ({
  page,
}) => {
  await page.goto('/')
  await loginAs(page, 'iara@example.org')
  await expect(page).toHaveURL(/\/entrar\?recusa=reivindicar$/)
  await expect(page.getByRole('alert')).toContainText(
    'Já existe uma Pessoa no filmes com este e-mail do Google.',
  )
  await page.getByRole('link', { name: 'Usar outra conta Google' }).click()
  await page.getByLabel('E-mail').fill('bruno@example.org')
  await page.getByRole('button', { name: 'Continuar' }).click()
  await expect(page).toHaveURL(/\/$/)
})

test('a visitor reaches the sources’ credits from the footer', async ({
  page,
}) => {
  await page.goto('/entrar')
  await page
    .getByRole('contentinfo')
    .getByRole('link', { name: 'Créditos das fontes' })
    .click()
  await expect(page).toHaveURL(/\/creditos$/)
  await expect(page.getByRole('heading', { name: 'Créditos' })).toBeVisible()
  for (const source of ['IMDb', 'TMDB', 'Does the Dog Die', 'Trakt'])
    await expect(
      page.getByRole('link', { name: source, exact: true }),
    ).toBeVisible()
  await expect(
    page.getByText(
      'This product uses the TMDB API but is not endorsed or certified by TMDB.',
    ),
  ).toBeVisible()
})
