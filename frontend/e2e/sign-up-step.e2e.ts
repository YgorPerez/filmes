// The sign-up step over the build (#2534): a Conta declares she is 18 or
// older, accepts the Termos and the Política de Privacidade and chooses a
// public or a private Perfil (#2535) before the app is hers. A Conta of before the step has none of it, as a new one, and
// confirms on her next visit. Each project (and retry) logs in with its own
// e-mail.

import { expect, ownName, reactHydrated, snap, test } from './support'

test('nothing opens until she declares her age, accepts the Termos and chooses her Perfil', async ({
  page,
}, info) => {
  const email = `${ownName('Passo').toLowerCase().replace(' ', '.')}@example.org`

  await page.goto('/entrar?voltar=%2Ffilme%2Ftt9000101')
  await page.getByRole('link', { name: 'Entrar com Google' }).click()
  await page.getByLabel('E-mail').fill(email)
  await page.getByRole('button', { name: 'Continuar' }).click()

  await expect(page).toHaveURL(/\/aceite\?voltar=%2Ffilme%2Ftt9000101$/)
  await expect(
    page.getByRole('heading', { level: 1, name: 'Antes de começar' }),
  ).toBeVisible()
  // The footer of the page also links its own "Termos de uso" (#2533).
  await expect(
    page.getByRole('link', { name: 'Termos de Uso', exact: true }),
  ).toHaveAttribute('href', '/termos')
  await expect(
    page.getByRole('link', { name: 'Política de Privacidade', exact: true }),
  ).toHaveAttribute('href', '/privacidade')
  await snap(page, info, 'sign-up-step')

  // Every page of the app goes back to the step.
  await page.goto('/voce')
  await expect(page).toHaveURL(/\/aceite\?voltar=%2F$|\/aceite$/)
  await page.goto('/explorar')
  await expect(page).toHaveURL(/\/aceite\?voltar=%2Fexplorar$/)

  await reactHydrated(page.getByRole('button', { name: 'Continuar' }))
  // A box left out sends nothing: the browser asks for it.
  await page.getByRole('checkbox', { name: 'Tenho 18 anos ou mais.' }).check()
  await page.getByRole('button', { name: 'Continuar' }).click()
  await expect(page).toHaveURL(/\/aceite/)

  await page
    .getByRole('checkbox', { name: /Li e aceito os Termos de Uso/u })
    .check()
  await page.getByRole('radio', { name: /^Perfil público/u }).check()
  await page.getByRole('button', { name: 'Continuar' }).click()
  await expect(page).toHaveURL(/\/explorar$/)
  await page.goto('/voce')
  await expect(page).toHaveURL(/\/voce$/)

  // Given once, the step is not asked again.
  await page.goto('/aceite')
  await expect(page).toHaveURL(/\/$/)
})

// On the phone too (`@layout`): the two options and their lines at 390.
test(
  'the Perfil is hers to choose, and "Perfil privado" closes the Perfil and the Diário',
  {
    tag: '@layout',
  },
  async ({ page }, info) => {
    const email = `${ownName('Escolha').toLowerCase().replace(' ', '.')}@example.org`

    await page.goto('/entrar')
    await page.getByRole('link', { name: 'Entrar com Google' }).click()
    await page.getByLabel('E-mail').fill(email)
    await page.getByRole('button', { name: 'Continuar' }).click()
    await expect(page).toHaveURL(/\/aceite/)
    await reactHydrated(page.getByRole('button', { name: 'Continuar' }))
    await page.getByRole('checkbox', { name: 'Tenho 18 anos ou mais.' }).check()
    await page
      .getByRole('checkbox', { name: /Li e aceito os Termos de Uso/u })
      .check()

    // Nothing is marked for her, and each option says what the others see.
    const open = page.getByRole('radio', { name: /^Perfil público/u })
    const closed = page.getByRole('radio', { name: /^Perfil privado/u })
    await expect(open).not.toBeChecked()
    await expect(closed).not.toBeChecked()
    await expect(
      page.getByText(/^Qualquer pessoa abre o seu Perfil/u),
    ).toBeVisible()
    await expect(
      page.getByText(/^Os outros não abrem o seu Perfil/u),
    ).toBeVisible()
    // Without a choice the browser asks for one.
    await page.getByRole('button', { name: 'Continuar' }).click()
    await expect(page).toHaveURL(/\/aceite/)

    await closed.check()
    await snap(page, info, 'sign-up-step-visibility')
    await page.getByRole('button', { name: 'Continuar' }).click()
    await expect(page).toHaveURL(/\/$/)

    // One choice closed both; the switches stay in Meu gosto.
    await page.goto('/meu-gosto/conta')
    await expect(
      page.getByRole('switch', { name: 'Perfil público' }),
    ).not.toBeChecked()
    await expect(
      page.getByRole('switch', { name: 'Mostrar meu Diário no Perfil' }),
    ).not.toBeChecked()
  },
)
