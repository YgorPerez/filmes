// Catalog selections belong to the current request. Looking up a film
// must not send the session or discard a reaction already typed.
import { recommendSession } from '@filmes/engine'
import { type Page } from '@playwright/test'
import {
  engineRun,
  expect,
  loginAsBruno,
  recommendNew,
  section,
  snap,
  test,
} from './support'

const lookup = (page: Page) =>
  section(page, 'Buscar no Catálogo').getByRole('combobox')

async function openFeedback(page: Page) {
  const { session } = await engineRun((engine) =>
    engine.run(recommendSession({ attendees: ['dono'], count: 2 }), {
      owner: 'bruno',
    }),
  )
  await loginAsBruno(page)
  await page.goto(`/sessoes/${encodeURIComponent(session.id)}/contar`)
  await page.getByLabel('Outro filme').check()
}

test('Nova Sessão picks a similar film from the catalog', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/sessoes/nova?passo=parecido')
  await lookup(page).fill('farol')
  await page
    .getByRole('option', { name: /^O Farol de Areia/u })
    .first()
    .click()
  await expect(
    page.getByRole('button', { name: 'Desmarcar O Farol de Areia (2012)' }),
  ).toBeVisible()
  await snap(page, info, 'busca-nova-sessao')
})

test('Feedback takes another film by title and year', async ({
  page,
}, info) => {
  await openFeedback(page)
  await lookup(page).fill('fronteira (2012)')
  await expect(page.getByRole('option')).toHaveCount(1)
  await page.getByRole('option', { name: /^Fronteira II/u }).click()
  await expect(page.getByLabel('Outro filme')).toBeChecked()
  await expect(
    page.getByText('Fronteira II (2012)', { exact: true }),
  ).toBeVisible()
  await snap(page, info, 'busca-feedback')
})

test('Enter in Feedback keeps the reaction and comment', async ({ page }) => {
  await openFeedback(page)
  const nine = page.getByRole('radio', { name: 'Nota 9', exact: true })
  await nine.check()
  await page.getByText('comentar', { exact: true }).click()
  await page.getByLabel('Seu comentário').fill('vale rever')
  await lookup(page).fill('fronteira (2012)')
  await lookup(page).press('Enter')
  await expect(
    page.getByText('Fronteira II (2012)', { exact: true }),
  ).toBeVisible()
  await expect(page).toHaveURL(/\/contar$/u)
  await expect(nine).toBeChecked()
  await expect(page.getByLabel('Seu comentário')).toHaveValue('vale rever')
})

test('Enter in Nova Sessão selects a film without recommending', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/sessoes/nova?passo=parecido')
  await lookup(page).fill('O Farol de Areia')
  await lookup(page).press('Enter')
  await expect(
    page.getByRole('button', { name: 'Desmarcar O Farol de Areia (2012)' }),
  ).toBeVisible()
  await expect(page).toHaveURL(/\/sessoes\/nova\?passo=parecido/u)
})

test('genre exclusions and tags reach the recommendation', async ({ page }) => {
  await loginAsBruno(page)
  await page.goto('/sessoes/nova?passo=genero')
  const drama = page.getByRole('button', { name: /^(só )?Drama/u })
  await drama.click()
  await drama.click()
  await recommendNew(page)
  await expect(
    page.getByText('sem Drama', { exact: false }).first(),
  ).toBeVisible()
  await page.goto('/sessoes/nova?passo=tags')
  await page.getByRole('button', { name: 'Pôr escritores' }).click()
  await recommendNew(page)
  await expect(
    page.getByText('tag writers', { exact: false }).first(),
  ).toBeVisible()
})
