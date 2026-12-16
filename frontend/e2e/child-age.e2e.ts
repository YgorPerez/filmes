// A child's age on her Pessoa (#1116): the Dono sets the year she was born
// on her page; Nova Sessão then comes with the child Restrição checked
// "por causa de" her as soon as she is marked, and Avaliar pela Galeria
// starts at her ClassInd. Each run makes its own child (`ownPerson`) and
// opens no Session, so no other test meets the Restrição.

import { personView } from '@filmes/engine'
import {
  callPresente,
  engineRun,
  expect,
  loginAsBruno,
  notice,
  ownPerson,
  reactHydrated,
  snap,
  test,
  toStep,
} from './support'

test('the age of a child turns the child Restrição on', async ({
  page,
}, info) => {
  const { person: slug, name } = await ownPerson('Criança')
  await loginAsBruno(page)
  await page.goto(`/pessoas/${slug}`)
  const ficha = page.getByRole('region', { name: 'Idade', exact: true })
  await snap(page, info, 'pessoa-idade-antes')
  await reactHydrated(ficha.getByLabel(/Ano em que nasceu/))
  await ficha.getByLabel(/Ano em que nasceu/).fill('2016')
  await expect(ficha.getByLabel(/Ano em que nasceu/)).toHaveValue('2016')
  await ficha.getByRole('button', { name: 'Salvar' }).click()
  await expect(notice(page)).toBeVisible()
  await expect(ficha).toContainText(`Para o Finder, ${name} tem 9 anos.`)
  const view = await engineRun((engine) => engine.run(personView(slug)))
  expect(view).toMatchObject({ birthYear: 2016, childAge: 9 })
  await snap(page, info, 'pessoa-idade-depois')

  // Avaliar for her starts at "Classificação até L".
  await expect(
    page.getByRole('link', { name: `Avaliar o que ${name} já viu` }).first(),
  ).toHaveAttribute(
    'href',
    `/explorar?avaliar=1&classificacao=L&pessoa=${slug}`,
  )

  await page.goto('/sessoes/nova')
  await reactHydrated(page.locator('form').first())
  const box = page.getByRole('checkbox', {
    name: 'Criança de 9 anos',
    includeHidden: true,
  })
  await expect(box).toHaveCount(0)
  await callPresente(page, name)
  // The box is a Limite (#1480).
  await toStep(page, 'limites')
  await expect(box).toBeChecked()
  await expect(page.getByText(`por causa de ${name}.`)).toBeVisible()
  await snap(page, info, 'nova-sessao-por-causa-de')
})
