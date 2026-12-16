// The Histórico (#1743, map #1740), over the build and on the fixture copy:
// a Dono gives a Nota on the film's page, opens her Histórico from Você,
// edits the watch (day, Nota, what she thought, spoiler) and removes it.
// Each project logs in as a Dono of its own, so the phone's Histórico and
// the desktop's never meet on the shared server. `E2E_SCREENSHOTS=<folder>`
// saves a capture of each screen.

import {
  addOwner,
  expect,
  loginAs,
  notice,
  openVia,
  reactHydrated,
  snap,
  test,
} from './support'

test('a Nota is a watch she edits and removes in her Histórico', async ({
  page,
}, info) => {
  const email = `historico-${info.project.name}@example.org`
  await addOwner(`Histórico ${info.project.name}`, email)
  await loginAs(page, email)

  // The Histórico is the row of Você where the Diário was.
  await openVia(page, 'Você', 'Histórico')
  await expect(page).toHaveURL(/\/historico$/)
  await expect(page.getByText('Nada no Histórico ainda')).toBeVisible()

  // A Nota on the film's page is a watch.
  await page.goto('/filme/tt9000101')
  const vi = page.getByRole('button', { name: 'Vi', exact: true })
  await reactHydrated(vi)
  await vi.click()
  await page
    .getByRole('region', { name: 'O que fazer com este filme' })
    .getByRole('button', { name: 'Nota 9', exact: true })
    .click()
  await expect(
    page.getByRole('status').filter({ hasText: 'Nota salva.' }),
  ).toBeVisible()

  // An old Diário link opens the Histórico.
  await page.goto('/diario')
  await expect(page).toHaveURL(/\/historico$/)
  const list = page.getByRole('list', { name: 'Histórico' })
  const row = list.getByRole('listitem')
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('O Farol de Areia')
  await expect(row).toContainText('9 de 10')
  await snap(page, info, 'historico-lista')

  await row.getByText('Editar', { exact: true }).click()
  const edit = page.getByRole('form', { name: 'Editar O Farol de Areia' })
  await edit.getByLabel('Quando você viu').fill('18/11/2026')
  await edit.getByRole('radio', { name: 'Nota 7', exact: true }).check()
  await edit
    .getByRole('textbox', { name: /^O que achou/ })
    .fill('A última meia hora, no farol.')
  await edit.getByRole('checkbox', { name: 'Tem spoiler' }).check()
  await snap(page, info, 'historico-editar')
  await edit.getByRole('button', { name: 'Salvar' }).click()

  await expect(notice(page)).toHaveText('Pronto: mudou.')
  await expect(row).toContainText('18 nov 2026')
  await expect(row).toContainText('7 de 10')
  // Folded behind the Spoiler (the Editar form's textarea holds it too).
  await expect(
    row.locator('p', { hasText: 'A última meia hora, no farol.' }),
  ).toBeHidden()

  await row.getByText('Apagar', { exact: true }).click()
  await row.getByRole('button', { name: 'Sim, apagar' }).click()
  await expect(notice(page)).toHaveText('Apagado do Histórico.')
  await expect(page.getByText('Nada no Histórico ainda')).toBeVisible()
})
