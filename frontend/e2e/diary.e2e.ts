// The Diário (#593), over the build and on the fixture copy: a Dono opens it
// from Você, registers a film with a Nota and a Resenha, sees it in the
// list, edits it and removes it. Each project logs in as a Dono of its own,
// so the phone's Diário and the desktop's never meet on the shared server.
// `E2E_SCREENSHOTS=<folder>` saves a capture of each screen.

import { type Page } from '@playwright/test'
import {
  addOwner,
  expect,
  reactHydrated,
  loginAs,
  notice,
  openVia,
  section,
  snap,
  test,
} from './support'

const entries = (page: Page) => section(page, 'Suas entradas')

test('registers a film with a Nota and a Resenha, edits it, removes it', async ({
  page,
}, info) => {
  const email = `diario-${info.project.name}@example.org`
  await addOwner(`Diário ${info.project.name}`, email)
  await loginAs(page, email)

  // The Diário is a row of Você, not a button of Meu gosto (#1419).
  await openVia(page, 'Você', 'Diário')
  await expect(page).toHaveURL(/\/diario$/)
  await expect(entries(page)).toContainText('Nenhuma entrada ainda.')
  // Imports live in Meu gosto, not in the Diário (#1108).
  await expect(
    entries(page).getByRole('link', { name: 'Meu gosto' }),
  ).toHaveAttribute('href', '/meu-gosto')

  // The Catálogo combobox (#924): the film picked opens its form.
  const search = section(page, 'Buscar no Catálogo')
  await search.getByRole('combobox').fill('farol')
  await search.getByRole('option', { name: /^O Farol de Areia/ }).click()

  const form = page.getByRole('form', {
    name: 'Registrar O Farol de Areia (2012)',
  })
  await reactHydrated(form.getByLabel('Quando você viu'))
  // The day as Brazilians write it (#923).
  await form.getByLabel('Quando você viu').fill('18/11/2026')
  await form.getByRole('radio', { name: 'Nota 9', exact: true }).check()
  await form
    .getByRole('textbox', { name: /^Resenha/ })
    .fill('A última meia hora, no farol.')
  await expect(form.getByLabel('Quando você viu')).toHaveValue('18/11/2026')
  await snap(page, info, 'diario-registrar')
  await form.getByRole('button', { name: 'Registrar' }).click()

  await expect(notice(page)).toHaveText('Filme registrado no Diário.')
  const row = entries(page).getByRole('listitem')
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('O Farol de Areia')
  await expect(row).toContainText('visto em 18 nov 2026 · 9 de 10')
  await expect(row).toContainText('A última meia hora, no farol.')
  await snap(page, info, 'diario-lista')

  // Editar waits behind the row's ⋯ (#1368).
  await row.getByLabel('Mais sobre a entrada de O Farol de Areia').click()
  await row
    .getByRole('link', { name: 'Editar a entrada de O Farol de Areia' })
    .click()
  const edit = page.getByRole('form', { name: 'Editar O Farol de Areia' })
  await expect(edit.getByRole('textbox', { name: /^Resenha/ })).toHaveValue(
    'A última meia hora, no farol.',
  )
  await expect(edit.getByLabel('Quando você viu')).toHaveValue('18/11/2026')
  await edit.getByRole('radio', { name: 'Nota 7', exact: true }).check()
  await edit.getByRole('checkbox', { name: 'Tem spoiler' }).check()
  await snap(page, info, 'diario-editar')
  await edit.getByRole('button', { name: 'Salvar' }).click()

  await expect(notice(page)).toHaveText('Entrada salva.')
  await expect(row).toContainText('7 de 10')
  await expect(row.getByText('A última meia hora, no farol.')).toBeHidden()
  await row.getByText('Mostrar spoiler').click()
  await expect(row.getByText('A última meia hora, no farol.')).toBeVisible()
  await snap(page, info, 'diario-spoiler')

  // Editar waits behind the row's ⋯ (#1368).
  await row.getByLabel('Mais sobre a entrada de O Farol de Areia').click()
  await row
    .getByRole('link', { name: 'Editar a entrada de O Farol de Areia' })
    .click()
  await page.getByText('Apagar esta entrada').click()
  await page.getByRole('button', { name: 'Apagar de vez' }).click()

  await expect(notice(page)).toHaveText('Entrada apagada.')
  await expect(entries(page)).toContainText('Nenhuma entrada ainda.')
})
