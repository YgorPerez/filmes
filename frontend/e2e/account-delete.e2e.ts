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
