// The Catálogo search of the screens that take films (#128; a Pessoa's
// targets search as she types since #273, in `people.e2e.ts`), over the build
// and on the fixture copy, with JavaScript off. Each "Usar" is a plain link,
// and a new Sessão's Filtros and tags are a plain form (#1038). Read only but
// for the Sessions it opens: one the engine
// opens for Bruno alone, whose Feedback is filled and never sent.
// `E2E_SCREENSHOTS=<folder>` saves a capture of each screen.

import { recommendSession } from '@filmes/engine'
import { type Page } from '@playwright/test'
import { engineRun, expect, loginAsBruno, section, snap, test } from './support'

test.use({ javaScriptEnabled: false })

const search = (page: Page, query: string) =>
  section(page, 'Buscar no Catálogo')
    .getByRole('searchbox')
    .fill(query)
    .then(() =>
      section(page, 'Buscar no Catálogo')
        .getByRole('button', { name: 'Buscar' })
        .click(),
    )

const results = (page: Page) =>
  section(page, 'Buscar no Catálogo').getByRole('listitem')

/** Opens a Session for Bruno alone and goes to its Feedback, as him. */
async function openFeedbackOfNewSession(page: Page) {
  const { session } = await engineRun((engine) =>
    engine.run(recommendSession({ attendees: ['dono'], count: 2 }), {
      owner: 'bruno',
    }),
  )
  await loginAsBruno(page)
  await page.goto(`/sessoes/${encodeURIComponent(session.id)}/contar`)
}

test('Nova Sessão: two searches fill “Parecido com”', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/sessoes/nova')
  // Without the JavaScript, who is not a chip is in a select (#1156).
  await page
    .getByRole('combobox', { name: /^Chamar mais alguém/ })
    .selectOption({ label: 'Iara' })
  await page.getByLabel('Em uma frase', { exact: false }).fill('eu e a Iara')
  await search(page, 'farol')
  await page.getByRole('link', { name: 'Usar O Farol de Areia (2012)' }).click()
  await search(page, 'mare baixa')
  await page.getByRole('link', { name: 'Usar Maré Baixa (2015)' }).click()

  await expect(page.locator('input[name="parecido"]')).toHaveValue(
    'tt9000101,tt9000102',
  )
  await expect(page.getByRole('checkbox', { name: 'Iara' })).toBeChecked()
  await expect(page.getByLabel('Em uma frase', { exact: false })).toHaveValue(
    'eu e a Iara',
  )
  await snap(page, info, 'busca-nova-sessao')
})

test('Feedback: the film the search found is “Outro filme”', async ({
  page,
}, info) => {
  await openFeedbackOfNewSession(page)
  await page.getByLabel('Outro filme').check()
  await search(page, 'fronteira (2012)')
  await expect(results(page)).toHaveCount(1)
  await page.getByRole('link', { name: 'Usar Fronteira II (2012)' }).click()

  await expect(page.getByLabel('Outro filme')).toBeChecked()
  await expect(
    page.getByLabel('Título ou ID do IMDb', { exact: false }),
  ).toHaveValue('tt9001903')
  await snap(page, info, 'busca-feedback')
})

test('Feedback: the search and its “Usar” keep the reactions and comments', async ({
  page,
}) => {
  await openFeedbackOfNewSession(page)
  // The reactions show once a film is chosen (#272).
  await page.getByLabel('Outro filme').check()
  const nine = page.locator('input[name="reacao.bruno"][value="nota:9"]')
  await nine.check()
  await page.getByText('comentar', { exact: true }).click()
  await page.getByLabel('Seu comentário').fill('vale rever')
  // Enter in the search box searches, without recording the Feedback.
  await section(page, 'Buscar no Catálogo')
    .getByRole('searchbox')
    .fill('fronteira (2012)')
  await section(page, 'Buscar no Catálogo')
    .getByRole('searchbox')
    .press('Enter')
  await expect(page).toHaveURL(/\/contar\?buscar=fronteira\+%282012%29&nota=/)
  await expect(results(page)).toHaveCount(1)
  await expect(nine).toBeChecked()
  await expect(page.getByLabel('Seu comentário')).toHaveValue('vale rever')

  await page.getByRole('link', { name: 'Usar Fronteira II (2012)' }).click()
  await expect(
    page.getByLabel('Título ou ID do IMDb', { exact: false }),
  ).toHaveValue('tt9001903')
  await expect(nine).toBeChecked()
  await expect(page.getByLabel('Seu comentário')).toHaveValue('vale rever')
})

test('Nova Sessão: Enter in the search box searches, opening nothing', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/sessoes/nova')
  // Without the JavaScript, who is not a chip is in a select (#1156).
  await page
    .getByRole('combobox', { name: /^Chamar mais alguém/ })
    .selectOption({ label: 'Iara' })
  await section(page, 'Buscar no Catálogo').getByRole('searchbox').fill('farol')
  await section(page, 'Buscar no Catálogo')
    .getByRole('searchbox')
    .press('Enter')

  await expect(page).toHaveURL(/\/sessoes\/nova\?buscar=farol&nota=/)
  await expect(results(page).first()).toContainText('O Farol de Areia (2012)')
  await expect(page.getByRole('checkbox', { name: 'Iara' })).toBeChecked()
})

// #1038 (P1-8): before the JavaScript, the Filtros open as a plain fold and
// the tags are checkboxes, and both reach the Sessão's request.
test('the Filtros and the tags of a new Sessão are a form', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/sessoes/nova')

  await page.getByText('Filtros', { exact: true }).last().click()
  // A group of more than 8 values is a fold of its own (#1294).
  await page.locator('summary', { hasText: 'Gênero' }).click()
  await box(page, 'Excluir Drama').click()
  await box(page, 'escritores').click()
  await page.getByRole('button', { name: 'Recomendar' }).click()

  await expect(page).toHaveURL(/\/sessoes\/[^/?]+\?feito=aberta/)
  await expect(page.getByText('tag writers · sem Drama')).toBeVisible()
})

/** A plain form's box or way (`Excluir Drama`, a three-way radio since
 * #1294): it is drawn by its label. */
const box = (page: Page, name: string) =>
  page.locator('label').filter({
    has: page
      .getByRole('checkbox', { name, exact: true })
      .or(page.getByRole('radio', { name, exact: true })),
  })
