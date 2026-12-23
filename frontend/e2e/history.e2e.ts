// The Histórico (#1743, map #1740), over the build and on the fixture copy:
// a Dono gives a Nota on the film's page, opens her Histórico from Você,
// edits the watch (day, Nota, what she thought, spoiler) and removes it.
// Each project logs in as a Dono of its own, so the phone's Histórico and
// the desktop's never meet on the shared server. `E2E_SCREENSHOTS=<folder>`
// saves a capture of each screen.

import { markEpisodes } from '@filmes/engine'
import {
  engineRun,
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
    .getByRole('button', { name: '4,5 de 5 estrelas', exact: true })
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
  await expect(row).toContainText('4,5 de 5 estrelas')
  await snap(page, info, 'historico-lista')

  await row.getByText('Editar', { exact: true }).click()
  const edit = page.getByRole('form', { name: 'Editar O Farol de Areia' })
  await edit.getByLabel('Quando você viu').fill('18/11/2026')
  await edit
    .getByRole('radio', { name: '3,5 de 5 estrelas', exact: true })
    .check()
  await edit
    .getByRole('textbox', { name: /^O que achou/ })
    .fill('A última meia hora, no farol.')
  await edit.getByRole('checkbox', { name: 'Tem spoiler' }).check()
  await snap(page, info, 'historico-editar')
  await edit.getByRole('button', { name: 'Salvar' }).click()

  await expect(notice(page)).toHaveText('Pronto: mudou.')
  await expect(row).toContainText('18 nov 2026')
  await expect(row).toContainText('3,5 de 5 estrelas')
  // Folded behind the Spoiler (the Editar form's textarea holds it too).
  await expect(
    row.locator('p', { hasText: 'A última meia hora, no farol.' }),
  ).toBeHidden()

  await row.getByText('Apagar', { exact: true }).click()
  await row.getByRole('button', { name: 'Sim, apagar' }).click()
  await expect(notice(page)).toHaveText('Apagado do Histórico.')
  await expect(page.getByText('Nada no Histórico ainda')).toBeVisible()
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
  await page.goto('/historico')
  await snap(page, info, 'episodios-inicio')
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
  await page
    .getByText(/Vila Serena/)
    .first()
    .click()
  await page.getByText(/Temporada 1/).click()
  await expect(page.getByText(/A Maré Volta/)).toBeVisible()
  await expect(page.getByRole('button', { name: /Desmarcar/ })).toHaveCount(0)
})
