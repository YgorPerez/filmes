// Claiming by e-mail (#518): Iara exists with her Notas and an e-mail, no
// Conta; Bruno, Dono of before sign-up, keeps her. Her first Google login
// gets her own Pessoa, not a new one; on Meu gosto she sees Bruno keeping
// her and takes him away, and Bruno no longer finds her.

import { expect, loginAs, loginAsBruno, snap, test } from './support'

test('the e-mail of a Pessoa without a Conta claims her', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one project writes this fixture')
  await loginAsBruno(page)
  await page.context().clearCookies()

  await loginAs(page, 'iara@example.org')
  await page.goto('/meu-gosto')
  await expect(page.getByText('Seu nome nas Sessões: Iara')).toBeVisible()
  // Who keeps her is in Conta, a page of its own (#1419).
  await page.goto('/meu-gosto/conta')
  await page.getByText('Quem cuida de você (1)').click()
  await snap(page, info, 'keepers')
  await page.getByText('Tirar', { exact: true }).click()
  await page.getByRole('button', { name: 'Tirar Bruno' }).click()
  await expect(
    page.getByText('Essa conta não vê mais a sua Pessoa'),
  ).toBeVisible()
  await snap(page, info, 'keeper-removed')

  await page.context().clearCookies()
  await loginAsBruno(page)
  await page.goto('/pessoas/iara')
  await expect(
    page.getByRole('heading', { name: 'Pessoa não encontrada' }),
  ).toBeVisible()
})
