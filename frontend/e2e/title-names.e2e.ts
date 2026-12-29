import { audioProfile } from '@filmes/engine'
import {
  engineRun,
  expect,
  inventNames,
  loginAsBruno,
  snap,
  test,
} from './support'

// A separate server keeps these saves out of the minute of playback
// preference edits that can exhaust Bruno's write budget (#5275).
test('Bruno chooses both title names and reads them on the film page', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one project writes this fixture')
  await loginAsBruno(page)
  inventNames('tt9000601', 'Small Miracles', 'Pequeños milagros')
  await page.goto('/filme/tt9000601')
  await expect(
    page.getByRole('heading', { level: 1, name: 'Pequenos Milagres' }),
  ).toBeVisible()
  await expect(
    page.getByRole('main').getByText('Pequeños milagros', { exact: true }),
  ).toBeVisible()
  await snap(page, info, 'title-default')
  await page.goto('/voce/perfil')
  await expect(
    page.getByText(
      'Se o principal for original ou romaji, o segundo será o brasileiro.',
      { exact: false },
    ),
  ).toBeVisible()
  const main = page.getByLabel('Nome principal')
  await expect(main).toHaveValue('brazilian')
  await main.selectOption('english')
  await expect(page.getByText('Preferências salvas.')).toBeVisible()
  await page.getByLabel('Segundo nome').selectOption('brazilian')
  await expect
    .poll(async () => {
      const { titleNames } = await engineRun((engine) =>
        engine.run(audioProfile({ person: 'bruno' }), { owner: 'bruno' }),
      )
      return titleNames
    })
    .toEqual({ main: 'english', second: 'brazilian' })
  await page.reload()
  await expect(main).toHaveValue('english')
  await expect(page.getByLabel('Segundo nome')).toHaveValue('brazilian')
  await snap(page, info, 'title-names')
  await page.goto('/filme/tt9000601')
  await expect(
    page.getByRole('heading', { level: 1, name: 'Small Miracles' }),
  ).toBeVisible()
  await expect(
    page.getByRole('main').getByText('Pequenos Milagres', { exact: true }),
  ).toBeVisible()
  await snap(page, info, 'title-names-page')
})
