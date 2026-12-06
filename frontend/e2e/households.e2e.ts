// The Casa pages (#487) over the build, on the fixture copy. The two
// projects run at once on the same copy, so each one makes a Casa of its
// own, named by the project. The phone runs at 360px, the narrowest the
// pages are made for. `E2E_SCREENSHOTS=<folder>` saves a capture of each
// screen there.

import {
  expect,
  loginAs,
  loginAsBruno,
  notice,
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
  await tab(page, 'Pessoas').click()
  await snap(page, info, 'pessoas')
  await page.getByRole('link', { name: 'Ver as Casas' }).click()
  await expect(page).toHaveURL(/\/casas$/)
  await expect(tab(page, 'Pessoas')).toHaveAttribute('aria-current', 'page')
  await snap(page, info, 'casas')

  await page.getByRole('link', { name: 'Nova Casa' }).click()
  await page.getByRole('textbox', { name: /Nome da Casa/ }).fill(name)
  await page.getByRole('checkbox', { name: 'Iara' }).check()
  await page.getByRole('checkbox', { name: 'Quim' }).check()
  await snap(page, info, 'casa-nova')
  await page.getByRole('button', { name: 'Criar Casa' }).click()

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
  await expect(notice(page)).toHaveText('Casa criada.')
  const members = page.getByRole('region', { name: 'Quem está' })
  await expect(members.getByRole('listitem')).toHaveCount(3)
  await snap(page, info, 'casa')

  await page.getByText('Renomear', { exact: true }).click()
  await page.getByRole('textbox', { name: 'Nome da Casa' }).fill(`${name} 2`)
  await page.getByRole('button', { name: 'Gravar nome' }).click()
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

test('a Dono marks two of the Casa’s Serviços and sees them saved', async ({
  page,
}, info) => {
  const name = `Serviços ${info.project.name}`
  await loginAsBruno(page)
  await page.goto('/casas/nova')
  await page.getByRole('textbox', { name: /Nome da Casa/ }).fill(name)
  await page.getByRole('button', { name: 'Criar Casa' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)

  const services = page.getByRole('region', { name: 'Serviços' })
  await services.getByRole('checkbox', { name: 'Netflix' }).check()
  await services.getByRole('searchbox', { name: /Outro serviço/ }).fill('look')
  await services.getByRole('checkbox', { name: 'Looke' }).check()
  await snap(page, info, 'casa-servicos')
  await services.getByRole('button', { name: 'Gravar serviços' }).click()
  await expect(notice(page)).toHaveText('Serviços gravados.')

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
