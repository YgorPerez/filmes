// The Lista da Casa (#502) over the build, on the fixture copy: the Dono
// puts a film on her Casa's list from a Cartaz card, sees it on the Casa's
// page and takes it off there. The two projects run at once on the same
// copy, so each one makes a Casa of its own and opens a Session of it
// (the Nova Sessão's Casa choice is #489's). `E2E_SCREENSHOTS=<folder>`
// saves a capture of each screen there.

import { createHousehold, recommendSession } from '@filmes/engine'
import {
  engineRun,
  expect,
  loginAsBruno,
  notice,
  reactHydrated,
  snap,
  test,
} from './support'

test.beforeEach(async ({ page }, info) => {
  if (info.project.name === 'mobile')
    await page.setViewportSize({ width: 360, height: 780 })
})

test('a Dono puts a film on the Lista da Casa from the Cartaz and takes it off on the Casa', async ({
  page,
}, info) => {
  const name = `Lista ${info.project.name}`
  const casa = await engineRun((engine) =>
    engine.run(createHousehold({ name, members: ['iara'] }), {
      owner: 'bruno',
    }),
  )
  const opened = await engineRun((engine) =>
    engine.run(
      recommendSession({
        attendees: ['bruno', 'iara'],
        count: 3,
        household: casa.household,
      }),
      { owner: 'bruno' },
    ),
  )
  const film = opened.films[0]!
  await loginAsBruno(page)
  await page.goto(`/sessoes/${opened.session.id}`)

  // While the Session takes answers, the toggle is in the film sheet that
  // the card's "Fatos de cada um" opens (#1533).
  await page
    .getByRole('article')
    .first()
    .getByRole('button', { name: /^Fatos de cada um sobre/ })
    .click()
  const card = page.getByRole('dialog', { name: 'Filme' })
  const put = card.getByRole('button', { name: `Pôr na lista de ${name}` })
  await expect(put).toHaveAttribute('aria-pressed', 'false')
  await snap(page, info, 'cartaz-queremos-ver')
  await put.click()
  await expect(
    card.getByRole('button', { name: `Tirar da lista de ${name}` }),
  ).toHaveAttribute('aria-pressed', 'true')
  await snap(page, info, 'cartaz-na-lista')

  await page.goto(`/casas/${casa.household}`)
  const list = page.getByRole('region', { name: 'Queremos ver' })
  await expect(list.getByRole('listitem')).toHaveCount(1)
  await expect(list.getByRole('listitem')).toContainText('Bruno pôs em')
  await snap(page, info, 'casa-lista')

  // The row's Tirar is quiet; its confirmation removes (#1428).
  await list.getByRole('listitem').locator('summary').click()
  await list
    .getByRole('button', { name: new RegExp(`^Tirar .+ da lista$`) })
    .click()
  await expect(notice(page)).toHaveText('Filme tirado da lista.')
  await expect(list.getByRole('listitem')).toHaveCount(0)
  await expect(list.getByText(/Ninguém pôs filme/)).toBeVisible()
  expect(film.id).toMatch(/^tt\d+$/)
})

test('a new Casa says no Session left it yet, and the search says who saw a film (#1104)', async ({
  page,
}, info) => {
  const casa = await engineRun((engine) =>
    engine.run(
      createHousehold({
        name: `Vista ${info.project.name}`,
        members: ['iara'],
      }),
      { owner: 'bruno' },
    ),
  )
  await loginAsBruno(page)
  await page.goto(`/casas/${casa.household}`)

  // No Session yet: no Estatísticas, Sessões da Casa says it (#1461).
  await expect(
    page.getByText(/^Nenhuma Sessão saiu desta Casa ainda/),
  ).toHaveCount(1)
  await expect(page.locator('#estatisticas')).toHaveCount(0)
  await expect(page.getByText(/Não deu para carregar/)).toHaveCount(0)

  const list = page.getByRole('region', { name: 'Queremos ver' })
  const field = list.getByRole('combobox', { name: 'Filme para Queremos ver' })
  await reactHydrated(field)
  await field.fill('Jardim Suspenso')
  // Bruno rated it in the fixture, on 5 May 2024; Iara did not.
  await expect(
    list.getByRole('option', { name: /^Jardim Suspenso/ }).first(),
  ).toContainText('você viu em 5 mai 2024')
  await snap(page, info, 'casa-busca-vista')
})
