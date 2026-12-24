// The Link de reivindicação over the build (#521): Vera, who keeps every
// Pessoa of the fixture copy, makes the link on a Pessoa's page, and a new
// Google e-mail opens it in another browser, signs in and lands on that
// Pessoa as her own. Each project (and retry) hands over its own Pessoa.

import { addPerson, expect, loginAs, test, pastSignUpStep } from './support'

test('a keeper makes the link and a new e-mail claims the Pessoa', async ({
  page,
  browser,
}) => {
  const { project, retry } = test.info()
  const tag = `${project.name}${retry}`.replace(/\W/g, '').toLowerCase()
  const name = `Entregue ${tag}`
  await addPerson(name, 'vera')
  const slug = `entregue-${tag}`

  await loginAs(page, 'vera@example.org')
  await page.goto(`/pessoas/${slug}`)
  await page.getByRole('link', { name: `Entregar ${name}` }).click()
  await page.getByRole('button', { name: 'Criar link' }).click()
  await expect(page.getByText('Link criado.')).toBeVisible()
  const address = await page.getByRole('textbox').inputValue()
  expect(address).toMatch(/\/reivindicar\?chave=/)

  const other = await browser.newContext()
  const claimer = await other.newPage()
  await claimer.goto(address)
  await expect(
    claimer.getByRole('heading', { name: `Você é ${name}?` }),
  ).toBeVisible()
  await claimer.getByRole('link', { name: 'Entrar com Google' }).click()
  await claimer.getByLabel('E-mail').fill(`${tag}@example.org`)
  await claimer.getByRole('button', { name: 'Continuar' }).click()
  await pastSignUpStep(claimer)
  await expect(claimer).toHaveURL(/\/meu-gosto\?reivindicada=1$/)
  await expect(claimer.getByText(`Seu nome nas Sessões: ${name}`)).toBeVisible()
  // Right after the claim, the way to bring her Letterboxd or Trakt (#1295).
  await expect(
    claimer.getByRole('link', { name: 'Trazer meu Letterboxd ou Trakt' }),
  ).toHaveAttribute('href', '/meu-gosto/importar')

  // The link is spent: opened again, it says so.
  await claimer.goto(address)
  await expect(claimer.getByText(/já foi usado/)).toBeVisible()
  await other.close()
})
