// The Diário (#1743, #2983), over the build and on the fixture copy: a Dono
// gives a Nota on the film's page, opens her Diário from Você, opens the
// entry by its poster, edits it (day, Nota, what she thought, spoiler) and
// removes it. Each project logs in as a Dono of its own, so the phone's
// Diário and the desktop's never meet on the shared server.
// `E2E_SCREENSHOTS=<folder>` saves a capture of each screen.

import { markEpisodes } from '@filmes/engine'
import {
  engineRun,
  addOwner,
  expect,
  loginAs,
  openVia,
  reactHydrated,
  snap,
  test,
} from './support'

test('a Nota is an entry she edits and removes in her Diário', async ({
  page,
}, info) => {
  const email = `diario-${info.project.name}@example.org`
  await addOwner(`Diário ${info.project.name}`, email)
  await loginAs(page, email)

  await openVia(page, 'Você', 'Diário')
  await expect(page).toHaveURL(/\/diario$/)
  await expect(page.getByText('Nada no Diário ainda')).toBeVisible()

  // A Nota on the film's page is an entry.
  await page.goto('/filme/tt9000101')
  const vi = page.getByRole('button', { name: 'Vi', exact: true })
  await reactHydrated(vi)
  await vi.click()
  await page
    .getByRole('region', { name: 'O que fazer com este filme' })
    .getByRole('button', { name: '4,5 de 5 estrelas', exact: true })
    .click()
  await expect(
    page.getByRole('status').filter({ hasText: 'Nota salva.' }),
  ).toBeVisible()

  // An old Histórico link opens the Diário.
  await page.goto('/historico')
  await expect(page).toHaveURL(/\/diario$/)
  const poster = page.getByRole('button', { name: /^O Farol de Areia/ })
  await expect(poster).toHaveCount(1)
  await expect(poster).toHaveAccessibleName(/4,5 de 5 estrelas/)
  await reactHydrated(poster)
  await snap(page, info, 'diario')

  await poster.click()
  const sheet = page.getByRole('dialog', { name: 'O Farol de Areia (2012)' })
  await expect(sheet).toContainText('no Finder')
  await sheet.getByRole('button', { name: 'Editar', exact: true }).click()
  const edit = sheet.getByRole('form', { name: 'Editar O Farol de Areia' })
  await edit.getByLabel('Quando você viu').fill('18/10/2026')
  await edit
    .getByRole('radio', { name: '3,5 de 5 estrelas', exact: true })
    .check()
  await edit
    .getByRole('textbox', { name: /^O que achou/ })
    .fill('A última meia hora, no farol.')
  await edit.getByRole('checkbox', { name: 'Tem spoiler' }).check()
  await snap(page, info, 'diario-editar')
  await edit.getByRole('button', { name: 'Salvar' }).click()

  // The sheet closes over the entry, in the month of its new day.
  await expect(sheet).toBeHidden()
  await expect(page.getByText('Pronto: mudou.')).toBeVisible()
  await expect(
    page.getByRole('region', { name: 'Outubro de 2026' }).getByRole('button'),
  ).toHaveAccessibleName(/3,5 de 5 estrelas/)

  await poster.click()
  await expect(sheet).toContainText('18 out 2026')
  // Folded behind the Spoiler.
  await expect(
    sheet.locator('p', { hasText: 'A última meia hora, no farol.' }),
  ).toBeHidden()
  await sheet.getByRole('button', { name: 'Apagar', exact: true }).click()
  await sheet.getByRole('button', { name: 'Sim, apagar' }).click()
  await expect(page.getByText('Apagado do Diário.')).toBeVisible()
  await expect(page.getByText('Nada no Diário ainda')).toBeVisible()
})

test('private episodes @layout', async ({ page }, info) => {
  const person = 'episodios-' + info.project.name
  const email = person + '@example.org'
  await addOwner('Episodios ' + info.project.name, email)
  for (const [episode, source] of [
    ['tt9050711', 'Finder TV'],
    ['tt9050712', 'Trakt'],
    ['tt9050713', 'Finder TV'],
  ] as const)
    await engineRun((engine) =>
      engine.run(
        markEpisodes({
          person,
          show: 'tt9050701',
          episodes: [episode],
          date: '2025-01-05',
          source,
          rating: 8,
        }),
      ),
    )
  await loginAs(page, email)
  await page.goto('/diario')
  await snap(page, info, 'episodios-inicio')
  await page.getByText('Episódios que você marcou').click()
  await page
    .getByText(/Vila Serena/)
    .first()
    .click()
  await page.getByText(/Temporada 1/).click()
  await expect(page.getByText(/A Maré Volta/)).toBeVisible()
  await snap(page, info, 'episodios')
  await page.getByRole('button', { name: 'Desmarcar T1E1' }).click()
  await expect(page.getByText(/Chegada/)).toHaveCount(0)
  await page.reload()
  await page.getByText('Episódios que você marcou').click()
  await page
    .getByText(/Vila Serena/)
    .first()
    .click()
  await page.getByText(/Temporada 1/).click()
  await expect(page.getByText(/A Maré Volta/)).toBeVisible()
  await expect(page.getByRole('button', { name: /Desmarcar/ })).toHaveCount(0)
})
