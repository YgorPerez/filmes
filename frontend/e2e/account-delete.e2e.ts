// "Excluir minha conta" (#606): from Meu gosto to the confirmation page,
// a wrong handle that deletes nothing, then hers, which logs her out; her
// next login with the same Google starts a new, empty Conta. This file's
// server keeps the Pessoas in users.sqlite (`playwright.config.ts`).

import { expect, loginAs, reactHydrated, snap, test } from './support'

test('she deletes her account after typing her handle', async ({
  page,
}, info) => {
  // One e-mail per project: the two share this file's server.
  const handle = `lara-${info.project.name}`
  await loginAs(page, `${handle}@example.org`)

  await page.goto('/meu-gosto/conta')
  await snap(page, info, 'my-taste-delete-link')
  await page.getByRole('link', { name: 'Excluir minha conta' }).click()
  await expect(page).toHaveURL(/\/meu-gosto\/excluir-conta$/)
  await expect(
    page.getByRole('heading', { name: 'Excluir minha conta', level: 1 }),
  ).toBeVisible()
  await expect(page.getByText(/até 20 de dezembro de 2026/u)).toBeVisible()
  await snap(page, info, 'account-deletion')

  const field = page.getByRole('textbox', {
    name: `Para confirmar, digite ${handle}`,
  })
  await reactHydrated(field)
  for (const wrong of ['outra-pessoa', 'outra-vez']) {
    await field.fill(wrong)
    await page.evaluate(() =>
      window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }),
    )
    await page.getByRole('button', { name: 'Excluir minha conta' }).click()
    await expect(page).toHaveURL(/erro=handle/)
    await expect(field).toHaveAttribute('aria-invalid', 'true')
    await expect(field).toHaveValue('')
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  }
  await snap(page, info, 'account-deletion-wrong-handle')

  await field.fill(handle)
  await page.getByRole('button', { name: 'Excluir minha conta' }).click()
  await expect(page).toHaveURL(/\/entrar\?conta=excluida$/)
  await expect(page.getByRole('status')).toHaveText(/Sua conta foi excluída/u)
  await snap(page, info, 'account-deleted')
  await page.goto('/meu-gosto')
  await expect(page).toHaveURL(/\/entrar$/)

  // The same Google again: a new Conta, at the setup guide.
  await loginAs(page, `${handle}@example.org`)
  await expect(
    page.getByRole('heading', { name: 'Para começar' }),
  ).toBeVisible()
})

// Her rights over her data (LGPD art. 18) do not wait for the Termos
// (#2534): from the sign-up step, without accepting, she downloads her data
// and deletes her Conta.
test('without accepting the Termos, she downloads her data and deletes her Conta', async ({
  page,
}, info) => {
  const handle = `nara-${info.project.name}`
  await page.goto('/entrar')
  await page.getByRole('link', { name: 'Entrar com Google' }).click()
  await page.getByLabel('E-mail').fill(`${handle}@example.org`)
  await page.getByRole('button', { name: 'Continuar' }).click()
  await expect(page).toHaveURL(/\/aceite$/)

  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Baixar meus dados' }).click()
  expect((await download).suggestedFilename()).toMatch(/\.zip$/)

  await page.getByRole('link', { name: 'Excluir minha conta' }).click()
  await expect(page).toHaveURL(/\/aceite\/excluir-conta$/)
  await snap(page, info, 'sign-up-step-account-deletion')
  const field = page.getByRole('textbox', {
    name: `Para confirmar, digite ${handle}`,
  })
  await reactHydrated(field)
  await field.fill(handle)
  await page.getByRole('button', { name: 'Excluir minha conta' }).click()
  await expect(page).toHaveURL(/\/entrar\?conta=excluida$/)
})
