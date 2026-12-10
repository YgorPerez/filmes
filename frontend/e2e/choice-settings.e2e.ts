// Como o app escolhe (#1000): from Meu gosto, Bruno opens the screen, asks
// for more votes on films and weighs the direction double; the screen comes
// back saying so with his values picked, and "Voltar ao padrão" takes them
// back. Works without the JavaScript too: the form is a plain POST. With
// it, the direction's new step opens the preview of his top 10 first.

import { expect, loginAsBruno, snap, test } from './support'

test('Bruno changes how the app chooses, then goes back to the default', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one project writes this fixture')
  await loginAsBruno(page)
  await page.goto('/meu-gosto')
  await page.getByRole('link', { name: /Como o app escolhe/ }).click()
  await expect(
    page.getByRole('heading', { level: 1, name: 'Como o app escolhe' }),
  ).toBeVisible()
  await expect(page.getByText('Tudo no padrão.')).toBeVisible()

  const films = page.getByRole('group', { name: 'Filmes' })
  await films
    .getByRole('combobox', { name: /Votos mínimos/ })
    .selectOption('25000')
  await page.getByRole('combobox', { name: /Direção/ }).selectOption('2')
  // An elo's step opens the preview of his top 10 (#1300); its Salvar
  // posts the whole form.
  await page
    .getByRole('region', { name: 'O que muda no top 10' })
    .getByRole('button', { name: 'Salvar' })
    .click()

  await expect(
    page.getByText('Salvo. A próxima lista já usa esses números.'),
  ).toBeVisible()
  await expect(page.getByText('Você mudou 2 coisas.')).toBeVisible()
  await expect(
    films.getByRole('combobox', { name: /Votos mínimos/ }),
  ).toHaveValue('25000')
  await snap(page, info, 'choice-settings')

  await page.getByRole('button', { name: 'Voltar ao padrão' }).click()
  await expect(page.getByText('Tudo voltou ao padrão.')).toBeVisible()
  await expect(page.getByText('Tudo no padrão.')).toBeVisible()
  await expect(page.getByRole('combobox', { name: /Direção/ })).toHaveValue('1')
})
