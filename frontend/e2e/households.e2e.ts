// The Casa pages (#487) over the build, on the fixture copy. The two
// projects run at once on the same copy, so each one makes a Casa of its
// own, named by the project. The phone runs at 360px, the narrowest the
// pages are made for. `E2E_SCREENSHOTS=<folder>` saves a capture of each
// screen there.

import {
  createHousehold,
  listSessions,
  recommendSession,
  recordFeedback,
} from '@filmes/engine'
import {
  callPresente,
  engineRun,
  expect,
  loginAs,
  loginAsBruno,
  newCasa,
  notice,
  openVia,
  reactHydrated,
  recommendNew,
  snap,
  tab,
  test,
} from './support'

test.beforeEach(async ({ page }, info) => {
  if (info.project.name === 'mobile')
    await page.setViewportSize({ width: 360, height: 780 })
})

test('a Dono creates a Casa with two Pessoas, renames it, takes one out and deletes it', async ({
  page,
}, info) => {
  const name = `Casa ${info.project.name}`
  await loginAsBruno(page)
  // The Casas are under Você (#987).
  await openVia(page, 'Você', 'Casas')
  await expect(page).toHaveURL(/\/casas$/)
  await expect(tab(page, 'Você')).toHaveAttribute('aria-current', 'page')
  await snap(page, info, 'casas')

  await page.getByRole('link', { name: 'Nova Casa' }).click()
  await page.getByRole('textbox', { name: /Nome da Casa/ }).fill(name)
  await callPresente(page, 'Iara')
  await callPresente(page, 'Quim')
  await snap(page, info, 'casa-nova')
  await page.getByRole('button', { name: 'Criar Casa' }).click()

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
  await expect(notice(page)).toHaveText('Casa criada.')
  const members = page.getByRole('region', { name: 'Quem está' })
  await expect(members.getByRole('listitem')).toHaveCount(3)
  await snap(page, info, 'casa')

  await page.getByText('Renomear', { exact: true }).click()
  await page.getByRole('textbox', { name: 'Nome da Casa' }).fill(`${name} 2`)
  await page.getByRole('button', { name: 'Salvar nome' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${name} 2`)

  await page.getByRole('button', { name: 'Tirar Quim da Casa' }).click()
  await expect(notice(page)).toHaveText('Pessoa tirada da Casa.')
  await expect(members.getByRole('listitem')).toHaveCount(2)
  await expect(members.getByRole('list')).not.toContainText('Quim')

  await page.getByText('Excluir Casa', { exact: true }).click()
  await page.getByRole('button', { name: `Excluir “${name} 2” de vez` }).click()
  await expect(page).toHaveURL(/\/casas\?feito=excluida$/)
  await expect(notice(page)).toContainText('Casa excluída')
  await expect(page.getByRole('link', { name: new RegExp(name) })).toHaveCount(
    0,
  )
})

test('a Dono who is not in a Casa gets the lost page for it', async ({
  page,
}, info) => {
  await loginAs(page, 'vera@example.org')
  const response = await page.goto('/casas/casa-do-bruno')
  expect(response?.status()).toBe(404)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Essa Casa não está na prateleira',
  )
  await expect(page.getByRole('link', { name: 'Ver as Casas' })).toBeVisible()
  await snap(page, info, 'casa-perdida')
})

test('a Casa’s Padrões fill Nova Sessão, and the Session opens from the Casa', async ({
  page,
}, info) => {
  // Each project its own Casa and Presente: they run at once on one copy.
  // A retry runs on the same copy, where the first attempt's Casa stays.
  const name = `Padrões ${info.project.name}${info.retry > 0 ? ` ${info.retry}` : ''}`
  const other = info.project.name === 'desktop' ? 'Iara' : 'Teo'
  const slug = await newCasa(page, name, [other])

  const defaults = page.getByRole('region', { name: 'Padrões' })
  await expect(defaults).toContainText('Sem padrões')
  await defaults.getByText('Mudar os padrões', { exact: true }).click()
  // One row of three-state chips (#1040): a tap starts the Session with it.
  const leve = defaults
    .getByRole('group', { name: 'Clima' })
    .getByRole('button', { name: /^leve/ })
  await leve.click()
  await expect(leve).toHaveAttribute('data-state', 'include')
  await defaults.getByRole('checkbox', { name: 'Nada triste' }).check()
  await defaults.getByLabel('Duração máxima', { exact: false }).fill('100')
  await snap(page, info, 'casa-padroes-form')
  await defaults.getByRole('button', { name: 'Salvar padrões' }).click()
  await expect(defaults.getByRole('status')).toHaveText('Padrões salvos.')
  await expect(defaults).toContainText('leve · até 1h40 · nada triste')
  await snap(page, info, 'casa-padroes')

  // Bruno's form may open on the Casa of another test's Session (#1156).
  await page.goto('/sessoes/nova')
  await reactHydrated(page.getByRole('form', { name: 'Nova Sessão' }))
  // The Casa is at the top of "Quem vai assistir?" (#1156).
  const casa = page
    .getByRole('region', { name: 'Quem vai assistir?' })
    .getByRole('group', { name: 'Casa' })
  await casa.getByRole('button', { name }).click()
  await expect(page).toHaveURL(/\/sessoes\/nova\?nota=[\w-]+$/)
  await expect(casa).toContainText(`Começando da ${name} · leve · até 1h40`)
  await expect(page.getByRole('checkbox', { name: other })).toBeChecked()
  // The Clima chips are on the page (#933).
  await expect(
    page
      .getByRole('region', { name: 'Programa, Clima e tempo' })
      .getByRole('checkbox', { name: 'leve', includeHidden: true }),
  ).toBeChecked()
  // The Restrições are in "Ajustar", closed (#1157).
  await expect(
    page.getByRole('checkbox', { name: 'Nada triste', includeHidden: true }),
  ).toBeChecked()
  await expect(page.getByLabel('Duração máxima', { exact: false })).toHaveValue(
    '100',
  )
  await expect(casa.getByRole('button', { name })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await snap(page, info, 'sessoes-nova-casa')

  await recommendNew(page)
  await expect(page).toHaveURL(/\/sessoes\/[^/?]+\?feito=aberta/)
  const id = decodeURIComponent(
    new URL(page.url()).pathname.split('/').at(-1) ?? '',
  )
  const opened = (
    await engineRun((engine) => engine.run(listSessions))
  ).sessions.find((s) => s.id === id)
  expect(opened?.attendees).toEqual(['bruno', other.toLowerCase()])
  expect(opened?.household?.household).toBe(slug)
  expect(opened?.moods).toEqual(['leve'])

  await page.goto('/sessoes')
  await expect(
    page.getByRole('listitem').filter({ hasText: name }),
  ).toHaveCount(1)
  await snap(page, info, 'sessoes-casa')
})

test('a Casa with no Sessão says why and opens Nova Sessão from the Casa', async ({
  page,
}, info) => {
  // A Session of the same people opened without the Casa is not one of
  // hers (#492): the empty section says so and leads to one (#973).
  const name = `Vazia ${info.project.name}${info.retry > 0 ? ` ${info.retry}` : ''}`
  const other = info.project.name === 'desktop' ? 'Iara' : 'Teo'
  const slug = await newCasa(page, name, [other])
  const history = page.getByRole('region', { name: 'Sessões da Casa' })
  await expect(history).toContainText('só aparece aqui se você abrir pela Casa')
  await snap(page, info, 'casa-sem-sessoes')
  await history
    .getByRole('link', { name: 'Abrir uma Sessão pela Casa' })
    .click()
  await expect(page).toHaveURL(new RegExp(`/sessoes/nova\\?casa=${slug}$`))
  await expect(page.getByRole('checkbox', { name: other })).toBeChecked()
  await expect(
    page.getByRole('group', { name: 'Casa' }).getByRole('button', { name }),
  ).toHaveAttribute('aria-pressed', 'true')
})

test('a Dono marks two of the Casa’s Serviços and sees them saved', async ({
  page,
}, info) => {
  const name = `Serviços ${info.project.name}`
  await newCasa(page, name)

  const services = page.getByRole('region', { name: 'Serviços' })
  // Open from the start (#1044).
  await services.getByRole('checkbox', { name: 'Netflix' }).check()
  await services.getByRole('searchbox', { name: /Outro serviço/ }).fill('look')
  await services.getByRole('checkbox', { name: 'Looke' }).check()
  await snap(page, info, 'casa-servicos')
  await services.getByRole('button', { name: 'Salvar serviços' }).click()
  await expect(notice(page)).toHaveText('Serviços salvos.')

  await page.reload()
  await expect(
    services.getByRole('checkbox', { name: 'Netflix' }),
  ).toBeChecked()
  await expect(services.getByRole('checkbox', { name: 'Looke' })).toBeChecked()
  await expect(
    services.getByRole('checkbox', { name: 'Max' }),
  ).not.toBeChecked()
  await snap(page, info, 'casa-servicos-gravados')
})

test('the Casa’s page lists its Sessões and each member’s Satisfação there', async ({
  page,
}, info) => {
  const name = `Sessões ${info.project.name}`
  const other = info.project.name === 'desktop' ? 'Iara' : 'Teo'
  const as = { owner: 'bruno' }
  const { household } = await engineRun((engine) =>
    engine.run(createHousehold({ name, members: [other] }), as),
  )
  const { session } = await engineRun((engine) =>
    engine.run(recommendSession({ attendees: [], household, count: 3 }), as),
  )
  await engineRun((engine) =>
    engine.run(
      recordFeedback({
        session: session.id,
        film: 'Pequenos Milagres',
        ratings: ['bruno=4', `${other.toLowerCase()}=5`],
      }),
      as,
    ),
  )

  await loginAsBruno(page)
  await page.goto(`/casas/${household}`)
  const history = page.getByRole('region', { name: 'Sessões da Casa' })
  await expect(
    history
      .getByRole('list', { name: 'Satisfação nas Sessões da Casa' })
      .getByRole('listitem'),
  ).toHaveText([
    'Bruno: 78% na última Sessão da Casa',
    `${other}: 100% na última Sessão da Casa`,
  ])
  const told = history.getByRole('link', { name: /Pequenos Milagres/ })
  await expect(told).toContainText(`Bruno deu 8 de 10 · ${other} deu 10 de 10`)
  await snap(page, info, 'casa-sessoes')
  await told.click()
  await expect(page).toHaveURL(
    new RegExp(`/sessoes/${session.id.replace(/[^\w-]/g, '.')}$`),
  )
})
